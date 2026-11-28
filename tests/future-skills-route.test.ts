import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth', () => ({ getAuthenticatedUser: vi.fn() }))
vi.mock('@/lib/db', () => ({ pool: { query: vi.fn() } }))

import { getAuthenticatedUser } from '@/lib/auth'
import { pool } from '@/lib/db'
import { GET } from '@/app/api/future-skills/route'
import { POST as generateForecast } from '@/app/api/forecast/generate/route'
import {
  GET as getRecommendations,
  POST as generateRecommendations,
} from '@/app/api/future-skills/recommendations/route'

const authMock = vi.mocked(getAuthenticatedUser)
const queryMock = (pool as unknown as { query: ReturnType<typeof vi.fn> }).query
const oldModelFlag = process.env.FUTURE_SKILLS_MODEL_ENABLED
const oldQwenEndpoint = process.env.QWEN_INFERENCE_ENDPOINT_URL
const oldQwenApiKey = process.env.QWEN_INFERENCE_API_KEY
const generationRequest = () => new Request('http://localhost/api/forecast/generate', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ skillId: 'python', horizonYears: 1 }),
})

beforeEach(() => {
  vi.clearAllMocks()
  authMock.mockResolvedValue({ user: { id: 'user-a' } } as Awaited<ReturnType<typeof getAuthenticatedUser>>)
})

afterEach(() => {
  if (oldModelFlag === undefined) delete process.env.FUTURE_SKILLS_MODEL_ENABLED
  else process.env.FUTURE_SKILLS_MODEL_ENABLED = oldModelFlag
  if (oldQwenEndpoint === undefined) delete process.env.QWEN_INFERENCE_ENDPOINT_URL
  else process.env.QWEN_INFERENCE_ENDPOINT_URL = oldQwenEndpoint
  if (oldQwenApiKey === undefined) delete process.env.QWEN_INFERENCE_API_KEY
  else process.env.QWEN_INFERENCE_API_KEY = oldQwenApiKey
})

describe('GET /api/future-skills', () => {
  it('requires a verified session before reading resumes or dataset data', async () => {
    authMock.mockResolvedValue({ user: null, error: 'unauthenticated' })
    const response = await GET(new Request('http://localhost/api/future-skills'))
    expect(response.status).toBe(401)
    expect(queryMock).not.toHaveBeenCalled()
  })

  it('validates an optional resume id before database access', async () => {
    const response = await GET(new Request('http://localhost/api/future-skills?resumeId=../../other'))
    expect(response.status).toBe(400)
    expect(queryMock).not.toHaveBeenCalled()
  })

  it('uses only the authenticated owner id and returns no raw resume or job text', async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ id: 'resume-1', filename: 'cv.pdf', extracted_text: 'Python engineer and TypeScript developer.', created_at: '2026-11-01T00:00:00.000Z' }] })
      .mockResolvedValueOnce({ rows: [{ result: { requirements: [{ label: 'Python', status: 'missing', importance: 'required' }] }, created_at: '2026-11-02T00:00:00.000Z' }] })
    const response = await GET(new Request('http://localhost/api/future-skills'))
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toContain('private')
    expect(queryMock.mock.calls[0][0]).toMatchObject({ values: ['user-a'] })
    expect(queryMock.mock.calls[1][0]).toMatchObject({ values: ['resume-1', 'user-a'] })
    expect(queryMock.mock.calls[0][0].text).toContain('owner_id = $1')
    expect(queryMock.mock.calls[1][0].text).toContain('a.resume_id = $1 AND a.owner_id = $2')
    expect(queryMock.mock.calls[1][0].text).toContain('r.owner_id = a.owner_id')
    expect(body.resumeProfile.status).toBe('ready')
    expect(body.resumeProfile.skills.find((skill: { skillName: string }) => skill.skillName === 'Python')).toMatchObject({
      resumeSignal: 'mentioned', jobRequirementStatus: 'missing', developmentPriority: 'high',
    })
    expect(JSON.stringify(body)).not.toContain('Python engineer and TypeScript developer.')
    expect(JSON.stringify(body)).not.toContain('job_description')
  })

  it('does not allow a resume identifier owned by someone else', async () => {
    queryMock.mockResolvedValueOnce({ rows: [] })
    const response = await GET(new Request('http://localhost/api/future-skills?resumeId=11111111-1111-4111-8111-111111111111'))
    expect(response.status).toBe(404)
    expect(queryMock.mock.calls[0][0]).toMatchObject({ values: ['11111111-1111-4111-8111-111111111111', 'user-a'] })
  })

  it('returns the historical dataset without inventing a personal profile when no resume exists', async () => {
    queryMock.mockResolvedValueOnce({ rows: [] })
    const response = await GET(new Request('http://localhost/api/future-skills'))
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(body.resumeProfile.status).toBe('no_resume')
    expect(body.resumeProfile.skills.every((skill: { developmentPriority: string | null }) => skill.developmentPriority === null)).toBe(true)
    expect(queryMock).toHaveBeenCalledTimes(1)
  })

  it('returns a safe service error when owned resume data cannot be read', async () => {
    queryMock.mockRejectedValueOnce(new Error('/private/database/path'))
    const response = await GET(new Request('http://localhost/api/future-skills'))
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'Future Skills data is temporarily unavailable.' })
  })
})

