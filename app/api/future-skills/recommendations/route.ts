import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getAuthenticatedUser } from '@/lib/auth'
import { pool } from '@/lib/db'
import { estimateSkillProficiencies } from '@/lib/analysis'
import { FutureSkillsArtifactError, readFutureSkillsArtifacts } from '@/lib/future-skills/data'
import { buildPersonalizedSkills, buildRoadmapRecommendations, type SavedRequirement } from '@/lib/future-skills/personalization'
import {
  generateQwenRecommendations,
  getQwenProviderCacheKey,
  getQwenProviderStatus,
  QwenProviderError,
  type QwenCandidateSkill,
  type QwenIdentifiedGap,
  type QwenLearningListItem,
  type QwenProfileSkill,
} from '@/lib/future-skills/qwen-provider'

export const runtime = 'nodejs'
export const maxDuration = 110

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const requestSchema = z.object({
  resumeId: z.string().uuid().optional(),
  regenerate: z.boolean().optional(),
}).strict()

const generationLimits = new Map<string, { count: number; resetAt: number }>()

function privateJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

function storedResult(value: unknown): Record<string, unknown> {
  let result = value
  if (typeof result === 'string') {
    try {
      result = JSON.parse(result) as unknown
    } catch {
      return {}
    }
  }
  return result && typeof result === 'object' && !Array.isArray(result) ? result as Record<string, unknown> : {}
}

function normalizeLabel(value: string) {
  return value.normalize('NFKC').trim().toLocaleLowerCase('en-US').replace(/\s+/g, ' ')
}

function sanitizeEvidenceExcerpt(value: string) {
  return value
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email removed]')
    .replace(/\bhttps?:\/\/\S+/gi, '[URL removed]')
    .replace(/\b(?:\+?\d[\d\s().-]{7,}\d)\b/g, '[phone removed]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240)
}

function readRequirements(value: unknown): SavedRequirement[] {
  const requirements = storedResult(value).requirements
  if (!Array.isArray(requirements)) return []
  return requirements.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return []
    const row = entry as Record<string, unknown>
    if (typeof row.label !== 'string' || !['matched', 'partial', 'missing', 'uncertain'].includes(String(row.status))) return []
    if (row.importance !== 'required' && row.importance !== 'preferred') return []
    return [{
      ...(typeof row.id === 'string' ? { id: row.id.slice(0, 120) } : {}),
      label: row.label.slice(0, 160),
      status: row.status as SavedRequirement['status'],
      importance: row.importance,
      ...(typeof row.evidence === 'string' ? { evidence: sanitizeEvidenceExcerpt(row.evidence) } : {}),
    }]
  })
}

function readProficiencyEstimates(value: unknown, resumeText: string) {
  const saved = storedResult(value).proficiencies
  const source = Array.isArray(saved) && saved.length > 0 ? saved : estimateSkillProficiencies(resumeText)
  const proficiencyByName = new Map<string, QwenProfileSkill['proficiencyEstimate']>()
  for (const entry of source) {
    if (!entry || typeof entry !== 'object') continue
    const row = entry as Record<string, unknown>
    const name = typeof row.normalizedName === 'string' ? row.normalizedName : row.skill
    if (typeof name !== 'string') continue
    const levels = ['NOT_ENOUGH_EVIDENCE', 'FOUNDATIONAL', 'INTERMEDIATE', 'ADVANCED']
    const confidences = ['LOW', 'MEDIUM', 'HIGH']
    if (!levels.includes(String(row.level)) || !confidences.includes(String(row.confidence))) continue
    const evidence = Array.isArray(row.evidence)
      ? row.evidence.flatMap((item) => {
        if (!item || typeof item !== 'object') return []
        const record = item as Record<string, unknown>
        if (typeof record.excerpt !== 'string' || typeof record.section !== 'string' || typeof record.signal !== 'string') return []
        return [{ excerpt: sanitizeEvidenceExcerpt(record.excerpt), section: record.section.slice(0, 40), signal: record.signal.slice(0, 60) }]
      }).filter((item) => item.excerpt.length > 0).slice(0, 3)
      : []
    proficiencyByName.set(normalizeLabel(name), {
      level: row.level as NonNullable<QwenProfileSkill['proficiencyEstimate']>['level'],
      confidence: row.confidence as NonNullable<QwenProfileSkill['proficiencyEstimate']>['confidence'],
      explanation: typeof row.explanation === 'string' ? row.explanation.slice(0, 240) : 'Deterministic estimate based on available resume evidence.',
      evidence,
    })
  }
  return proficiencyByName
}

