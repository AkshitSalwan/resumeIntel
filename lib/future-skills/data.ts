import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { getForecastAvailability, type ForecastAvailability } from '@/lib/forecast/provider'
import { getDisplayClassification } from '@/lib/future-skills/classification'
export { getDisplayClassification } from '@/lib/future-skills/classification'
export { summarizeMonthlyPostingVolume } from '@/lib/future-skills/monthly'
export type { MonthlyPostingVolume } from '@/lib/future-skills/monthly'

export type SkillSignal = {
  skillId: string
  skillName: string
  classification: 'rapidly-growing' | 'emerging' | 'established' | 'declining' | 'insufficient-data'
  recentObservedDelta: number
  totalPostings: number
  companyCount: number
  sourceCount: number
  persistentPeriods: number
}

export type MonthlyDemandObservation = {
  period: string
  skillId: string
  skillName: string
  postingsRequiringSkill: number
  companyCount: number
  sourceCount: number
  eligiblePostings: number
  demandShare: number
}

export type FutureSkillsArtifacts = {
  skills: SkillSignal[]
  monthlyDemand: MonthlyDemandObservation[]
  coverage: {
    status: string
    totalPostings: number
    usableDescriptions: number
    datedPostings: number
    sourceUpdatedOnly: number
    distinctMonths: number
    missingMonths: number
    companyCount: number
    sourceCount: number
    skillCount: number
    startDate: string | null
    endDate: string | null
  }
  forecast: {
    status: ForecastAvailability['status']
    supportedHorizonsMonths: number[]
    evaluation: string
    reason: string
    modelFeatureEnabled: boolean
    modelProviderAvailable: boolean
  }
}

const REPORT_DIR = path.join('ml', 'skill-intelligence', 'data', 'job-postings', 'reports', 'forecasting')
const CLASSIFICATIONS = new Set<SkillSignal['classification']>([
  'rapidly-growing', 'emerging', 'established', 'declining', 'insufficient-data',
])
const MAX_REPORT_BYTES = 2 * 1024 * 1024

function parseCsv(source: string, requiredHeaders: string[]): Record<string, string>[] {
  const records: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  let closedQuote = false
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') {
        field += '"'
        index += 1
      } else if (character === '"') {
        quoted = false
        closedQuote = true
      } else {
        field += character
      }
      continue
    }
    if (closedQuote && character !== ',' && character !== '\n' && character !== '\r') throw new Error('CSV artifact has invalid characters after a quoted field.')
    if (character === '"' && field.length === 0 && !closedQuote) quoted = true
    else if (character === ',') {
      row.push(field)
      field = ''
      closedQuote = false
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && source[index + 1] === '\n') index += 1
      row.push(field)
      if (row.some((cell) => cell.length > 0)) records.push(row)
      row = []
      field = ''
      closedQuote = false
    } else field += character
  }
  if (quoted) throw new Error('CSV artifact has an unterminated quoted field.')
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    if (row.some((cell) => cell.length > 0)) records.push(row)
  }
  if (records.length === 0) throw new Error('CSV artifact is empty or missing headers.')
  const headers = records[0].map((header) => header.trim())
  if (headers.some((header) => !header) || new Set(headers).size !== headers.length) {
    throw new Error('CSV artifact has invalid headers.')
  }
  if (requiredHeaders.some((header) => !headers.includes(header))) throw new Error('CSV artifact is missing required columns.')
  return records.slice(1).map((cells) => {
    if (cells.length !== headers.length) throw new Error('CSV artifact has an invalid row width.')
    return Object.fromEntries(headers.map((header, index) => [header, cells[index]]))
  })
}

function finiteNumber(value: string | undefined, field: string): number {
  const number = Number(value)
  if (!value || !Number.isFinite(number)) throw new Error(`CSV artifact has invalid ${field}.`)
  return number
}

function nonNegativeInteger(value: string | undefined, field: string): number {
  const number = finiteNumber(value, field)
  if (!Number.isInteger(number) || number < 0) throw new Error(`CSV artifact has invalid ${field}.`)
  return number
}

function safeReadFile(filePath: string): Promise<string> {
  return readFile(filePath).then((buffer) => {
    if (buffer.byteLength > MAX_REPORT_BYTES) throw new Error('Report artifact exceeds the allowed size.')
    return buffer.toString('utf8')
  }).catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      throw new FutureSkillsArtifactError(filePath)
    }
    throw error
  })
}

export class FutureSkillsArtifactError extends Error {
  readonly code = 'FUTURE_SKILLS_ARTIFACT_MISSING'
  readonly missingPath: string

  constructor(filePath: string) {
    super(`Required Future Skills dataset is missing: ${path.relative(process.cwd(), filePath)}`)
    this.name = 'FutureSkillsArtifactError'
    this.missingPath = path.relative(process.cwd(), filePath)
  }
}

