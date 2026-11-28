import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth', () => ({ getAuthenticatedUser: vi.fn() }))
vi.mock('@/lib/db', () => ({ pool: { query: vi.fn() } }))
vi.mock('@/lib/future-skills/data', () => ({ readFutureSkillsArtifacts: vi.fn() }))
vi.mock('@/lib/future-skills/qwen-provider', () => ({
  getQwenProviderStatus: vi.fn(() => ({
    provider: 'openai-compatible-qwen-endpoint',
    configured: true,
    connection: 'not_verified',
    modelId: 'Qwen/Qwen3-4B-Instruct-2507',
    lastSuccessfulGenerationAt: null,
  })),
  getQwenProviderCacheKey: vi.fn(() => 'endpoint-cache-key'),
  generateQwenRecommendations: vi.fn(async () => ({
    modelId: 'Qwen/Qwen3-4B-Instruct-2507',
    recommendations: [{
      skillId: 'testing',
      priority: 'medium',
      explanation: 'Testing complements the detected React mention by enabling repeatable component checks.',
      relatedSkillIds: ['react'],
      difficulty: 'foundational',
      learningRoadmap: ['Learn unit-test fundamentals and assertions.', 'Write tests for a small React component.'],
      practicalProject: 'Add a focused test suite to a React feature and document what each test protects.',
    }],
  })),
  QwenProviderError: class QwenProviderError extends Error {
    constructor(public readonly code: string, message: string) {
      super(message)
    }
  },
}))

import { getAuthenticatedUser } from '@/lib/auth'
import { pool } from '@/lib/db'
import { readFutureSkillsArtifacts } from '@/lib/future-skills/data'
import { generateQwenRecommendations } from '@/lib/future-skills/qwen-provider'
import { POST } from '@/app/api/future-skills/recommendations/route'
import {
  DELETE as removeLearningSkill,
  GET as getLearningList,
  PUT as saveLearningSkill,
} from '@/app/api/future-skills/learning-list/route'

const authMock = vi.mocked(getAuthenticatedUser)
const queryMock = (pool as unknown as { query: ReturnType<typeof vi.fn> }).query
const generateMock = vi.mocked(generateQwenRecommendations)
const readArtifactsMock = vi.mocked(readFutureSkillsArtifacts)

const artifacts = {
  skills: [
    { skillId: 'react', skillName: 'React', classification: 'established' as const, recentObservedDelta: 0.1, totalPostings: 40, companyCount: 4, sourceCount: 2, persistentPeriods: 6 },
    { skillId: 'testing', skillName: 'Testing', classification: 'insufficient-data' as const, recentObservedDelta: 0, totalPostings: 20, companyCount: 2, sourceCount: 1, persistentPeriods: 4 },
  ],
  monthlyDemand: [],
  coverage: {
    status: 'insufficient_data_for_validated_forecasting',
    totalPostings: 50,
    usableDescriptions: 45,
    datedPostings: 20,
    sourceUpdatedOnly: 5,
    distinctMonths: 3,
    missingMonths: 1,
    companyCount: 4,
    sourceCount: 2,
    skillCount: 2,
    startDate: '2026-01-01',
    endDate: '2026-03-01',
  },
  forecast: {
    status: 'insufficient_data' as const,
    supportedHorizonsMonths: [],
    evaluation: 'not_run',
    reason: 'Insufficient data.',
    modelFeatureEnabled: false,
    modelProviderAvailable: false,
  },
}

function request(body: Record<string, unknown> = {}) {
  return new Request('http://localhost/api/future-skills/recommendations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  authMock.mockResolvedValue({ user: { id: 'user-a' } } as Awaited<ReturnType<typeof getAuthenticatedUser>>)
  readArtifactsMock.mockResolvedValue(artifacts)
})