function readTargetRole(value: unknown): string | null {
  const targetRole = storedResult(value).targetRole
  if (typeof targetRole !== 'string') return null
  const normalized = targetRole.trim().replace(/\s+/g, ' ')
  return normalized.length > 0 && normalized.length <= 120 && !/[\r\n]/.test(normalized) ? normalized : null
}

function allowGeneration(userId: string): boolean {
  const now = Date.now()
  for (const [id, bucket] of generationLimits) {
    if (bucket.resetAt <= now) generationLimits.delete(id)
  }
  if (generationLimits.size > 2000 && !generationLimits.has(userId)) return false
  const current = generationLimits.get(userId)
  if (!current || current.resetAt <= now) {
    generationLimits.set(userId, { count: 1, resetAt: now + 60_000 })
    return true
  }
  if (current.count >= 3) return false
  current.count += 1
  return true
}

function providerErrorResponse(error: unknown) {
  if (!(error instanceof QwenProviderError)) return null
  const status = error.code === 'invalid_input' ? 400
    : error.code === 'not_configured' ? 503
      : error.code === 'rate_limited' ? 429
      : error.code === 'input_too_large' ? 413
        : ['invalid_response', 'provider_auth_error', 'provider_generation_error'].includes(error.code) ? 502
          : 503
  return privateJson({ error: error.message, code: error.code }, status)
}

export async function GET(request: Request) {
  const auth = await getAuthenticatedUser()
  if (!auth.user) {
    return privateJson({ error: auth.error === 'not_configured' ? 'Authentication is not configured.' : 'Sign in to view recommendations.' }, auth.error === 'not_configured' ? 503 : 401)
  }

  const requestedResumeId = new URL(request.url).searchParams.get('resumeId')
  if (requestedResumeId && !UUID.test(requestedResumeId)) return privateJson({ error: 'resumeId must be a valid resume identifier.' }, 400)

  try {
    const resumeResult = requestedResumeId
      ? await pool.query({
        text: 'SELECT id, filename FROM resumes WHERE id = $1 AND owner_id = $2 LIMIT 1',
        values: [requestedResumeId, auth.user.id],
      })
      : await pool.query({
        text: 'SELECT id, filename FROM resumes WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 1',
        values: [auth.user.id],
      })
    const resume = resumeResult.rows[0] as { id: string; filename: string } | undefined
    if (requestedResumeId && !resume) return privateJson({ error: 'Resume not found.' }, 404)
    if (!resume) return privateJson({ resume: null, recommendation: null, provider: getQwenProviderStatus() })

    const analysisResult = await pool.query({
      text: "SELECT id, result->>'targetRole' AS target_role FROM analyses WHERE resume_id = $1 AND owner_id = $2 ORDER BY created_at DESC LIMIT 1",
      values: [resume.id, auth.user.id],
    })
    const latestAnalysis = analysisResult.rows[0] as { id: string; target_role: string | null } | undefined
    const savedResult = await pool.query({
      text: 'SELECT id, resume_id, analysis_id, model_id, input_fingerprint, recommendations, created_at FROM qwen_skill_recommendation_runs WHERE owner_id = $1 AND resume_id = $2 AND analysis_id IS NOT DISTINCT FROM $3 AND model_id = $4 ORDER BY created_at DESC LIMIT 1',
      values: [auth.user.id, resume.id, latestAnalysis?.id ?? null, getQwenProviderStatus().modelId],
    })
    return privateJson({
      resume: {
        id: resume.id,
        filename: resume.filename,
        hasAnalysis: Boolean(latestAnalysis),
        targetRole: latestAnalysis?.target_role ?? null,
      },
      recommendation: savedResult.rows[0] ?? null,
      provider: getQwenProviderStatus(),
    })
  } catch (error) {
    console.error('Qwen recommendation history retrieval failed', error)
    return privateJson({ error: 'Recommendation history is unavailable. Apply the Qwen recommendations database migration and try again.' }, 503)
  }
}

