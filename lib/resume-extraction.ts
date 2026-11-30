import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { normalizeText } from './analysis'

export const MAX_RESUME_BYTES = 10 * 1024 * 1024
export const SUPPORTED_RESUME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const

export type SupportedResumeType = (typeof SUPPORTED_RESUME_TYPES)[number]

export type ResumeExtractionErrorCode =
  | 'unsupported_format'
  | 'no_selectable_text'
  | 'password_protected'
  | 'invalid_pdf'
  | 'invalid_docx'
  | 'pdf_processing_failed'

export type ResumeExtractionDiagnostics = {
  stage: 'signature_validation' | 'pdfjs_initialization' | 'worker_resolution' | 'document_loading' | 'text_extraction' | 'text_validation' | 'docx_extraction' | 'complete'
  pdfParserInitialized: boolean | null
  workerResolved: boolean | null
  pagesDetected: number | null
  extractedTextLength: number
  errorCategory: string | null
}

export class ResumeExtractionError extends Error {
  constructor(
    readonly code: ResumeExtractionErrorCode,
    readonly diagnostics?: ResumeExtractionDiagnostics,
    cause?: unknown,
  ) {
    super(code, cause === undefined ? undefined : { cause })
    this.name = 'ResumeExtractionError'
  }
}

export function getResumeExtractionErrorCategory(error: unknown) {
  if (!(error instanceof Error)) return typeof error
  const code = 'code' in error && typeof error.code === 'string' ? error.code : null
  return (code ?? error.name ?? 'Error').slice(0, 80)
}

export function getSupportedResumeType(file: Pick<File, 'name' | 'type'>): SupportedResumeType | null {
  const mimeType = SUPPORTED_RESUME_TYPES.find((type) => type === file.type)
  const extension = file.name.split('.').pop()?.toLowerCase()
  const extensionType = extension === 'pdf'
    ? 'application/pdf'
    : extension === 'docx'
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : undefined

  if (mimeType && extensionType && mimeType !== extensionType) return null
  return mimeType ?? extensionType ?? null
}

export function validateResumeFile(file: Pick<File, 'name' | 'size' | 'type'>) {
  if (!getSupportedResumeType(file)) {
    return { ok: false as const, error: 'Only PDF and DOCX resumes are supported.' }
  }
  if (file.size === 0) return { ok: false as const, error: 'The resume file is empty.' }
  if (file.size > MAX_RESUME_BYTES) return { ok: false as const, error: 'Resume must be 10 MB or smaller.' }
  return { ok: true as const }
}

export function hasValidFileSignature(type: string, buffer: Buffer) {
  if (type === 'application/pdf') return buffer.subarray(0, 5).toString('ascii') === '%PDF-'
  if (type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    return buffer.subarray(0, 2).toString('hex') === '504b'
  }
  return false
}

export function normalizeExtractedResumeText(text: string) {
  return normalizeText(text).replace(/\u0000/g, '')
}

export function assertReadableResumeText(text: string) {
  const normalized = normalizeExtractedResumeText(text)
  if (normalized.length < 40) throw new ResumeExtractionError('no_selectable_text')
  return normalized
}

export async function extractResumeText(
  type: SupportedResumeType,
  buffer: Buffer,
  onDiagnostics?: (diagnostics: ResumeExtractionDiagnostics) => void,
) {
  const diagnostics: ResumeExtractionDiagnostics = {
    stage: 'signature_validation',
    pdfParserInitialized: type === 'application/pdf' ? false : null,
    workerResolved: type === 'application/pdf' ? false : null,
    pagesDetected: null,
    extractedTextLength: 0,
    errorCategory: null,
  }
  const reportDiagnostics = () => onDiagnostics?.({ ...diagnostics })

  if (!hasValidFileSignature(type, buffer)) {
    diagnostics.errorCategory = 'unsupported_format'
    reportDiagnostics()
    throw new ResumeExtractionError('unsupported_format', { ...diagnostics })
  }
  if (type === 'application/pdf') {
    try {
      diagnostics.stage = 'pdfjs_initialization'
      reportDiagnostics()
      const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist/legacy/build/pdf.mjs')
      diagnostics.pdfParserInitialized = true

      diagnostics.stage = 'worker_resolution'
      reportDiagnostics()
      const requireFromProject = createRequire(`${process.cwd()}/package.json`)
      const workerPath = requireFromProject.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')
      const packageRoot = path.resolve(path.dirname(workerPath), '../..')
      GlobalWorkerOptions.workerSrc = pathToFileURL(workerPath).href
      diagnostics.workerResolved = true

      const loadingTask = getDocument({
        data: new Uint8Array(buffer),
        isEvalSupported: false,
        cMapUrl: path.join(packageRoot, 'cmaps') + path.sep,
        cMapPacked: true,
        standardFontDataUrl: path.join(packageRoot, 'standard_fonts') + path.sep,
      })
      try {
        diagnostics.stage = 'document_loading'
        reportDiagnostics()
        const document = await loadingTask.promise
        diagnostics.pagesDetected = document.numPages
        diagnostics.stage = 'text_extraction'
        reportDiagnostics()
        const pages: string[] = []
        for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
          const page = await document.getPage(pageNumber)
          const content = await page.getTextContent()
          pages.push(content.items
            .map((item) => 'str' in item ? `${item.str}${item.hasEOL ? '\n' : ' '}` : '')
            .join('')
            .trim())
        }
        diagnostics.stage = 'text_validation'
        const text = normalizeExtractedResumeText(pages.join('\n\n'))
        diagnostics.extractedTextLength = text.length
        reportDiagnostics()
        if (text.length < 40) throw new ResumeExtractionError('no_selectable_text')
        diagnostics.stage = 'complete'
        diagnostics.errorCategory = null
        reportDiagnostics()
        return text
      } finally {
        await loadingTask.destroy()
      }
    } catch (error) {
      const errorName = error instanceof Error ? error.name : ''
      const code: ResumeExtractionErrorCode = error instanceof ResumeExtractionError ? error.code
        : errorName === 'PasswordException' ? 'password_protected'
          : errorName === 'InvalidPDFException' || errorName === 'MissingPDFException' ? 'invalid_pdf'
            : 'pdf_processing_failed'
      diagnostics.errorCategory = error instanceof ResumeExtractionError ? error.code : getResumeExtractionErrorCategory(error)
      reportDiagnostics()
      throw new ResumeExtractionError(
        code,
        { ...diagnostics },
        error instanceof ResumeExtractionError ? error.cause : error,
      )
    }
  }
  diagnostics.stage = 'docx_extraction'
  reportDiagnostics()
  try {
    const mammoth = await import('mammoth')
    const text = assertReadableResumeText((await mammoth.extractRawText({ buffer })).value)
    diagnostics.extractedTextLength = text.length
    diagnostics.stage = 'complete'
    reportDiagnostics()
    return text
  } catch (error) {
    if (error instanceof ResumeExtractionError) throw error
    diagnostics.errorCategory = getResumeExtractionErrorCategory(error)
    reportDiagnostics()
    throw new ResumeExtractionError('invalid_docx', { ...diagnostics }, error)
  }
}

export function isSupportedResumeType(type: string): type is SupportedResumeType {
  return SUPPORTED_RESUME_TYPES.includes(type as SupportedResumeType)
}
