import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_QWEN_MODEL_ID,
  generateQwenRecommendations,
  getQwenProviderStatus,
  QwenProviderError,
  type QwenRecommendationInput,
} from '@/lib/future-skills/qwen-provider'

const originalEndpoint = process.env.QWEN_INFERENCE_ENDPOINT_URL
const originalApiKey = process.env.QWEN_INFERENCE_API_KEY
const originalModelId = process.env.RESUMEINTEL_QWEN_MODEL_ID

const input: QwenRecommendationInput = {
  targetRole: 'Frontend Engineer',
  profileSkills: [{
    skillId: 'react',
    skillName: 'React',
    requirementStatus: 'matched',
    importance: 'required',
    proficiencyEstimate: {
      level: 'INTERMEDIATE',
      confidence: 'MEDIUM',
      explanation: 'A contextual resume example supports this estimate.',
      evidence: [{ excerpt: 'Built React interfaces for internal tools.', section: 'experience', signal: 'professional-responsibility' }],
    },
  }],
  identifiedGaps: [{
    skillId: 'testing',
    skillName: 'Testing',
    status: 'partial',
    importance: 'preferred',
    evidence: 'Testing is listed but no contextual evidence was found.',
  }],
  learningList: [],
  candidates: [{
    skillId: 'testing',
    skillName: 'Testing',
    category: 'complementary',
    buildsOn: ['react'],
    prerequisites: [],
    historicalPostings: 28,
    companies: 4,
    sources: 2,
    historicalClassification: 'insufficient support for trend',
    historicalEvidence: '28 dated postings across 4 companies.',
    targetRoleRequirementIds: ['react'],
  }],
}

function providerResponse(recommendations: unknown) {
  return new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({ recommendations }) } }],
  }), { status: 200 })
}

function validRecommendation(overrides: Record<string, unknown> = {}) {
  return {
    skillId: 'testing',
    priority: 'medium',
    explanation: 'Testing complements the supplied React projects by adding repeatable quality checks.',
    relatedSkillIds: ['react', 'untrusted-skill'],
    difficulty: 'foundational',
    learningRoadmap: ['Learn unit-test fundamentals and assertions.', 'Write tests for a small React component.'],
    practicalProject: 'Add a focused test suite to a React feature and document what each test protects.',
    ...overrides,
  }
}

beforeEach(() => {
  process.env.QWEN_INFERENCE_ENDPOINT_URL = 'https://inference.example/v1/chat/completions'
  process.env.QWEN_INFERENCE_API_KEY = 'test-secret'
  delete process.env.RESUMEINTEL_QWEN_MODEL_ID
})

afterEach(() => {
  if (originalEndpoint === undefined) delete process.env.QWEN_INFERENCE_ENDPOINT_URL
  else process.env.QWEN_INFERENCE_ENDPOINT_URL = originalEndpoint
  if (originalApiKey === undefined) delete process.env.QWEN_INFERENCE_API_KEY
  else process.env.QWEN_INFERENCE_API_KEY = originalApiKey
  if (originalModelId === undefined) delete process.env.RESUMEINTEL_QWEN_MODEL_ID
  else process.env.RESUMEINTEL_QWEN_MODEL_ID = originalModelId
  vi.restoreAllMocks()
})