export async function POST(request: Request) {
  const auth = await getAuthenticatedUser()
  if (!auth.user) {
    return privateJson({ error: auth.error === 'not_configured' ? 'Authentication is not configured.' : 'Sign in to generate recommendations.' }, auth.error === 'not_configured' ? 503 : 401)
  }

  const rawBody = await request.text()
  if (rawBody.length > 1024) return privateJson({ error: 'Request body exceeds the allowed size.' }, 413)
  let body: unknown
  try {
    body = JSON.parse(rawBody)
  } catch {
    return privateJson({ error: 'Request body must be valid JSON.' }, 400)
  }
  const parsedBody = requestSchema.safeParse(body)
  if (!parsedBody.success) return privateJson({ error: 'Provide a valid resume identifier and generation option.' }, 400)
  const provider = getQwenProviderStatus()
  if (!provider.configured) {
    return privateJson({
      error: 'Qwen is not configured. Set the secure endpoint URL and server-only endpoint credentials.',
      code: 'not_configured',
    }, 503)
  }

  try {
    const resumeResult = parsedBody.data.resumeId
      ? await pool.query({
        text: 'SELECT id, extracted_text FROM resumes WHERE id = $1 AND owner_id = $2 LIMIT 1',
        values: [parsedBody.data.resumeId, auth.user.id],
      })
      : await pool.query({
        text: 'SELECT id, extracted_text FROM resumes WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 1',
        values: [auth.user.id],
      })
    const resume = resumeResult.rows[0] as { id: string; extracted_text: string } | undefined
    if (!resume) return privateJson({ error: 'Upload a resume before generating personalized recommendations.' }, parsedBody.data.resumeId ? 404 : 422)

    const analysisResult = await pool.query({
      text: 'SELECT id, result FROM analyses WHERE resume_id = $1 AND owner_id = $2 ORDER BY created_at DESC LIMIT 1',
      values: [resume.id, auth.user.id],
    })
    const analysis = analysisResult.rows[0] as { id: string; result: unknown } | undefined
    if (!analysis) return privateJson({ error: 'Run a resume-to-role analysis before generating personalized future-skill recommendations.' }, 422)
    const targetRole = readTargetRole(analysis.result)
    if (!targetRole) {
      return privateJson({ error: 'Add a selected target career role and rerun the analysis before generating role-aligned recommendations.' }, 422)
    }
    const requirements = readRequirements(analysis?.result)
    const artifacts = await readFutureSkillsArtifacts()
    const personalizedSkills = buildPersonalizedSkills(resume.extracted_text, artifacts.skills, requirements)
    const proficiencyByName = readProficiencyEstimates(analysis.result, resume.extracted_text)
    const profileSkills: QwenProfileSkill[] = personalizedSkills
      .filter((skill) => skill.resumeSignal === 'mentioned')
      .map((skill) => {
        const requirement = requirements.find((item) => item.id === skill.skillId || normalizeLabel(item.label) === normalizeLabel(skill.skillName))
        return {
          skillId: skill.skillId,
          skillName: skill.skillName,
          requirementStatus: skill.jobRequirementStatus,
          importance: requirement?.importance ?? null,
          proficiencyEstimate: proficiencyByName.get(normalizeLabel(skill.skillName)) ?? null,
        }
      })
    if (profileSkills.length === 0) {
      return privateJson({ error: 'No supported resume skill mentions were detected. Add skills recognized by the current taxonomy before requesting recommendations.' }, 422)
    }

    const learningResult = await pool.query({
      text: "SELECT skill_id, skill_name, status FROM qwen_skill_learning_list WHERE owner_id = $1 AND resume_id = $2 ORDER BY updated_at DESC",
      values: [auth.user.id, resume.id],
    })
    const learningList: QwenLearningListItem[] = learningResult.rows.flatMap((row) => {
      if (
        typeof row.skill_id !== 'string'
        || typeof row.skill_name !== 'string'
        || !['interested', 'learning', 'completed'].includes(String(row.status))
      ) return []
      return [{ skillId: row.skill_id, skillName: row.skill_name, status: row.status as QwenLearningListItem['status'] }]
    })
    const detectedSkillIds = new Set(profileSkills.map((skill) => skill.skillId))
    const learningSkillIds = new Set(learningList.map((skill) => skill.skillId))
    const roleRequirementIds = new Set(requirements.flatMap((item) => (
      item.id && item.status !== 'uncertain' ? [item.id] : []
    )))
    const identifiedGaps: QwenIdentifiedGap[] = requirements.flatMap((item) => {
      if (!item.id || (item.status !== 'partial' && item.status !== 'missing')) return []
      const skill = artifacts.skills.find((candidate) => candidate.skillId === item.id)
      if (!skill) return []
      return [{
        skillId: item.id,
        skillName: skill.skillName,
        status: item.status,
        importance: item.importance,
        evidence: item.evidence ?? 'No contextual evidence was recorded for this role requirement.',
      }]
    })
    const roadmapCandidates = buildRoadmapRecommendations({ profile: personalizedSkills, signals: artifacts.skills })
      .filter((candidate) => (
        !detectedSkillIds.has(candidate.skillId)
        && !learningSkillIds.has(candidate.skillId)
        && candidate.buildsOn.some((skillId) => detectedSkillIds.has(skillId))
      ))
    if (roadmapCandidates.length === 0) {
      return privateJson({ error: 'No new complementary candidates remain after excluding detected skills and your learning list.' }, 422)
    }
    const candidates: QwenCandidateSkill[] = roadmapCandidates.flatMap((candidate) => {
      const buildsOn = candidate.buildsOn.filter((skillId) => detectedSkillIds.has(skillId))
      const targetRoleRequirementIds = [
        ...(roleRequirementIds.has(candidate.skillId) ? [candidate.skillId] : []),
        ...buildsOn.filter((skillId) => roleRequirementIds.has(skillId)),
      ]
      if (targetRoleRequirementIds.length === 0) return []
      return [{
      skillId: candidate.skillId,
      skillName: candidate.skillName,
      category: candidate.categories.join(', ') || 'Unclassified by the current skill taxonomy',
      buildsOn,
      prerequisites: candidate.allPrerequisites,
      historicalPostings: candidate.historicalPostings,
      companies: candidate.companies,
      sources: candidate.sources,
      historicalClassification: candidate.trend,
      historicalEvidence: candidate.marketEvidence,
      targetRoleRequirementIds: [...new Set(targetRoleRequirementIds)],
    }]
    }).slice(0, 30)
    if (candidates.length === 0) {
      return privateJson({ error: 'No evidence-supported complementary skills are linked to a requirement in the selected target role.' }, 422)
    }

    const inputFingerprint = createHash('sha256')
      .update(JSON.stringify({
        resumeId: resume.id,
        analysisId: analysis.id,
        targetRole,
        profileSkills,
        identifiedGaps,
        learningList,
        candidates,
        providerCacheKey: getQwenProviderCacheKey(),
      }))
      .digest('hex')
    if (!parsedBody.data.regenerate) {
      const cached = await pool.query({
        text: 'SELECT id, resume_id, analysis_id, model_id, input_fingerprint, recommendations, created_at FROM qwen_skill_recommendation_runs WHERE owner_id = $1 AND resume_id = $2 AND input_fingerprint = $3 ORDER BY created_at DESC LIMIT 1',
        values: [auth.user.id, resume.id, inputFingerprint],
      })
      if (cached.rows[0]) return privateJson({ recommendation: cached.rows[0], cached: true, provider: getQwenProviderStatus() })
    }
    if (!allowGeneration(auth.user.id)) {
      return privateJson({ error: 'Recommendation generation is limited to 3 requests per minute. Try again shortly.', code: 'rate_limited' }, 429)
    }

    const generated = await generateQwenRecommendations({ targetRole, profileSkills, identifiedGaps, learningList, candidates })
    const profileById = new Map(profileSkills.map((skill) => [skill.skillId, skill]))
    const candidateById = new Map(candidates.map((candidate) => [candidate.skillId, candidate]))
    const skillNameById = new Map(artifacts.skills.map((skill) => [skill.skillId, skill.skillName]))
    const recommendations = generated.recommendations.map((item) => {
      const candidate = candidateById.get(item.skillId)
      if (!candidate) return null
      const relatedSkills = item.relatedSkillIds.flatMap((skillId) => {
        const skill = profileById.get(skillId)
        return skill ? [{
          skillId,
          skillName: skill.skillName,
          evidenceNote: 'Resume mention only; proficiency is an estimate based on available contextual evidence.',
          proficiencyEstimate: skill.proficiencyEstimate,
        }] : []
      })
      const demonstratedPrerequisiteIds = candidate.prerequisites.filter((skillId) => profileById.has(skillId))
      const prerequisitesToLearn = candidate.prerequisites.filter((skillId) => !profileById.has(skillId))
      const hasHistoricalEvidence = candidate.historicalPostings > 0 && candidate.companies > 0
      const historicalMessage = hasHistoricalEvidence
        ? `${candidate.historicalPostings} dated posting mentions across ${candidate.companies} companies and ${candidate.sources} source families in the collected dataset.`
        : 'Historical market evidence is insufficient for this skill; this recommendation is based on the supported skill relationship and target-role requirements.'
      const linkedRequirements = requirements.filter((requirement) => (
        requirement.id && candidate.targetRoleRequirementIds.includes(requirement.id)
      ))
      const resumeEvidence = relatedSkills.flatMap((skill) => {
        const profile = profileById.get(skill.skillId)
        const evidence = profile?.proficiencyEstimate?.evidence ?? []
        const sourcedEvidence = evidence.map((item) => ({
          kind: 'resume-skill',
          skillId: skill.skillId,
          skillName: skill.skillName,
          source: 'Deterministic resume analyzer',
          sourceRecord: `analyses/${analysis.id}#proficiencies/${skill.skillId}`,
          detail: `${item.excerpt} (${item.section}; ${item.signal}).`,
        }))
        return sourcedEvidence.length > 0 ? sourcedEvidence : [{
          kind: 'resume-skill',
          skillId: skill.skillId,
          skillName: skill.skillName,
          source: 'Deterministic resume skill taxonomy',
          sourceRecord: `resumes/${resume.id}#skill=${skill.skillId}`,
          detail: 'A supported skill mention was detected; no contextual evidence was available to estimate proficiency.',
        }]
      })
      const roleEvidence = linkedRequirements.map((requirement) => ({
        kind: 'target-role-requirement',
        skillId: requirement.id,
        skillName: requirement.label,
        source: 'Deterministic resume-to-role analysis',
        sourceRecord: `analyses/${analysis.id}#requirements/${requirement.id}`,
        detail: `${targetRole} role requirement was marked ${requirement.status} (${requirement.importance}).`,
      }))
      const historicalEvidenceRecord = hasHistoricalEvidence ? {
        kind: 'historical-skill-demand',
        skillId: candidate.skillId,
        skillName: candidate.skillName,
        source: 'ResumeIntel dated job-posting report',
        sourceRecord: `ml/skill-intelligence/data/job-postings/reports/forecasting/emerging_skills.csv#skill_id=${candidate.skillId}`,
        detail: historicalMessage,
      } : null
      const evidence = [
        ...resumeEvidence,
        ...roleEvidence,
        ...(historicalEvidenceRecord ? [historicalEvidenceRecord] : []),
      ]
      return {
        skillId: candidate.skillId,
        skill: candidate.skillName,
        skillName: candidate.skillName,
        category: candidate.category,
        priority: item.priority,
        prioritySource: 'Model-generated learning priority; not a demand forecast.',
        reason: item.explanation,
        explanation: item.explanation,
        explanationSource: 'Generated by the configured pretrained Qwen model.',
        relatedExistingSkills: relatedSkills,
        existing_skill_connection: relatedSkills.map((skill) => skill.skillName),
        prerequisitesAlreadyDemonstrated: demonstratedPrerequisiteIds.map((skillId) => ({
          skillId,
          skillName: skillNameById.get(skillId) ?? skillId,
          evidenceNote: 'Resume mention only; not a proficiency assessment.',
        })),
        prerequisitesStillToLearn: prerequisitesToLearn.map((skillId) => ({
          skillId,
          skillName: skillNameById.get(skillId) ?? skillId,
          evidenceNote: 'Not detected by the supported resume taxonomy; this does not prove the skill is absent.',
        })),
        relevantRoles: [targetRole],
        historicalEvidence: {
          available: hasHistoricalEvidence,
          message: historicalMessage,
          datedPostings: candidate.historicalPostings,
          companies: candidate.companies,
          sourceFamilies: candidate.sources,
          classification: candidate.historicalClassification,
          dateRange: { start: artifacts.coverage.startDate, end: artifacts.coverage.endDate },
          limitation: 'Describes the collected posting sample only. Missing observations are not zero demand. This is not a forecast.',
        },
        forecast: null,
        difficulty: { estimate: item.difficulty, source: 'Model estimate, not a validated assessment.' },
        learning_path: item.learningRoadmap,
        learningRoadmap: item.learningRoadmap,
        project: item.practicalProject,
        practicalProject: item.practicalProject,
        evidence,
        evidenceReferences: hasHistoricalEvidence ? [{
          source: 'ResumeIntel collected dated job-posting dataset',
          sourceRecord: `ml/skill-intelligence/data/job-postings/reports/forecasting/emerging_skills.csv#skill_id=${candidate.skillId}`,
          startDate: artifacts.coverage.startDate,
          endDate: artifacts.coverage.endDate,
          postingMentions: candidate.historicalPostings,
          companies: candidate.companies,
          sourceFamilies: candidate.sources,
        }] : [],
      }
    }).filter((recommendation): recommendation is NonNullable<typeof recommendation> => recommendation !== null)
    if (recommendations.length === 0) {
      return privateJson({ error: 'Qwen did not return a usable recommendation for the current profile.' }, 502)
    }

    const saveResult = await pool.query({
      text: `INSERT INTO qwen_skill_recommendation_runs
        (owner_id, resume_id, analysis_id, model_id, input_fingerprint, recommendations)
        VALUES ($1, $2, $3, $4, $5, $6::jsonb)
        RETURNING id, resume_id, analysis_id, model_id, input_fingerprint, recommendations, created_at`,
      values: [auth.user.id, resume.id, analysis?.id ?? null, generated.modelId, inputFingerprint, JSON.stringify(recommendations)],
    })
    return privateJson({ recommendation: saveResult.rows[0], cached: false, provider: getQwenProviderStatus() }, 201)
  } catch (error) {
    const providerResponse = providerErrorResponse(error)
    if (providerResponse) return providerResponse
    if (error instanceof FutureSkillsArtifactError) {
      return privateJson({
        error: 'Recommendations are unavailable because a required historical dataset artifact is missing.',
        code: error.code,
        missingPath: error.missingPath,
      }, 503)
    }
    console.error('Qwen recommendation generation failed', error)
    return privateJson({ error: 'Recommendations could not be generated or saved. Verify the endpoint setup and database migration, then try again.' }, 503)
  }
}
