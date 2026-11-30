import { NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/auth'
import { pool } from '@/lib/db'
import { FutureSkillsArtifactError, readFutureSkillsArtifacts } from '@/lib/future-skills/data'
import { buildPersonalizedSkills, buildRoadmapRecommendations, type SavedRequirement } from '@/lib/future-skills/personalization'

export const runtime = 'nodejs'
export const maxDuration = 10

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function readRequirements(value: unknown): SavedRequirement[] {
  if (!value || typeof value !== 'object' || !('requirements' in value) || !Array.isArray(value.requirements)) return []
  return value.requirements.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return []
    const row = entry as Record<string, unknown>
    if (typeof row.label !== 'string' || !['matched', 'partial', 'missing', 'uncertain'].includes(String(row.status))) return []
    if (row.importance !== 'required' && row.importance !== 'preferred') return []
    return [{ label: row.label.slice(0, 160), status: row.status as SavedRequirement['status'], importance: row.importance }]
  })
}

function privateJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function GET(request: Request) {
  const auth = await getAuthenticatedUser()
  if (!auth.user) {
    return privateJson({ error: auth.error === 'not_configured' ? 'Authentication is not configured.' : 'Sign in to view Future Skills Intelligence.' }, auth.error === 'not_configured' ? 503 : 401)
  }

  const requestedResumeId = new URL(request.url).searchParams.get('resumeId')
  if (requestedResumeId && !UUID.test(requestedResumeId)) return privateJson({ error: 'resumeId must be a valid resume identifier.' }, 400)

  try {
    const artifacts = await readFutureSkillsArtifacts()
    const resumeResult = requestedResumeId
      ? await pool.query({
        text: 'SELECT id, filename, extracted_text, created_at FROM resumes WHERE id = $1 AND owner_id = $2 LIMIT 1',
        values: [requestedResumeId, auth.user.id],
      })
      : await pool.query({
        text: 'SELECT id, filename, extracted_text, created_at FROM resumes WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 1',
        values: [auth.user.id],
      })

    const resume = resumeResult.rows[0] as { id: string; filename: string; extracted_text: string; created_at: Date | string } | undefined
    if (requestedResumeId && !resume) return privateJson({ error: 'Resume not found.' }, 404)

    let requirements: SavedRequirement[] = []
    let latestAnalysisAt: Date | string | null = null
    if (resume) {
      const analysisResult = await pool.query({
        text: 'SELECT a.result, a.created_at FROM analyses a INNER JOIN resumes r ON r.id = a.resume_id AND r.owner_id = a.owner_id WHERE a.resume_id = $1 AND a.owner_id = $2 AND r.id = $1 ORDER BY a.created_at DESC LIMIT 1',
        values: [resume.id, auth.user.id],
      })
      const analysis = analysisResult.rows[0] as { result: unknown; created_at: Date | string } | undefined
      if (analysis) {
        const result = typeof analysis.result === 'string' ? JSON.parse(analysis.result) as unknown : analysis.result
        requirements = readRequirements(result)
        latestAnalysisAt = analysis.created_at
      }
    }

    const personalizedSkills = buildPersonalizedSkills(
      resume?.extracted_text ?? null,
      artifacts.skills,
      requirements,
    )
    const recommendations = buildRoadmapRecommendations({ profile: personalizedSkills, signals: artifacts.skills })
    return privateJson({
      ...artifacts,
      recommendations,
      resumeProfile: resume ? {
        status: 'ready',
        filename: resume.filename,
        uploadedAt: resume.created_at,
        latestAnalysisAt,
        skills: personalizedSkills,
      } : {
        status: 'no_resume',
        skills: personalizedSkills.map((skill) => ({ ...skill, resumeSignal: 'not_detected_by_supported_taxonomy' as const })),
      },
      methodology: {
        historical: 'Observed monthly skill share among eligible postings with reliable publication dates; absent months are not filled or interpolated.',
        classification: 'Exploratory screening labels from the repository audit, not statistically validated growth predictions.',
        resumeMatching: 'Uses the existing deterministic ResumeIntel skill taxonomy and exact skill-name matches. A non-detection is not proof that a person lacks a skill.',
      },
    })
  } catch (error) {
    console.error('Future Skills data request failed', error)
    if (error instanceof FutureSkillsArtifactError) {
      return privateJson({
        error: 'Future Skills data is unavailable because a required dataset artifact is missing.',
        code: error.code,
        missingPath: error.missingPath,
      }, 503)
    }
    return privateJson({ error: 'Future Skills data is temporarily unavailable.' }, 503)
  }
}