describe('Qwen managed inference endpoint', () => {
  it('uses the configured checkpoint and filters output to supplied candidate and profile IDs', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(providerResponse([validRecommendation()]))
    const result = await generateQwenRecommendations(input, fetcher)
    const [, request] = fetcher.mock.calls[0]
    const body = JSON.parse(String(request?.body)) as {
      model: string
      messages: Array<{ role: string; content: string }>
      response_format: { type: string }
    }

    expect(result.modelId).toBe(DEFAULT_QWEN_MODEL_ID)
    expect(result.recommendations).toHaveLength(1)
    expect(result.recommendations[0].skillId).toBe('testing')
    expect(result.recommendations[0].relatedSkillIds).toEqual(['react'])
    expect(body.model).toBe(DEFAULT_QWEN_MODEL_ID)
    expect(body.response_format.type).toBe('json_object')
    expect(body.messages[1].content).toContain('"skillName":"React"')
    expect(body.messages[0].content).toContain('Exact allowed skillId values')
    expect(body.messages[0].content).toContain('["testing"]')
    expect(fetcher.mock.calls[0][1]?.headers).toMatchObject({ Authorization: 'Bearer test-secret' })
    expect(getQwenProviderStatus().connection).toBe('verified')
    expect(body.messages[1].content).toContain('"targetRole":"Frontend Engineer"')
    expect(body.messages[1].content).toContain('"proficiencyEstimate"')
    expect(body.messages[1].content).toContain('"identifiedGaps"')
  })

  it('does not carry a successful connection status across a model change', async () => {
    await generateQwenRecommendations(input, async () => providerResponse([validRecommendation()]))
    process.env.RESUMEINTEL_QWEN_MODEL_ID = 'resumeintel/qwen-finetuned'
    expect(getQwenProviderStatus()).toMatchObject({
      modelId: 'resumeintel/qwen-finetuned',
      connection: 'not_verified',
    })
  })

  it('does not call an endpoint when credentials are missing or unsafe', async () => {
    delete process.env.QWEN_INFERENCE_API_KEY
    const fetcher = vi.fn<typeof fetch>()
    await expect(generateQwenRecommendations(input, fetcher)).rejects.toMatchObject({ code: 'not_configured' })
    expect(fetcher).not.toHaveBeenCalled()

    process.env.QWEN_INFERENCE_API_KEY = 'test-secret'
    process.env.QWEN_INFERENCE_ENDPOINT_URL = 'http://inference.example/v1/chat/completions'
    expect(getQwenProviderStatus().configured).toBe(false)
  })

  it('rejects malformed or schema-invalid model responses', async () => {
    await expect(generateQwenRecommendations(input, async () => new Response('not json', { status: 200 })))
      .rejects.toMatchObject({ code: 'invalid_response' })
    await expect(generateQwenRecommendations(input, async () => providerResponse([validRecommendation({ priority: 'certain' })])))
      .rejects.toMatchObject({ code: 'invalid_response' })
    await expect(generateQwenRecommendations(input, async () => providerResponse([validRecommendation({ skillId: 'jest' })])))
      .rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('distinguishes Kaggle GPU contention and memory exhaustion from an unavailable endpoint', async () => {
    await expect(generateQwenRecommendations(input, async () => new Response(
      JSON.stringify({ detail: 'gpu_generation_busy' }),
      { status: 429, headers: { 'Content-Type': 'application/json' } },
    ))).rejects.toMatchObject({ code: 'provider_busy' })
    await expect(generateQwenRecommendations(input, async () => new Response(
      JSON.stringify({ detail: 'gpu_memory_exhausted' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } },
    ))).rejects.toMatchObject({ code: 'provider_resource_exhausted' })
  })

  it('excludes skills already on the learning list and drops duplicate or near-identical candidates', async () => {
    const learningInput = {
      ...input,
      learningList: [{ skillId: 'testing', skillName: 'Testing', status: 'learning' as const }],
    }
    await expect(generateQwenRecommendations(learningInput, async () => providerResponse([validRecommendation()])))
      .rejects.toMatchObject({ code: 'invalid_response' })

    const diverseInput: QwenRecommendationInput = {
      ...input,
      candidates: [
        input.candidates[0],
        { ...input.candidates[0], skillId: 'testing-tools' },
      ],
    }
    const result = await generateQwenRecommendations(diverseInput, async () => providerResponse([
      validRecommendation(),
      validRecommendation({ skillId: 'testing-tools' }),
    ]))
    expect(result.recommendations).toHaveLength(1)
  })

  it('retries one transient provider response and does not exceed the retry limit', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('temporarily unavailable', { status: 503 }))
      .mockResolvedValueOnce(providerResponse([validRecommendation()]))
    const result = await generateQwenRecommendations(input, fetcher)
    expect(result.recommendations).toHaveLength(1)
    expect(fetcher).toHaveBeenCalledTimes(2)

    const unavailable = vi.fn<typeof fetch>()
      .mockResolvedValue(new Response('temporarily unavailable', { status: 503 }))
    await expect(generateQwenRecommendations(input, unavailable))
      .rejects.toMatchObject({ code: 'provider_unavailable' } satisfies Partial<QwenProviderError>)
    expect(unavailable).toHaveBeenCalledTimes(2)
  })

  it('reports provider timeouts without producing a fallback recommendation', async () => {
    const timeout = Object.assign(new Error('deadline exceeded'), { name: 'TimeoutError' })
    await expect(generateQwenRecommendations(input, async () => { throw timeout }))
      .rejects.toMatchObject({ code: 'timeout' })

    const response = new Response('', { status: 200 })
    vi.spyOn(response, 'text').mockRejectedValue(timeout)
    await expect(generateQwenRecommendations(input, async () => response))
      .rejects.toMatchObject({ code: 'timeout' })
  })
})
