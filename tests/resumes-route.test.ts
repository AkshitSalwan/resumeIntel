import { once } from 'node:events'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import PDFDocument from 'pdfkit'
import { analyzeResume } from '../lib/analysis'
import { getResumeExtractionErrorDetails } from '../lib/resume-extraction'
import { POST } from '../app/api/resumes/route'

const mocks = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  createSupabaseServerClient: vi.fn(),
  query: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ getAuthenticatedUser: mocks.getAuthenticatedUser }))
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: mocks.createSupabaseServerClient }))
vi.mock('@/lib/db', () => ({ pool: { query: mocks.query } }))

async function createPdf(text: string, drawOnly = false, encrypted = false) {
  const document = new PDFDocument(encrypted ? { userPassword: 'resume-password', ownerPassword: 'owner-password' } : {})
  const chunks: Buffer[] = []
  document.on('data', (chunk: Buffer) => chunks.push(chunk))
  const finished = once(document, 'end')
  if (drawOnly) {
    document.rect(50, 50, 400, 18).fill('#222222')
  } else {
    document.text(text)
  }
  document.end()
  await finished
  return Buffer.concat(chunks)
}

function uploadRequest(file: File) {
  const formData = new FormData()
  formData.append('file', file)
  return new Request('http://localhost/api/resumes', { method: 'POST', body: formData })
}

describe('resume upload route extraction', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getAuthenticatedUser.mockResolvedValue({ user: { id: 'test-user' }, error: null })
    mocks.createSupabaseServerClient.mockResolvedValue({
      storage: {
        from: () => ({ upload: mocks.upload, remove: mocks.remove }),
      },
    })
    mocks.upload.mockResolvedValue({ data: { path: 'stored-resume' }, error: null })
    mocks.query.mockResolvedValue({
      rows: [{ id: 'resume-id', filename: 'resume.pdf', workflow_token: 'workflow-token' }],
    })
  })

  it('uploads PDF text to persistence and keeps it available to resume analysis', async () => {
    const pdf = await createPdf('Python SQL AWS experience across several software engineering projects with strong results.')
    const file = new File([new Uint8Array(pdf)], 'resume.pdf', { type: 'application/octet-stream' })
    const response = await POST(uploadRequest(file))
    const body = await response.json()

    expect(response.status).toBe(201)
    expect(mocks.upload).toHaveBeenCalledWith(
      expect.stringContaining('resume.pdf'),
      expect.any(Buffer),
      { contentType: 'application/pdf', upsert: false },
    )
    const extractedText = mocks.query.mock.calls[0][1][4] as string
    expect(extractedText).toContain('Python SQL AWS')
    expect(analyzeResume(extractedText, 'Required: Python, SQL, and AWS experience building reliable analytics. Preferred: Kubernetes and accessibility knowledge. The role must communicate findings clearly and validate data.').requirements.find((item) => item.id === 'python')?.status).toBe('matched')
    expect(body.resume.id).toBe('resume-id')
  })

  it('returns an OCR-specific error for PDFs without selectable text', async () => {
    const pdf = await createPdf('', true)
    const response = await POST(uploadRequest(new File([new Uint8Array(pdf)], 'scan.pdf', { type: 'application/pdf' })))
    const body = await response.json()

    expect(response.status).toBe(422)
    expect(body.error).toContain('OCR is not supported')
    expect(body).toMatchObject({
      code: 'no_selectable_text',
      diagnostics: {
        stage: 'text_validation',
        runtime: 'nodejs',
        nodeVersion: expect.any(String),
        pdfParserInitialized: true,
        pdfjsModuleResolutionStatus: 'resolved',
        pdfjsModuleImportStatus: 'succeeded',
        workerResolutionStatus: 'resolved',
        workerResolved: true,
        workerFileExists: true,
        standardFontPathResolutionStatus: 'resolved',
        standardFontPathExists: true,
        cMapPathResolutionStatus: 'resolved',
        cMapPathExists: true,
        pagesDetected: 1,
        extractedTextLength: 0,
        errorCategory: 'no_selectable_text',
      },
    })
    expect(mocks.upload).not.toHaveBeenCalled()
    expect(mocks.query).not.toHaveBeenCalled()
  })

  it('logs extraction diagnostics without exposing the uploaded filename', async () => {
    const pdf = await createPdf('', true)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const response = await POST(uploadRequest(new File(
        [new Uint8Array(pdf)],
        'private-candidate-name.pdf',
        { type: 'application/pdf' },
      )))
      expect(response.status).toBe(422)
      expect(log).toHaveBeenCalledWith('Resume extraction failed', expect.objectContaining({
        filename: '[redacted].pdf',
        mimeType: 'application/pdf',
        size: pdf.length,
        stage: 'text_validation',
        pdfParserInitialized: true,
        workerResolved: true,
        pagesDetected: 1,
        extractedTextLength: 0,
        errorCategory: 'no_selectable_text',
      }))
      expect(JSON.stringify(log.mock.calls)).not.toContain('private-candidate-name')
    } finally {
      log.mockRestore()
    }
  })

  it('sanitizes parser error messages and stack frames', () => {
    const details = getResumeExtractionErrorDetails(new Error(
      'Authorization: Bearer private-token; token=another-secret; user@example.com; /Users/alice/private',
    ))
    expect(details.message).not.toContain('private-token')
    expect(details.message).not.toContain('another-secret')
    expect(details.message).not.toContain('user@example.com')
    expect(details.message).not.toContain('/Users/alice')
    expect(details.stackFrames.every((frame) => !frame.includes('/Users/'))).toBe(true)
  })

  it('returns clear errors for empty and password-protected PDFs', async () => {
    const emptyResponse = await POST(uploadRequest(new File([], 'empty.pdf', { type: 'application/pdf' })))
    expect(emptyResponse.status).toBe(400)
    expect((await emptyResponse.json()).error).toBe('The resume file is empty.')

    const encryptedPdf = await createPdf('Confidential resume content with enough text to be a valid document.', false, true)
    const encryptedResponse = await POST(uploadRequest(new File([new Uint8Array(encryptedPdf)], 'private.pdf', { type: 'application/pdf' })))
    expect(encryptedResponse.status).toBe(422)
    expect((await encryptedResponse.json()).error).toContain('password-protected')
  })

  it('returns a useful format error for corrupted PDFs', async () => {
    const response = await POST(uploadRequest(new File(['%PDF-broken'], 'broken.pdf', { type: 'application/pdf' })))
    const body = await response.json()

    expect(response.status).toBe(422)
    expect(body.error).toContain('corrupted, or invalid')
    expect(body.error).not.toContain('InvalidPDFException')
  })
})
