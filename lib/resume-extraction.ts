import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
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
  stage: 'signature_validation' | 'pdfjs_module_resolution' | 'pdfjs_initialization' | 'worker_resolution' | 'document_loading' | 'text_extraction' | 'text_validation' | 'docx_extraction' | 'complete'
  runtime: 'nodejs' | 'edge' | 'unknown'
  nodeVersion: string | null
  pdfParserInitialized: boolean | null
  pdfjsModuleResolutionStatus: 'not_attempted' | 'resolved' | 'failed'
  pdfjsModuleImportStatus: 'not_attempted' | 'loading' | 'succeeded' | 'failed'
  workerResolutionStatus: 'not_attempted' | 'resolved' | 'failed'
  workerResolved: boolean | null
  workerFileExists: boolean | null
  standardFontPathResolutionStatus: 'not_attempted' | 'resolved' | 'failed'
  standardFontPathExists: boolean | null
  cMapPathResolutionStatus: 'not_attempted' | 'resolved' | 'failed'
  cMapPathExists: boolean | null
  pagesDetected: number | null
  extractedTextLength: number
  errorCategory: string | null
  errorName: string | null
  errorMessage: string | null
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

function sanitizeDiagnosticText(value: string) {
  return value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\b(Bearer|Basic)\s+\S+/gi, '$1 [redacted]')
    .replace(/\b(password|token|secret|api[_-]?key|authorization)\s*[:=]\s*[^,\s]+/gi, '$1=[redacted]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email redacted]')
    .replace(/\b(?:\+?\d[\d\s().-]{7,}\d)\b/g, '[phone redacted]')
    .replace(/https?:\/\/\S+/gi, '[URL redacted]')
    .replace(/file:\/\/\//gi, '/')
    .replace(/\/Users\/[^/\s)]+/g, '/[user redacted]')
    .replace(/\/home\/[^/\s)]+/g, '/[user redacted]')
    .replace(/\/var\/task/g, '[deployment root]')
    .slice(0, 400)
}

export function getResumeExtractionErrorDetails(error: unknown) {
  if (!(error instanceof Error)) {
    return { name: typeof error, message: 'A non-Error value was thrown.', stackFrames: [] }
  }
  return {
    name: sanitizeDiagnosticText(error.name || 'Error'),
    message: sanitizeDiagnosticText(error.message || 'No error message was provided.'),
    stackFrames: (error.stack ?? '')
      .split('\n')
      .slice(1, 7)
      .map((frame) => sanitizeDiagnosticText(frame.trim()))
      .filter(Boolean),
  }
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
  const nodeVersion = typeof process !== 'undefined' ? process.versions?.node ?? null : null
  const diagnostics: ResumeExtractionDiagnostics = {
    stage: 'signature_validation',
    runtime: nodeVersion ? 'nodejs' : typeof process === 'undefined' ? 'edge' : 'unknown',
    nodeVersion,
    pdfParserInitialized: type === 'application/pdf' ? false : null,
    pdfjsModuleResolutionStatus: 'not_attempted',
    pdfjsModuleImportStatus: 'not_attempted',
    workerResolutionStatus: 'not_attempted',
    workerResolved: null,
    workerFileExists: null,
    standardFontPathResolutionStatus: 'not_attempted',
    standardFontPathExists: null,
    cMapPathResolutionStatus: 'not_attempted',
    cMapPathExists: null,
    pagesDetected: null,
    extractedTextLength: 0,
    errorCategory: null,
    errorName: null,
    errorMessage: null,
  }
  const reportDiagnostics = () => onDiagnostics?.({ ...diagnostics })

  if (!hasValidFileSignature(type, buffer)) {
    diagnostics.errorCategory = 'unsupported_format'
    reportDiagnostics()
    throw new ResumeExtractionError('unsupported_format', { ...diagnostics })
  }
  if (type === 'application/pdf') {
    try {
      diagnostics.stage = 'pdfjs_module_resolution'
      reportDiagnostics()
      const requireFromProject = createRequire(`${process.cwd()}/package.json`)
      const pdfjsModulePath = requireFromProject.resolve('pdfjs-dist/legacy/build/pdf.mjs')
      diagnostics.pdfjsModuleResolutionStatus = existsSync(pdfjsModulePath) ? 'resolved' : 'failed'
      if (diagnostics.pdfjsModuleResolutionStatus === 'failed') {
        throw new Error('Resolved PDF.js module path does not exist.')
      }

      diagnostics.stage = 'pdfjs_initialization'
      diagnostics.pdfjsModuleImportStatus = 'loading'
      reportDiagnostics()
      let pdfjs: import('./pdfjs-runtime').PdfjsModule
      try {
        const pdfjsRuntime = await import('./pdfjs-runtime')
        pdfjs = await pdfjsRuntime.loadPdfjs()
        diagnostics.pdfjsModuleImportStatus = 'succeeded'
      } catch (error) {
        diagnostics.pdfjsModuleImportStatus = 'failed'
        throw error
      }
      const { getDocument, GlobalWorkerOptions } = pdfjs
      diagnostics.pdfParserInitialized = true

      diagnostics.stage = 'worker_resolution'
      diagnostics.workerResolutionStatus = 'failed'
      reportDiagnostics()
      const workerPath = requireFromProject.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')
      diagnostics.workerFileExists = existsSync(workerPath)
      if (!diagnostics.workerFileExists) throw new Error('Resolved PDF.js worker path does not exist.')
      const packageRoot = path.resolve(path.dirname(workerPath), '../..')
      GlobalWorkerOptions.workerSrc = pathToFileURL(workerPath).href
      diagnostics.workerResolved = true
      diagnostics.workerResolutionStatus = 'resolved'
      const standardFontPath = path.join(packageRoot, 'standard_fonts')
      diagnostics.standardFontPathExists = existsSync(standardFontPath)
      diagnostics.standardFontPathResolutionStatus = diagnostics.standardFontPathExists ? 'resolved' : 'failed'
      const cMapPath = path.join(packageRoot, 'cmaps')
      diagnostics.cMapPathExists = existsSync(cMapPath)
      diagnostics.cMapPathResolutionStatus = diagnostics.cMapPathExists ? 'resolved' : 'failed'
      if (!diagnostics.standardFontPathExists || !diagnostics.cMapPathExists) {
        throw new Error('PDF.js standard font or CMap assets are unavailable.')
      }

      const loadingTask = getDocument({
        data: new Uint8Array(buffer),
        isEvalSupported: false,
        cMapUrl: cMapPath + path.sep,
        cMapPacked: true,
        standardFontDataUrl: standardFontPath + path.sep,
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
      const originalError = error instanceof ResumeExtractionError ? error.cause : error
      if (originalError !== undefined) {
        const details = getResumeExtractionErrorDetails(originalError)
        diagnostics.errorName = details.name
        diagnostics.errorMessage = details.message
      }
      if (diagnostics.stage === 'pdfjs_module_resolution' && diagnostics.pdfjsModuleResolutionStatus === 'not_attempted') {
        diagnostics.pdfjsModuleResolutionStatus = 'failed'
      }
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
