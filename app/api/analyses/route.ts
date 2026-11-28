import { NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/auth'
import { analyzeResume, validateJobDescription } from '@/lib/analysis'
import { pool } from '@/lib/db'
import { createSupabaseServerClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'

export async function GET() {
  const auth = await getAuthenticatedUser()
  if (!auth.user) return NextResponse.json({ error: auth.error === 'not_configured' ? 'Authentication is not configured.' : 'Sign in to view analyses.' }, { status: auth.error === 'not_configured' ? 503 : 401 })
  try {
    const result = await pool.query(
      `SELECT id, resume_id, job_description, result, created_at FROM analyses WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 20`,
      [auth.user.id],
    )
    return NextResponse.json({ analyses: result.rows })
  } catch (error) {
    console.error('Analysis history retrieval failed', error)
    return NextResponse.json({ error: 'Saved analyses could not be loaded.' }, { status: 503 })
  }
}

export async function POST(request: Request) {
  const auth = await getAuthenticatedUser()
  if (!auth.user) return NextResponse.json({ error: auth.error === 'not_configured' ? 'Authentication is not configured.' : 'Sign in to create an analysis.' }, { status: auth.error === 'not_configured' ? 503 : 401 })
  const body = await request.json().catch(() => null)
  const resumeId = typeof body?.resumeId === 'string' ? body.resumeId.trim() : ''
  const workflowToken = typeof body?.workflowToken === 'string' ? body.workflowToken.trim() : ''
  const rawJobDescription = typeof body?.jobDescription === 'string' ? body.jobDescription : ''
  const targetRoleInput = typeof body?.targetRole === 'string' ? body.targetRole.trim() : ''
  const rawTargetRole = targetRoleInput.replace(/\s+/g, ' ')
  const validation = validateJobDescription(rawJobDescription)
  if (!resumeId || !validation.ok) return NextResponse.json({ error: !resumeId ? 'A resume is required.' : validation.error }, { status: 400 })
  if (!rawTargetRole) return NextResponse.json({ error: 'A target career role is required.' }, { status: 400 })
  if (rawTargetRole.length > 120 || /[\u0000-\u001f\u007f]/.test(targetRoleInput)) return NextResponse.json({ error: 'Target roles must be a single line of 120 characters or fewer.' }, { status: 400 })

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const resume = await client.query(`SELECT id, extracted_text FROM resumes WHERE id = $1 AND owner_id = $2 LIMIT 1`, [resumeId, auth.user.id])
    if (!resume.rows[0]) {
      await client.query('ROLLBACK')
      return NextResponse.json({ error: 'Resume not found.' }, { status: 404 })
    }
    let result
    try {
      const analysis = analyzeResume(resume.rows[0].extracted_text, validation.value)
      result = rawTargetRole ? { ...analysis, targetRole: rawTargetRole } : analysis
    } catch (error) {
      await client.query('ROLLBACK')
      await cleanupFailedWorkflowResume(auth.user.id, resumeId, workflowToken)
      throw error
    }
    const saved = await client.query(
      `INSERT INTO analyses (owner_id, resume_id, job_description, result) VALUES ($1, $2, $3, $4::jsonb) RETURNING id, resume_id, job_description, result, created_at`,
      [auth.user.id, resumeId, validation.value, JSON.stringify(result)],
    )
    await client.query('COMMIT')
    return NextResponse.json({ analysis: saved.rows[0] }, { status: 201 })
  } catch (error) {
    await client.query('ROLLBACK').catch((rollbackError) => console.error('Analysis rollback failed', rollbackError))
    await cleanupFailedWorkflowResume(auth.user.id, resumeId, workflowToken)
    console.error('Analysis persistence failed', { resumeId, error })
    return NextResponse.json({ error: 'The analysis could not be saved. Please try again.' }, { status: 503 })
  } finally {
    client.release()
  }

  async function cleanupFailedWorkflowResume(ownerId: string, resumeId: string, workflowToken: string) {
    if (!workflowToken) return
    try {
      const cleanup = await pool.query(
        'DELETE FROM resumes WHERE id = $1 AND owner_id = $2 AND workflow_token = $3 RETURNING storage_path',
        [resumeId, ownerId, workflowToken],
      )
      const storagePath = cleanup.rows[0]?.storage_path
      if (storagePath) {
        const supabase = await createSupabaseServerClient()
        const result = await supabase.storage.from('resumes').remove([storagePath])
        if (result.error) console.error('Failed workflow Storage cleanup failed', { resumeId, error: result.error })
      }
    } catch (cleanupError) {
      console.error('Failed workflow resume cleanup failed', { resumeId, error: cleanupError })
    }
  }
}