function parseSignals(source: string): SkillSignal[] {
  return parseCsv(source, ['skill_id', 'skill_name', 'classification', 'recent_growth', 'total_postings', 'company_count', 'source_count', 'persistent_periods']).map((row) => {
    const classification = row.classification as SkillSignal['classification']
    if (!CLASSIFICATIONS.has(classification)) throw new Error('CSV artifact has an unknown signal classification.')
    if (!/^[a-z0-9][a-z0-9-]{0,119}$/.test(row.skill_id) || !row.skill_name || row.skill_name.length > 160) {
      throw new Error('CSV artifact has an invalid skill identifier.')
    }
    return {
      skillId: row.skill_id,
      skillName: row.skill_name,
      classification,
      recentObservedDelta: finiteNumber(row.recent_growth, 'recent_growth'),
      totalPostings: nonNegativeInteger(row.total_postings, 'total_postings'),
      companyCount: nonNegativeInteger(row.company_count, 'company_count'),
      sourceCount: nonNegativeInteger(row.source_count, 'source_count'),
      persistentPeriods: nonNegativeInteger(row.persistent_periods, 'persistent_periods'),
    }
  })
}

function parseMonthlyDemand(source: string): MonthlyDemandObservation[] {
  return parseCsv(source, ['period', 'skill_id', 'skill_name', 'postings_requiring_skill', 'company_count', 'source_count', 'eligible_postings', 'demand_share']).map((row) => {
    if (!/^\d{4}-\d{2}-01$/.test(row.period)) {
      throw new Error('CSV artifact has an invalid period.')
    }
    const demandShare = finiteNumber(row.demand_share, 'demand_share')
    const postingsRequiringSkill = nonNegativeInteger(row.postings_requiring_skill, 'postings_requiring_skill')
    const eligiblePostings = nonNegativeInteger(row.eligible_postings, 'eligible_postings')
    const expectedShare = eligiblePostings > 0 ? postingsRequiringSkill / eligiblePostings : 0
    if (demandShare < 0 || demandShare > 1 || postingsRequiringSkill > eligiblePostings || Math.abs(demandShare - expectedShare) > 1e-9) {
      throw new Error('CSV artifact has an out-of-range demand observation.')
    }
    if (!/^[a-z0-9][a-z0-9-]{0,119}$/.test(row.skill_id) || !row.skill_name || row.skill_name.length > 160) throw new Error('CSV artifact has an invalid skill identifier.')
    return {
      period: row.period,
      skillId: row.skill_id,
      skillName: row.skill_name,
      postingsRequiringSkill,
      companyCount: nonNegativeInteger(row.company_count, 'company_count'),
      sourceCount: nonNegativeInteger(row.source_count, 'source_count'),
      eligiblePostings,
      demandShare,
    }
  })
}

function asObject(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Readiness artifact is invalid.')
  return value as Record<string, unknown>
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0
}

function readCoverage(reportValue: unknown) {
  const report = asObject(reportValue)
  const readiness = asObject(report.readiness)
  const forecastSupport = asObject(report.forecast_support)
  const dateRange = typeof readiness.date_range === 'object' && readiness.date_range !== null
    ? readiness.date_range as Record<string, unknown> : {}
  const status = typeof readiness.status === 'string' ? readiness.status : 'unavailable'
  const supportedHorizons = Array.isArray(forecastSupport.supported_horizons_months)
    ? forecastSupport.supported_horizons_months.filter((item): item is number => typeof item === 'number' && Number.isInteger(item) && item > 0)
    : []
  const evaluation = typeof forecastSupport.evaluation === 'string' ? forecastSupport.evaluation : 'not_run'
  const reason = typeof forecastSupport.reason === 'string'
    ? forecastSupport.reason.slice(0, 500)
    : 'No validated forecast is available.'
  const timeseries = typeof report.timeseries === 'object' && report.timeseries !== null
    ? report.timeseries as Record<string, unknown> : {}
  const supportStatus = typeof forecastSupport.status === 'string' ? forecastSupport.status : 'blocked'
  const availability = getForecastAvailability(status, undefined, undefined, supportStatus, supportedHorizons)
  return {
    coverage: {
      status,
      totalPostings: count(readiness.total_records),
      usableDescriptions: count(readiness.usable_descriptions),
      datedPostings: count(readiness.records_with_reliable_publication_dates),
      sourceUpdatedOnly: count(readiness.records_with_only_source_update_dates),
      distinctMonths: count(readiness.distinct_months),
      missingMonths: Array.isArray(readiness.missing_months) ? readiness.missing_months.length : 0,
      companyCount: count(readiness.distinct_companies),
      sourceCount: count(readiness.distinct_sources),
      skillCount: count(timeseries.skills),
      startDate: typeof dateRange.start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateRange.start) ? dateRange.start : null,
      endDate: typeof dateRange.end === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateRange.end) ? dateRange.end : null,
    },
    forecast: {
      status: availability.status,
      supportedHorizonsMonths: supportedHorizons,
      evaluation,
      reason,
      modelFeatureEnabled: availability.featureEnabled,
      modelProviderAvailable: availability.providerAvailable,
    },
  }
}

export async function readFutureSkillsArtifacts(root = process.cwd()): Promise<FutureSkillsArtifacts> {
  const directory = path.join(root, REPORT_DIR)
  const [signalsCsv, monthlyCsv, readinessJson] = await Promise.all([
    safeReadFile(path.join(directory, 'emerging_skills.csv')),
    safeReadFile(path.join(directory, 'monthly_skill_demand.csv')),
    safeReadFile(path.join(directory, 'forecast_readiness.json')),
  ])
  const readiness: unknown = JSON.parse(readinessJson)
  const summary = readCoverage(readiness)
  return {
    skills: parseSignals(signalsCsv),
    monthlyDemand: parseMonthlyDemand(monthlyCsv),
    ...summary,
  }
}
