import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { FutureSkillsArtifactError, getDisplayClassification, readFutureSkillsArtifacts, summarizeMonthlyPostingVolume } from '@/lib/future-skills/data'
import { buildPersonalizedSkills, buildRoadmapRecommendations } from '@/lib/future-skills/personalization'
import { getForecastAvailability, getForecastInferenceProvider, runForecastProvider, validateForecastResult } from '@/lib/forecast/provider'
import { getFutureSkillsPageState } from '@/lib/future-skills/view-state'

const temporaryRoots: string[] = []

async function makeArtifacts({ empty = false, invalid = false } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'resumeintel-future-skills-'))
  temporaryRoots.push(root)
  const directory = path.join(root, 'ml', 'skill-intelligence', 'data', 'job-postings', 'reports', 'forecasting')
  await mkdir(directory, { recursive: true })
  await writeFile(path.join(directory, 'emerging_skills.csv'), empty
    ? 'skill_id,skill_name,classification,recent_growth,total_postings,company_count,source_count,persistent_periods\n'
    : `skill_id,skill_name,classification,recent_growth,total_postings,company_count,source_count,persistent_periods\npython,"Python, scripting",insufficient-data,0.1,4,1,1,2\n`)
  await writeFile(path.join(directory, 'monthly_skill_demand.csv'), empty
    ? 'period,skill_id,skill_name,postings_requiring_skill,company_count,source_count,eligible_postings,demand_share\n'
    : `period,skill_id,skill_name,postings_requiring_skill,company_count,source_count,eligible_postings,demand_share\n2025-01-01,python,"Python, scripting",1,1,1,2,0.5\n2025-03-01,python,"Python, scripting",1,1,1,4,0.25\n`)
  await writeFile(path.join(directory, 'forecast_readiness.json'), JSON.stringify({
    readiness: {
      status: 'insufficient_data_for_validated_forecasting', total_records: 4, usable_descriptions: 4,
      records_with_reliable_publication_dates: 2, records_with_only_source_update_dates: 2,
      distinct_months: 2, missing_months: ['2025-02'], distinct_companies: 1, distinct_sources: 1,
      date_range: { start: '2025-01-01', end: '2025-03-01' },
    },
    forecast_support: { supported_horizons_months: [], evaluation: 'not_run_on_production_data', reason: 'Coverage is insufficient.' },
    timeseries: { skills: empty ? 0 : 1 },
  }))
  if (invalid) await writeFile(path.join(directory, 'monthly_skill_demand.csv'), 'period,skill_id,skill_name,postings_requiring_skill,company_count,source_count,eligible_postings,demand_share\n2025-01-01,python,Python,4,1,1,2,2\n')
  return root
}

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe('Future Skills precomputed historical data', () => {
  it('suppresses directional labels when the sample is small or concentrated', () => {
    const candidate = { skillId: 'python', skillName: 'Python', classification: 'declining' as const, recentObservedDelta: -0.2, totalPostings: 29, companyCount: 5, sourceCount: 2, persistentPeriods: 8 }
    expect(getDisplayClassification(candidate)).toBe('insufficient-data')
    expect(getDisplayClassification({ ...candidate, totalPostings: 30, companyCount: 3 })).toBe('declining')
    expect(getDisplayClassification({ ...candidate, totalPostings: 100, companyCount: 2 })).toBe('insufficient-data')
  })

  it('reads checked-in reports and retains their actual coverage boundary', async () => {
    const result = await readFutureSkillsArtifacts()
    expect(result.skills).toHaveLength(34)
    expect(result.monthlyDemand).toHaveLength(272)
    expect(result.coverage).toMatchObject({ totalPostings: 500, datedPostings: 125, distinctMonths: 34, missingMonths: 34, companyCount: 5, sourceCount: 2 })
    expect(result.forecast.supportedHorizonsMonths).toEqual([])
    expect(result.forecast.modelProviderAvailable).toBe(false)
    expect(['disabled', 'insufficient_data']).toContain(result.forecast.status)
    expect(result.monthlyDemand.some((row) => row.period === '2025-01-01')).toBe(true)
    const postingVolume = summarizeMonthlyPostingVolume(result.monthlyDemand)
    expect(postingVolume).toHaveLength(34)
    expect(postingVolume.every((row) => row.eligiblePostings !== null)).toBe(true)
  })

  it('supports quoted CSV names without fabricating missing periods', async () => {
    const root = await makeArtifacts()
    const result = await readFutureSkillsArtifacts(root)
    expect(result.skills[0].skillName).toBe('Python, scripting')
    expect(result.monthlyDemand.map((point) => point.period)).toEqual(['2025-01-01', '2025-03-01'])
  })

  it('summarizes only consistent monthly posting denominators and preserves gaps', () => {
    const result = summarizeMonthlyPostingVolume([
      { period: '2025-03-01', eligiblePostings: 4 },
      { period: '2025-01-01', eligiblePostings: 2 },
      { period: '2025-01-01', eligiblePostings: 2 },
      { period: '2025-03-01', eligiblePostings: 5 },
    ])
    expect(result).toEqual([
      { period: '2025-01-01', eligiblePostings: 2 },
      { period: '2025-03-01', eligiblePostings: null },
    ])
  })

  it('returns empty arrays for a valid empty report', async () => {
    const root = await makeArtifacts({ empty: true })
    const result = await readFutureSkillsArtifacts(root)
    expect(result.skills).toEqual([])
    expect(result.monthlyDemand).toEqual([])
  })

  it('fails closed for missing files and invalid numeric rows', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'resumeintel-future-skills-missing-'))
    temporaryRoots.push(root)
    await expect(readFutureSkillsArtifacts(root)).rejects.toMatchObject({
      name: 'FutureSkillsArtifactError',
      code: 'FUTURE_SKILLS_ARTIFACT_MISSING',
    })
    await expect(readFutureSkillsArtifacts(root)).rejects.toBeInstanceOf(FutureSkillsArtifactError)
    const invalidRoot = await makeArtifacts({ invalid: true })
    await expect(readFutureSkillsArtifacts(invalidRoot)).rejects.toThrow('out-of-range')
  })

  it('does not return user resume contents as part of the artifacts', async () => {
    const result = await readFutureSkillsArtifacts()
    expect(JSON.stringify(result)).not.toContain('extracted_text')
    expect(JSON.stringify(result)).not.toContain('job_description')
  })
})