describe('POST /api/forecast/generate', () => {
  it('requires a verified session before parsing model-generation input', async () => {
    authMock.mockResolvedValue({ user: null, error: 'unauthenticated' })
    const response = await generateForecast(generationRequest())
    expect(response.status).toBe(401)
  })

  describe('/api/future-skills/recommendations', () => {
    it('requires authentication before reading recommendation persistence', async () => {
      authMock.mockResolvedValue({ user: null, error: 'unauthenticated' })
      const response = await getRecommendations(new Request('http://localhost/api/future-skills/recommendations'))
      expect(response.status).toBe(401)
      expect(queryMock).not.toHaveBeenCalled()
    })

    it('requires configured real inference and never substitutes a deterministic result', async () => {
      delete process.env.QWEN_INFERENCE_ENDPOINT_URL
      delete process.env.QWEN_INFERENCE_API_KEY
      const response = await generateRecommendations(new Request('http://localhost/api/future-skills/recommendations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }))
      expect(response.status).toBe(503)
      expect(await response.json()).toMatchObject({ code: 'not_configured' })
      expect(queryMock).not.toHaveBeenCalled()
    })

    it('validates resume identifiers and scopes reads to the authenticated owner', async () => {
      const invalid = await getRecommendations(new Request('http://localhost/api/future-skills/recommendations?resumeId=../../other'))
      expect(invalid.status).toBe(400)
      expect(queryMock).not.toHaveBeenCalled()

      queryMock.mockResolvedValueOnce({ rows: [] })
      const response = await getRecommendations(new Request('http://localhost/api/future-skills/recommendations?resumeId=11111111-1111-4111-8111-111111111111'))
      expect(response.status).toBe(404)
      expect(queryMock.mock.calls[0][0]).toMatchObject({ values: ['11111111-1111-4111-8111-111111111111', 'user-a'] })
    })

    it('rejects malformed or oversized generation requests before database access', async () => {
      process.env.QWEN_INFERENCE_ENDPOINT_URL = 'https://inference.example/v1/chat/completions'
      process.env.QWEN_INFERENCE_API_KEY = 'test-secret'
      const malformed = await generateRecommendations(new Request('http://localhost/api/future-skills/recommendations', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{',
      }))
      const oversized = await generateRecommendations(new Request('http://localhost/api/future-skills/recommendations', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ' '.repeat(1025),
      }))
      expect(malformed.status).toBe(400)
      expect(oversized.status).toBe(413)
      expect(queryMock).not.toHaveBeenCalled()
    })
  })

  it('rejects malformed and oversized JSON bodies', async () => {
    const malformed = await generateForecast(new Request('http://localhost/api/forecast/generate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{',
    }))
    expect(malformed.status).toBe(400)
    const oversized = await generateForecast(new Request('http://localhost/api/forecast/generate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ' '.repeat(1025),
    }))
    expect(oversized.status).toBe(413)
  })

  it('rejects invalid generation parameters', async () => {
    const response = await generateForecast(new Request('http://localhost/api/forecast/generate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ skillId: '../private', horizonYears: 9 }),
    }))
    expect(response.status).toBe(400)
  })

  it('keeps generation disabled by default and emits no estimate', async () => {
    delete process.env.FUTURE_SKILLS_MODEL_ENABLED
    const response = await generateForecast(generationRequest())
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ code: 'FORECAST_MODEL_DISABLED' })
  })

  it('preserves the readiness block when the model flag is enabled', async () => {
    process.env.FUTURE_SKILLS_MODEL_ENABLED = 'true'
    const response = await generateForecast(generationRequest())
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ code: 'FORECAST_INSUFFICIENT_DATA' })
  })
})
