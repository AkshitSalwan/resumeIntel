import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getAuthenticatedUser } from '@/lib/auth'
import { pool } from '@/lib/db'
import { readFutureSkillsArtifacts } from '@/lib/future-skills/data'

export const runtime = 'nodejs'

const skillIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,119}$/)
const mutationSchema = z.object({
  resumeId: z.string().uuid(),
  skillId: skillIdSchema,
  status: z.enum(['interested', 'learning', 'completed']).optional(),
}).strict()
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function privateJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

async function parseRequest(request: Request) {
  const rawBody = await request.text()
  if (rawBody.length > 1024) return { error: privateJson({ error: 'Request body exceeds the allowed size.' }, 413) }
  try {
    const parsed = mutationSchema.safeParse(JSON.parse(rawBody))
    return parsed.success
      ? { data: parsed.data }
      : { error: privateJson({ error: 'Provide a valid resume, skill identifier, and learning status.' }, 400) }
  } catch {
    return { error: privateJson({ error: 'Request body must be valid JSON.' }, 400) }
  }
}

export async function GET(request: Request) {
  const auth = await getAuthenticatedUser()
  if (!auth.user) {
    return privateJson({ error: auth.error === 'not_configured' ? 'Authentication is not configured.' : 'Sign in to view your learning list.' }, auth.error === 'not_configured' ? 503 : 401)
  }

  const requestedResumeId = new URL(request.url).searchParams.get('resumeId')
  if (requestedResumeId && !UUID.test(requestedResumeId)) return privateJson({ error: 'resumeId must be a valid resume identifier.' }, 400)
  try {
    const resumeResult = requestedResumeId
      ? await pool.query({
        text: 'SELECT id FROM resumes WHERE id = $1 AND owner_id = $2 LIMIT 1',
        values: [requestedResumeId, auth.user.id],
      })
      : await pool.query({
        text: 'SELECT id FROM resumes WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 1',
        values: [auth.user.id],
      })
    const resume = resumeResult.rows[0] as { id: string } | undefined
    if (requestedResumeId && !resume) return privateJson({ error: 'Resume not found.' }, 404)
    if (!resume) return privateJson({ resumeId: null, skills: [] })

    const result = await pool.query({
      text: 'SELECT skill_id, skill_name, status, created_at, updated_at FROM qwen_skill_learning_list WHERE owner_id = $1 AND resume_id = $2 ORDER BY updated_at DESC',
      values: [auth.user.id, resume.id],
    })
    return privateJson({ resumeId: resume.id, skills: result.rows })
  } catch (error) {
    console.error('Learning list retrieval failed', error)
    return privateJson({ error: 'Learning list is unavailable. Apply the Qwen recommendations database migration and try again.' }, 503)
  }
}

export async function PUT(request: Request) {
  const auth = await getAuthenticatedUser()
  if (!auth.user) {
    return privateJson({ error: auth.error === 'not_configured' ? 'Authentication is not configured.' : 'Sign in to update your learning list.' }, auth.error === 'not_configured' ? 503 : 401)
  }
  const parsed = await parseRequest(request)
  if (parsed.error) return parsed.error

  try {
    const resumeResult = await pool.query({
      text: 'SELECT id FROM resumes WHERE id = $1 AND owner_id = $2 LIMIT 1',
      values: [parsed.data.resumeId, auth.user.id],
    })
    if (!resumeResult.rows[0]) return privateJson({ error: 'Resume not found.' }, 404)
    const artifacts = await readFutureSkillsArtifacts()
    const skill = artifacts.skills.find((item) => item.skillId === parsed.data.skillId)
    if (!skill) return privateJson({ error: 'That skill is not in the supported Future Skills dataset.' }, 400)
    const result = await pool.query({
      text: `INSERT INTO qwen_skill_learning_list (owner_id, resume_id, skill_id, skill_name, status)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (owner_id, resume_id, skill_id)
        DO UPDATE SET skill_name = EXCLUDED.skill_name, status = EXCLUDED.status, updated_at = now()
        RETURNING skill_id, skill_name, status, created_at, updated_at`,
      values: [auth.user.id, parsed.data.resumeId, skill.skillId, skill.skillName, parsed.data.status ?? 'interested'],
    })
    return privateJson({ skill: result.rows[0] }, 200)
  } catch (error) {
    console.error('Learning list update failed', error)
    return privateJson({ error: 'The learning-list update could not be saved.' }, 503)
  }
}

export async function DELETE(request: Request) {
  const auth = await getAuthenticatedUser()
  if (!auth.user) {
    return privateJson({ error: auth.error === 'not_configured' ? 'Authentication is not configured.' : 'Sign in to update your learning list.' }, auth.error === 'not_configured' ? 503 : 401)
  }
  const parsed = await parseRequest(request)
  if (parsed.error) return parsed.error

  try {
    const result = await pool.query({
      text: 'DELETE FROM qwen_skill_learning_list WHERE owner_id = $1 AND resume_id = $2 AND skill_id = $3 RETURNING skill_id',
      values: [auth.user.id, parsed.data.resumeId, parsed.data.skillId],
    })
    return privateJson({ removed: result.rowCount === 1 })
  } catch (error) {
    console.error('Learning list removal failed', error)
    return privateJson({ error: 'The learning-list item could not be removed.' }, 503)
  }
}