describe('resume personalization', () => {
  it('recognizes canonical mentions across the current recommendation taxonomy', async () => {
    const { skills } = await readFutureSkillsArtifacts()
    const resumeText = skills.map((skill) => skill.skillName).join('\n')
    const personalizedSkills = buildPersonalizedSkills(resumeText, skills)

    expect(personalizedSkills.every((skill) => skill.resumeSignal === 'mentioned')).toBe(true)
  })

  it('only marks exact supported resume mentions and explicit saved-analysis gaps', () => {
    const result = buildPersonalizedSkills(
      'Built Python services. I have studied TypeScript.',
      [
        { skillId: 'python', skillName: 'Python' },
        { skillId: 'typescript', skillName: 'TypeScript' },
        { skillId: 'large-language-models', skillName: 'Large Language Models' },
      ],
      [
        { label: 'Python', status: 'missing', importance: 'required' },
        { label: 'TypeScript', status: 'partial', importance: 'preferred' },
        { label: 'Large Language Models', status: 'uncertain', importance: 'required' },
      ],
    )
    expect(result.map(({ resumeSignal, jobRequirementStatus, developmentPriority }) => ({ resumeSignal, jobRequirementStatus, developmentPriority }))).toEqual([
      { resumeSignal: 'mentioned', jobRequirementStatus: 'missing', developmentPriority: 'high' },
      { resumeSignal: 'mentioned', jobRequirementStatus: 'partial', developmentPriority: 'low' },
      { resumeSignal: 'not_detected_by_supported_taxonomy', jobRequirementStatus: 'uncertain', developmentPriority: null },
    ])
    expect(result[0].rationale).toContain('not proof')
  })

  it('does not treat a missing resume or unsupported skill as a confirmed skill gap', () => {
    const result = buildPersonalizedSkills(null, [{ skillId: 'ai-agents', skillName: 'AI Agents' }])
    expect(result[0].resumeSignal).toBe('not_detected_by_supported_taxonomy')
    expect(result[0].jobRequirementStatus).toBe('not_assessed')
    expect(result[0].developmentPriority).toBeNull()
  })

  it('ranks relationship-backed complementary skills with historical evidence and never labels mentions as proficiency', () => {
    const profile = buildPersonalizedSkills('JavaScript and React projects', [
      { skillId: 'react', skillName: 'React' }, { skillId: 'testing', skillName: 'Testing' },
      { skillId: 'aws', skillName: 'AWS' }, { skillId: 'big-data', skillName: 'Big Data' },
    ])
    const recommendations = buildRoadmapRecommendations({
      profile,
      signals: [
        { skillId: 'react', skillName: 'React', classification: 'established', totalPostings: 20, companyCount: 2, sourceCount: 1, persistentPeriods: 7, recentObservedDelta: 0 },
        { skillId: 'testing', skillName: 'Testing', classification: 'insufficient-data', totalPostings: 2, companyCount: 1, sourceCount: 1, persistentPeriods: 1, recentObservedDelta: 0 },
        { skillId: 'aws', skillName: 'AWS', classification: 'insufficient-data', totalPostings: 10, companyCount: 1, sourceCount: 1, persistentPeriods: 6, recentObservedDelta: 0 },
        { skillId: 'big-data', skillName: 'Big Data', classification: 'insufficient-data', totalPostings: 1, companyCount: 1, sourceCount: 1, persistentPeriods: 1, recentObservedDelta: 0 },
      ],
    })
    expect(recommendations.map((item) => item.skillId)).toEqual(['testing'])
    expect(recommendations[0].categories).toContain('complementary')
    expect(recommendations[0].buildsOn).toEqual(['react'])
    expect(recommendations[0].resumeEvidence).toContain('not proficiency')
    expect(recommendations[0].marketEvidence).toContain('2 dated postings')
  })

  it('does not create personalized recommendations without a resume profile', () => {
    const profile = buildPersonalizedSkills(null, [{ skillId: 'testing', skillName: 'Testing' }])
    expect(buildRoadmapRecommendations({
      profile,
      signals: [{ skillId: 'testing', skillName: 'Testing', classification: 'emerging', totalPostings: 50, companyCount: 4, sourceCount: 2, persistentPeriods: 7, recentObservedDelta: 0.1 }],
    })).toEqual([])
  })
})