describe('POST /api/future-skills/recommendations', () => {
  it('uses only owner-scoped resume analysis, validates Qwen output, and persists backend evidence', async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ id: 'resume-a', extracted_text: 'private resume text: React engineer' }] })
      .mockResolvedValueOnce({ rows: [{ id: 'analysis-a', result: {
        targetRole: 'Frontend Engineer',
        requirements: [{ id: 'react', label: 'React', status: 'matched', importance: 'required', evidence: 'Built React interfaces for internal tools.' }],
        proficiencies: [{
          skill: 'react',
          normalizedName: 'React',
          level: 'INTERMEDIATE',
          confidence: 'MEDIUM',
          explanation: 'A contextual resume example supports this estimate.',
          evidence: [{ excerpt: 'Built React interfaces for internal tools.', section: 'experience', signal: 'professional-responsibility' }],
        }],
      } }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{
        id: 'generation-a',
        resume_id: 'resume-a',
        analysis_id: 'analysis-a',
        model_id: 'Qwen/Qwen3-4B-Instruct-2507',
        input_fingerprint: 'a'.repeat(64),
        recommendations: [{ skillId: 'testing', historicalEvidence: { datedPostings: 20 }, forecast: null }],
        created_at: '2026-11-28T00:00:00.000Z',
      }] })

    const response = await POST(request())

    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({ cached: false })
    expect(queryMock.mock.calls[0][0]).toMatchObject({ values: ['user-a'] })
    expect(queryMock.mock.calls[0][0].text).toContain('owner_id = $1')
    expect(queryMock.mock.calls[1][0]).toMatchObject({ values: ['resume-a', 'user-a'] })
    expect(generateMock).toHaveBeenCalledOnce()
    expect(generateMock.mock.calls[0][0].profileSkills.map((skill) => skill.skillId)).toContain('react')
    expect(generateMock.mock.calls[0][0].profileSkills[0].proficiencyEstimate).toMatchObject({ level: 'INTERMEDIATE' })
    expect(generateMock.mock.calls[0][0].targetRole).toBe('Frontend Engineer')
    expect(generateMock.mock.calls[0][0].identifiedGaps).toEqual([])
    expect(generateMock.mock.calls[0][0].learningList).toEqual([])
    expect(generateMock.mock.calls[0][0].candidates.map((skill) => skill.skillId)).toEqual(['testing'])
    expect(JSON.stringify(generateMock.mock.calls[0][0])).not.toContain('private resume text')
    expect(queryMock.mock.calls[4][0].text).toContain('INSERT INTO qwen_skill_recommendation_runs')
    expect(queryMock.mock.calls[4][0].text).not.toContain('ON CONFLICT')
    expect(queryMock.mock.calls[4][0].values[0]).toBe('user-a')
    expect(queryMock.mock.calls[4][0].values[2]).toBe('analysis-a')
    const savedRecommendations = JSON.parse(queryMock.mock.calls[4][0].values[5] as string) as Array<Record<string, unknown>>
    expect(savedRecommendations[0]).toMatchObject({
      skillId: 'testing',
      skill: 'Testing',
      relevantRoles: ['Frontend Engineer'],
      evidence: expect.arrayContaining([expect.objectContaining({ sourceRecord: expect.stringContaining('emerging_skills.csv') })]),
      historicalEvidence: { datedPostings: 20, companies: 2, sourceFamilies: 1 },
      forecast: null,
    })
  })

  it('reuses a saved result for unchanged inputs unless regeneration is requested', async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ id: 'resume-a', extracted_text: 'React engineer' }] })
      .mockResolvedValueOnce({ rows: [{ id: 'analysis-a', result: {
        targetRole: 'Frontend Engineer',
        requirements: [{ id: 'react', label: 'React', status: 'matched', importance: 'required' }],
      } }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 'saved-a', recommendations: [], model_id: 'Qwen/Qwen3-4B-Instruct-2507' }] })
    const response = await POST(request())
    expect(response.status).toBe(200)
    expect((await response.json()).cached).toBe(true)
    expect(generateMock).not.toHaveBeenCalled()
    expect(queryMock).toHaveBeenCalledTimes(4)
  })

  it('creates a new immutable history row when explicitly regenerating identical inputs', async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ id: 'resume-a', extracted_text: 'React engineer' }] })
      .mockResolvedValueOnce({ rows: [{ id: 'analysis-a', result: {
        targetRole: 'Frontend Engineer',
        requirements: [{ id: 'react', label: 'React', status: 'matched', importance: 'required' }],
      } }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{
        id: 'generation-new',
        resume_id: 'resume-a',
        analysis_id: 'analysis-a',
        model_id: 'Qwen/Qwen3-4B-Instruct-2507',
        input_fingerprint: 'b'.repeat(64),
        recommendations: [{ skillId: 'testing' }],
        created_at: '2026-11-28T00:01:00.000Z',
      }] })

    const response = await POST(request({ regenerate: true }))
    expect(response.status).toBe(201)
    expect(generateMock).toHaveBeenCalledOnce()
    expect(queryMock).toHaveBeenCalledTimes(4)
    expect(queryMock.mock.calls[3][0].text).toContain('INSERT INTO qwen_skill_recommendation_runs')
    expect(queryMock.mock.calls[3][0].text).not.toContain('ON CONFLICT')
  })

  it('does not send candidates already in the owner-scoped learning list', async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ id: 'resume-a', extracted_text: 'React engineer' }] })
      .mockResolvedValueOnce({ rows: [{ id: 'analysis-a', result: {
        targetRole: 'Frontend Engineer',
        requirements: [{ id: 'react', label: 'React', status: 'matched', importance: 'required' }],
      } }] })
      .mockResolvedValueOnce({ rows: [{ skill_id: 'testing', skill_name: 'Testing', status: 'learning' }] })

    const response = await POST(request())
    expect(response.status).toBe(422)
    expect(generateMock).not.toHaveBeenCalled()
    expect(queryMock.mock.calls[2][0]).toMatchObject({ values: ['user-a', 'resume-a'] })
  })
})

