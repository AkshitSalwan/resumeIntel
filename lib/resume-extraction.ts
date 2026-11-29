import { createRequire } from 'node:module'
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

export class ResumeExtractionError extends Error {
  constructor(readonly code: ResumeExtractionErrorCode) {
    super(code)
    this.name = 'ResumeExtractionError'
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

export async function extractResumeText(type: SupportedResumeType, buffer: Buffer) {
  if (!hasValidFileSignature(type, buffer)) throw new ResumeExtractionError('unsupported_format')
  if (type === 'application/pdf') {
    const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const requireFromProject = createRequire(`${process.cwd()}/package.json`)
    GlobalWorkerOptions.workerSrc = pathToFileURL(
      requireFromProject.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs'),
    ).href
    const loadingTask = getDocument({ data: new Uint8Array(buffer), isEvalSupported: false })
    try {
      const document = await loadingTask.promise
      const pages: string[] = []
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
        const page = await document.getPage(pageNumber)
        const content = await page.getTextContent()
        pages.push(content.items
          .map((item) => 'str' in item ? `${item.str}${item.hasEOL ? '\n' : ' '}` : '')
          .join('')
          .trim())
      }
      return assertReadableResumeText(pages.join('\n\n'))
    } catch (error) {
      if (error instanceof ResumeExtractionError) throw error
      const errorName = error instanceof Error ? error.name : ''
      if (errorName === 'PasswordException') throw new ResumeExtractionError('password_protected')
      if (errorName === 'InvalidPDFException' || errorName === 'MissingPDFException') {
        throw new ResumeExtractionError('invalid_pdf')
      }
      throw new ResumeExtractionError('pdf_processing_failed')
    } finally {
      await loadingTask.destroy()
    }
  }
  try {
    const mammoth = await import('mammoth')
    return assertReadableResumeText((await mammoth.extractRawText({ buffer })).value)
  } catch (error) {
    if (error instanceof ResumeExtractionError) throw error
    throw new ResumeExtractionError('invalid_docx')
  }
}

export function isSupportedResumeType(type: string): type is SupportedResumeType {
  return SUPPORTED_RESUME_TYPES.includes(type as SupportedResumeType)
}