describe('forecast provider gate', () => {
  it('keeps forecast inference disabled or unavailable unless every gate passes', () => {
    const provider = {
      providerId: 'test-provider',
      generate: async () => ({ skillId: 'python', horizonMonths: 12, modelId: 'model-v1', uncertaintyMethod: 'test interval', values: Array.from({ length: 12 }, (_, index) => ({ period: `2027-${String(index + 1).padStart(2, '0')}`, demandShare: 0.1 })) }),
    }
    expect(getForecastInferenceProvider()).toBeNull()
    expect(getForecastAvailability('ready_for_backtesting', false, provider, 'validated', [12]).status).toBe('disabled')
    expect(getForecastAvailability('insufficient_data_for_validated_forecasting', true, provider, 'validated', [12]).status).toBe('insufficient_data')
    expect(getForecastAvailability('ready_for_backtesting', true, provider, 'requires_backtesting', [12]).status).toBe('insufficient_data')
    expect(getForecastAvailability('ready_for_backtesting', true, provider, 'validated', []).status).toBe('insufficient_data')
    expect(getForecastAvailability('ready_for_backtesting', true, null, 'validated', [12]).status).toBe('provider_unavailable')
    expect(getForecastAvailability('ready_for_backtesting', true, provider, 'validated', [12]).status).toBe('available')
  })

  it('validates and strips unrecognized provider result fields', () => {
    const request = { skillId: 'python', horizonMonths: 2 }
    const result = {
      skillId: 'python', horizonMonths: 2, modelId: 'model-v1', uncertaintyMethod: 'validated interval',
      values: [{ period: '2027-02', demandShare: 0.2 }, { period: '2027-03', demandShare: 0.3 }], internalPath: '/private/model',
    }
    expect(validateForecastResult(result, request)).toEqual({
      skillId: 'python', horizonMonths: 2, modelId: 'model-v1', uncertaintyMethod: 'validated interval',
      values: [{ period: '2027-02', demandShare: 0.2 }, { period: '2027-03', demandShare: 0.3 }],
    })
    expect(validateForecastResult({ ...result, values: [{ period: '2027-02', demandShare: 1.1 }, { period: '2027-03', demandShare: 0.3 }] }, request)).toBeNull()
    expect(validateForecastResult({ ...result, values: [{ period: '2027-02', demandShare: 0.2 }, { period: '2027-04', demandShare: 0.3 }] }, request)).toBeNull()
  })

  it('aborts a provider that exceeds the request timeout', async () => {
    const slowProvider = {
      providerId: 'slow-test-provider',
      generate: (_request: { skillId: string; horizonMonths: number }, signal: AbortSignal) => new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
      }),
    }
    const result = await runForecastProvider(slowProvider, { skillId: 'python', horizonMonths: 1 }, 5)
    expect(result).toEqual({ ok: false, reason: 'timeout' })
  })
})

describe('Future Skills page states', () => {
  it('covers loading, error, empty-data and ready states', () => {
    expect(getFutureSkillsPageState({ loading: true, error: null, data: null })).toBe('loading')
    expect(getFutureSkillsPageState({ loading: false, error: new Error('offline'), data: null })).toBe('error')
    expect(getFutureSkillsPageState({ loading: false, error: null, data: { skills: [], monthlyDemand: [] } })).toBe('empty')
    expect(getFutureSkillsPageState({ loading: false, error: null, data: { skills: [{ id: 1 }], monthlyDemand: [] } })).toBe('ready')
  })
})
