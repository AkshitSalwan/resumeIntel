import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { getAuthenticatedUser } from '@/lib/auth'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { pool } from '@/lib/db'
import {
  extractResumeText,
  getResumeExtractionErrorCategory,
  getResumeExtractionErrorDetails,
  getSupportedResumeType,
  ResumeExtractionError,
  validateResumeFile,
  type ResumeExtractionDiagnostics,
} from '@/lib/resume-extraction'

export const runtime = 'nodejs'

export async function GET() {
  const auth = await getAuthenticatedUser()
  if (!auth.user) return NextResponse.json({ error: auth.error === 'not_configured' ? 'Authentication is not configured.' : 'Sign in to view resumes.' }, { status: auth.error === 'not_configured' ? 503 : 401 })
  try {
    const result = await pool.query(
      'SELECT id, filename, mime_type, size_bytes, storage_path, created_at FROM resumes WHERE owner_id = $1 ORDER BY created_at DESC',
      [auth.user.id],
    )
    return NextResponse.json({ resumes: result.rows })
  } catch (error) {
    console.error('Resume listing failed', error)
    return NextResponse.json({ error: 'Saved resumes could not be loaded.' }, { status: 503 })
  }
}

export async function POST(request: Request) {
  const auth = await getAuthenticatedUser()
  if (!auth.user) return NextResponse.json({ error: auth.error === 'not_configured' ? 'Authentication is not configured.' : 'Sign in to upload a resume.' }, { status: auth.error === 'not_configured' ? 503 : 401 })
  let file: File
  try {
    const formData = await request.formData()
    const formFile = formData.get('file')
    if (!(formFile instanceof File)) return NextResponse.json({ error: 'Resume file is required.' }, { status: 400 })
    file = formFile
  } catch {
    return NextResponse.json({ error: 'The upload request could not be read.' }, { status: 400 })
  }

  const resumeType = getSupportedResumeType(file)
  if (!resumeType) return NextResponse.json({ error: 'Only matching PDF and DOCX file types are supported.' }, { status: 400 })
  const validation = validateResumeFile(file)
  if (!validation.ok) return NextResponse.json({ error: validation.error }, { status: 400 })

  const diagnosticFilename = resumeType === 'application/pdf' ? '[redacted].pdf' : '[redacted].docx'
  let buffer: Buffer
  try {
    buffer = Buffer.from(await file.arrayBuffer())
  } catch (error) {
    console.error('Resume file buffer creation failed', {
      filename: diagnosticFilename,
      mimeType: file.type,
      size: file.size,
      stage: 'buffer_creation',
      errorCategory: getResumeExtractionErrorCategory(error),
    })
    return NextResponse.json({ error: 'The uploaded file could not be read. Please try again.' }, { status: 422 })
  }

  let extractedText: string
  let extractionDiagnostics: ResumeExtractionDiagnostics | undefined
  try {
    extractedText = await extractResumeText(resumeType, buffer, (diagnostics) => {
      extractionDiagnostics = diagnostics
    })
    console.info('Resume extraction completed', {
      filename: diagnosticFilename,
      mimeType: file.type,
      size: file.size,
      ...extractionDiagnostics,
    })
  } catch (error) {
    const originalError = error instanceof ResumeExtractionError ? error.cause : error
    const errorDetails = originalError === undefined ? null : getResumeExtractionErrorDetails(originalError)
    console.error('Resume extraction failed', {
      filename: diagnosticFilename,
      mimeType: file.type,
      size: file.size,
      ...(error instanceof ResumeExtractionError ? error.diagnostics : extractionDiagnostics),
      errorCategory: error instanceof ResumeExtractionError
        ? error.diagnostics?.errorCategory ?? error.code
        : getResumeExtractionErrorCategory(error),
      errorName: error instanceof ResumeExtractionError
        ? error.diagnostics?.errorName ?? errorDetails?.name ?? null
        : errorDetails?.name ?? null,
      errorMessage: error instanceof ResumeExtractionError
        ? error.diagnostics?.errorMessage ?? errorDetails?.message ?? null
        : errorDetails?.message ?? null,
      stackFrames: errorDetails?.stackFrames ?? [],
    })
    const failure = error instanceof ResumeExtractionError ? error.code : null
    let message: string
    switch (failure) {
      case 'no_selectable_text':
        message = resumeType === 'application/pdf'
          ? 'This PDF contains no selectable text. OCR is not supported; please upload a text-based PDF or DOCX.'
          : 'We could not find enough readable text in that DOCX. Please upload a valid document.'
        break
      case 'password_protected':
        message = 'This PDF is password-protected. Remove its password and upload it again.'
        break
      case 'unsupported_format':
        message = 'The file contents do not match its PDF or DOCX type.'
        break
      case 'invalid_pdf':
        message = 'This PDF appears to be empty, corrupted, or invalid. Please check the file and upload a valid PDF.'
        break
      case 'invalid_docx':
        message = 'This DOCX appears to be empty, corrupted, or invalid. Please check the file and upload a valid DOCX.'
        break
      default:
        message = resumeType === 'application/pdf'
          ? 'We could not extract text from this PDF. Please check the file and try again.'
          : 'We could not read that DOCX. Please check the file and try again.'
    }
    const safeDiagnostics = error instanceof ResumeExtractionError ? error.diagnostics : extractionDiagnostics
    return NextResponse.json({
      error: message,
      code: error instanceof ResumeExtractionError ? error.code : 'extraction_failed',
      ...(safeDiagnostics ? { diagnostics: safeDiagnostics } : {}),
    }, { status: failure === 'unsupported_format' ? 400 : 422 })
  }

  const storagePath = `${auth.user.id}/${randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`
  const workflowToken = randomUUID()
  const supabase = await createSupabaseServerClient()
  const storageResult = await supabase.storage.from('resumes').upload(storagePath, buffer, { contentType: resumeType, upsert: false })
  if (storageResult.error) {
    console.error('Resume storage persistence failed', { filename: diagnosticFilename, error: storageResult.error })
    return NextResponse.json({ error: 'The resume could not be stored securely. Please try again.' }, { status: 503 })
  }

  try {
    const result = await pool.query(
      `INSERT INTO resumes (owner_id, filename, mime_type, size_bytes, extracted_text, storage_path, workflow_token) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, filename, created_at, workflow_token`,
      [auth.user.id, file.name, resumeType, file.size, extractedText.trim(), storagePath, workflowToken],
    )

    return NextResponse.json({ resume: result.rows[0] }, { status: 201 })
  } catch (error) {
    await supabase.storage.from('resumes').remove([storagePath]).catch((cleanupError) => console.error('Resume storage cleanup failed', cleanupError))
    console.error('Resume persistence failed', { filename: diagnosticFilename, error })
    return NextResponse.json({ error: 'The resume was extracted but could not be saved. Please try again.' }, { status: 503 })
  }
}