describe('/api/future-skills/learning-list', () => {
  it('only reads learning records for the verified owner', async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ id: 'resume-a' }] })
      .mockResolvedValueOnce({ rows: [{ skill_id: 'testing', skill_name: 'Testing', status: 'learning' }] })
    const response = await getLearningList(new Request('http://localhost/api/future-skills/learning-list'))
    expect(response.status).toBe(200)
    expect(queryMock.mock.calls[0][0]).toMatchObject({ values: ['user-a'] })
    expect(queryMock.mock.calls[1][0]).toMatchObject({ values: ['user-a', 'resume-a'] })
  })

  it('does not return another user’s resume learning list', async () => {
    queryMock.mockResolvedValueOnce({ rows: [] })
    const response = await getLearningList(new Request('http://localhost/api/future-skills/learning-list?resumeId=11111111-1111-4111-8111-111111111111'))
    expect(response.status).toBe(404)
    expect(queryMock.mock.calls[0][0]).toMatchObject({ values: ['11111111-1111-4111-8111-111111111111', 'user-a'] })
    expect(queryMock).toHaveBeenCalledTimes(1)
  })

  it('saves only canonical skills for a resume owned by the authenticated user', async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ id: 'resume-a' }] })
      .mockResolvedValueOnce({ rows: [{ skill_id: 'testing', skill_name: 'Testing', status: 'learning' }] })
    const response = await saveLearningSkill(new Request('http://localhost/api/future-skills/learning-list', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resumeId: '11111111-1111-4111-8111-111111111111', skillId: 'testing', status: 'learning' }),
    }))
    expect(response.status).toBe(200)
    expect(queryMock.mock.calls[0][0].text).toContain('owner_id = $2')
    expect(queryMock.mock.calls[0][0].values).toEqual(['11111111-1111-4111-8111-111111111111', 'user-a'])
    expect(queryMock.mock.calls[1][0].values).toEqual(['user-a', '11111111-1111-4111-8111-111111111111', 'testing', 'Testing', 'learning'])
  })

  it('removes a learning item using both owner and resume identifiers', async () => {
    queryMock.mockResolvedValueOnce({ rowCount: 1, rows: [{ skill_id: 'testing' }] })
    const response = await removeLearningSkill(new Request('http://localhost/api/future-skills/learning-list', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resumeId: '11111111-1111-4111-8111-111111111111', skillId: 'testing' }),
    }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ removed: true })
    expect(queryMock.mock.calls[0][0].values).toEqual(['user-a', '11111111-1111-4111-8111-111111111111', 'testing'])
  })
})
