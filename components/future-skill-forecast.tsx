'use client'

import { useMemo, useState } from 'react'
import useSWR from 'swr'
import Link from 'next/link'
import { AlertCircle, ArrowLeft, BarChart3, BookOpen, ChevronDown, Database, RefreshCw, ShieldCheck, TrendingUp } from 'lucide-react'
import type { FutureSkillsArtifacts, MonthlyDemandObservation, SkillSignal } from '@/lib/future-skills/data'
import { summarizeMonthlyPostingVolume, type MonthlyPostingVolume } from '@/lib/future-skills/monthly'
import { getDisplayClassification } from '@/lib/future-skills/classification'
import type { PersonalizationSkill } from '@/lib/future-skills/personalization'
import type { ForecastGenerationResult } from '@/lib/forecast/provider'
import { getFutureSkillsPageState } from '@/lib/future-skills/view-state'
import type { RoadmapRecommendation } from '@/lib/future-skills/personalization'
import { SignOutButton } from '@/components/sign-out-button'
import { ThemeSwitcher } from '@/components/theme-switcher'

type FutureSkillsResponse = FutureSkillsArtifacts & {
  resumeProfile:
    | { status: 'ready'; filename: string; uploadedAt: string; latestAnalysisAt: string | null; skills: PersonalizationSkill[] }
    | { status: 'no_resume'; skills: PersonalizationSkill[] }
  methodology: { historical: string; classification: string; resumeMatching: string }
  recommendations: RoadmapRecommendation[]
}

const fetchFutureSkills = async (url: string): Promise<FutureSkillsResponse> => {
  const response = await fetch(url, { cache: 'no-store' })
  const body = await response.json() as FutureSkillsResponse | { error?: string }
  if (!response.ok) throw new Error('error' in body && body.error ? body.error : 'Future Skills data could not be loaded.')
  return body as FutureSkillsResponse
}

function formatPercent(value: number) {
  return `${(value * 100).toLocaleString(undefined, { maximumFractionDigits: 1 })}%`
}

function classificationLabel(value: SkillSignal['classification']) {
  return value.replaceAll('-', ' ')
}

function CoverageBar({ label, value, total }: { label: string; value: number; total: number }) {
  const percent = total > 0 ? Math.round((value / total) * 100) : 0
  return <div className="future-coverage-row">
    <div><span>{label}</span><strong>{value.toLocaleString()} / {total.toLocaleString()} ({percent}%)</strong></div>
    <div className="future-coverage-track" role="img" aria-label={`${label}: ${value} of ${total}, ${percent} percent`}><span style={{ width: `${percent}%` }} /></div>
  </div>
}

function DemandChart({ observations }: { observations: MonthlyDemandObservation[] }) {
  if (observations.length === 0) {
    return <div className="future-empty">No dated monthly observations are available for this skill.</div>
  }
  const width = 720
  const height = 250
  const left = 54
  const right = 18
  const top = 20
  const bottom = 42
  const dates = observations.map((row) => Date.parse(row.period))
  const minDate = Math.min(...dates)
  const maxDate = Math.max(...dates)
  const span = Math.max(1, maxDate - minDate)
  const xFor = (date: number) => left + ((date - minDate) / span) * (width - left - right)
  const maxShare = Math.max(...observations.map((row) => row.demandShare), 0.05)
  const scaleMaximum = Math.min(1, Math.max(0.05, Math.ceil(maxShare * 20) / 20))
  const yFor = (share: number) => height - bottom - (share / scaleMaximum) * (height - top - bottom)
  const segments: string[] = []
  let currentSegment: string[] = []
  observations.forEach((row, index) => {
    const x = xFor(dates[index])
    const y = yFor(row.demandShare)
    if (index > 0) {
      const previous = new Date(dates[index - 1])
      const current = new Date(dates[index])
      const adjacentMonth = current.getUTCFullYear() * 12 + current.getUTCMonth() - previous.getUTCFullYear() * 12 - previous.getUTCMonth() === 1
      if (!adjacentMonth) {
        if (currentSegment.length > 1) segments.push(currentSegment.join(' '))
        currentSegment = []
      }
    }
    currentSegment.push(`${index === 0 || currentSegment.length === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`)
  })
  if (currentSegment.length > 1) segments.push(currentSegment.join(' '))
  const ticks = [0, scaleMaximum / 2, scaleMaximum]
  const firstPeriod = observations[0].period.slice(0, 7)
  const lastPeriod = observations.at(-1)?.period.slice(0, 7) ?? firstPeriod

  const supportedSample = observations.reduce((total, row) => total + row.eligiblePostings, 0)
  return <div className="future-chart-wrap">
    <svg className="future-demand-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Historical monthly demand share from observed posting data; missing periods are not interpolated">
      {ticks.map((value) => <g key={value}><line x1={left} x2={width - right} y1={yFor(value)} y2={yFor(value)} className="future-chart-grid" /><text x={left - 8} y={yFor(value) + 4} textAnchor="end" className="future-chart-label">{formatPercent(value)}</text></g>)}
      {segments.map((segment, index) => <path key={index} d={segment} className="future-chart-line" />)}
      {observations.map((row, index) => <circle key={`${row.period}-${index}`} cx={xFor(dates[index])} cy={yFor(row.demandShare)} r="4" className="future-chart-point"><title>{row.period.slice(0, 7)}: {formatPercent(row.demandShare)} ({row.postingsRequiringSkill}/{row.eligiblePostings} dated postings)</title></circle>)}
      <text x={left} y={height - 12} className="future-chart-label">{firstPeriod}</text>
      <text x={(left + width - right) / 2} y={height - 12} textAnchor="middle" className="future-chart-label">{observations[Math.floor((observations.length - 1) / 2)]?.period.slice(0, 7)}</text>
      <text x={width - right} y={height - 12} textAnchor="end" className="future-chart-label">{lastPeriod}</text>
    </svg>
    <p className="future-chart-caption">Each point is one observed month; point labels show skill mentions / eligible dated postings. Lines stop across missing months. Vertical scale tops at {formatPercent(scaleMaximum)} to make small shares easier to read. {supportedSample.toLocaleString()} posting-month observations are shown; repeated postings may occur across months.</p>
  </div>
}

function MonthlyPostingVolumeChart({ observations }: { observations: MonthlyPostingVolume[] }) {
  const validObservations = observations.filter((row): row is MonthlyPostingVolume & { eligiblePostings: number } => row.eligiblePostings !== null)
  if (validObservations.length === 0) {
    return <div className="future-empty">No consistent monthly posting denominators are available for this period.</div>
  }
  const width = 720
  const height = 250
  const left = 54
  const right = 18
  const top = 20
  const bottom = 42
  const dates = validObservations.map((row) => Date.parse(row.period))
  const minDate = Math.min(...dates)
  const maxDate = Math.max(...dates)
  const span = Math.max(1, maxDate - minDate)
  const xFor = (date: number) => left + ((date - minDate) / span) * (width - left - right)
  const scaleMaximum = Math.max(1, ...validObservations.map((row) => row.eligiblePostings))
  const yFor = (value: number) => height - bottom - (value / scaleMaximum) * (height - top - bottom)
  const segments: string[] = []
  let currentSegment: string[] = []
  validObservations.forEach((row, index) => {
    const x = xFor(dates[index])
    const y = yFor(row.eligiblePostings)
    if (index > 0) {
      const previous = new Date(dates[index - 1])
      const current = new Date(dates[index])
      const adjacentMonth = current.getUTCFullYear() * 12 + current.getUTCMonth() - previous.getUTCFullYear() * 12 - previous.getUTCMonth() === 1
      if (!adjacentMonth) {
        if (currentSegment.length > 1) segments.push(currentSegment.join(' '))
        currentSegment = []
      }
    }
    currentSegment.push(`${index === 0 || currentSegment.length === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`)
  })
  if (currentSegment.length > 1) segments.push(currentSegment.join(' '))
  const ticks = [...new Set([0, Math.round(scaleMaximum / 2), scaleMaximum])]
  const firstPeriod = validObservations[0].period.slice(0, 7)
  const lastPeriod = validObservations.at(-1)?.period.slice(0, 7) ?? firstPeriod

  return <div className="future-chart-wrap">
    <svg className="future-demand-chart future-volume-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Monthly eligible dated job postings in reported periods; missing months are not interpolated">
      <title>Monthly dated posting volume in the collected dataset</title>
      {ticks.map((value) => <g key={value}><line x1={left} x2={width - right} y1={yFor(value)} y2={yFor(value)} className="future-chart-grid" /><text x={left - 8} y={yFor(value) + 4} textAnchor="end" className="future-chart-label">{value.toLocaleString()}</text></g>)}
      {segments.map((segment, index) => <path key={index} d={segment} className="future-chart-line" />)}
      {validObservations.map((row, index) => <circle key={row.period} cx={xFor(dates[index])} cy={yFor(row.eligiblePostings)} r="4" className="future-chart-point"><title>{row.period.slice(0, 7)}: {row.eligiblePostings.toLocaleString()} eligible dated postings</title></circle>)}
      <text x={left} y={height - 12} className="future-chart-label">{firstPeriod}</text>
      <text x={(left + width - right) / 2} y={height - 12} textAnchor="middle" className="future-chart-label">{validObservations[Math.floor((validObservations.length - 1) / 2)]?.period.slice(0, 7)}</text>
      <text x={width - right} y={height - 12} textAnchor="end" className="future-chart-label">{lastPeriod}</text>
    </svg>
    <p className="future-chart-caption">Exact eligible-posting denominators from the monthly skill report. Months absent from the report are omitted, not treated as zero; the plotted periods are a collected sample, not the whole job market.</p>
  </div>
}

export function FutureSkillForecast({ view = 'forecast' }: { view?: 'history' | 'forecast' }) {
  const { data, error, isLoading, mutate } = useSWR<FutureSkillsResponse>('/api/future-skills', fetchFutureSkills, { revalidateOnFocus: false })
  const pageState = getFutureSkillsPageState({ loading: isLoading, error, data })
  const [selectedSkillId, setSelectedSkillId] = useState('')
  const [skillSearch, setSkillSearch] = useState('')
  const [search, setSearch] = useState('')
  const [historyPeriodCount, setHistoryPeriodCount] = useState('all')
  const [selectedHorizonMonths, setSelectedHorizonMonths] = useState(12)
  const [generatedForecast, setGeneratedForecast] = useState<ForecastGenerationResult | null>(null)
  const [forecastError, setForecastError] = useState('')
  const [generating, setGenerating] = useState(false)
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [highlightedOption, setHighlightedOption] = useState(0)
  const activeSkillId = data?.skills.some((skill) => skill.skillId === selectedSkillId) ? selectedSkillId : data?.skills[0]?.skillId ?? ''
  const supportedHorizons = data?.forecast.supportedHorizonsMonths ?? []
  const activeHorizonMonths = supportedHorizons.includes(selectedHorizonMonths) ? selectedHorizonMonths : supportedHorizons[0] ?? 12
  const selectedSkill = data?.skills.find((skill) => skill.skillId === activeSkillId) ?? null
  const selectedClassification = selectedSkill ? getDisplayClassification(selectedSkill) : null
  const monthlyPostingVolume = useMemo(() => summarizeMonthlyPostingVolume(data?.monthlyDemand ?? []), [data?.monthlyDemand])
  const visibleHistoryPeriods = useMemo(
    () => historyPeriodCount === 'all' ? monthlyPostingVolume : monthlyPostingVolume.slice(-Number(historyPeriodCount)),
    [historyPeriodCount, monthlyPostingVolume],
  )
  const visibleHistoryPeriodSet = useMemo(() => new Set(visibleHistoryPeriods.map((row) => row.period)), [visibleHistoryPeriods])
  const chartData = useMemo(
    () => data?.monthlyDemand.filter((row) => row.skillId === activeSkillId && visibleHistoryPeriodSet.has(row.period)).sort((a, b) => a.period.localeCompare(b.period)) ?? [],
    [data, activeSkillId, visibleHistoryPeriodSet],
  )
  const visibleSkills = useMemo(() => data?.skills.filter((skill) => skill.skillName.toLowerCase().includes(search.trim().toLowerCase())) ?? [], [data, search])
  const dropdownSkills = useMemo(() => data?.skills.filter((skill) => skill.skillName.toLowerCase().includes(skillSearch.trim().toLowerCase())).slice(0, 12) ?? [], [data, skillSearch])
  const emerging = data?.skills.filter((skill) => ['emerging', 'rapidly-growing'].includes(getDisplayClassification(skill))) ?? []
  const declining = data?.skills.filter((skill) => getDisplayClassification(skill) === 'declining') ?? []
  const explicitGaps = data?.resumeProfile.skills.filter((skill) => skill.developmentPriority !== null) ?? []
  const mentionedSkills = data?.resumeProfile.skills.filter((skill) => skill.resumeSignal === 'mentioned') ?? []

  async function requestForecast() {
    if (!data || data.forecast.status !== 'available' || !activeSkillId || !supportedHorizons.includes(activeHorizonMonths)) return
    setGenerating(true)
    setForecastError('')
    setGeneratedForecast(null)
    try {
      const response = await fetch('/api/forecast/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ skillId: activeSkillId, horizonYears: activeHorizonMonths / 12 }),
      })
      const result = await response.json() as { forecast?: ForecastGenerationResult; error?: string }
      if (!response.ok || !result.forecast) throw new Error(result.error ?? 'Forecast generation is unavailable.')
      setGeneratedForecast(result.forecast)
    } catch (requestError) {
      setForecastError(requestError instanceof Error ? requestError.message : 'Forecast generation is unavailable.')
    } finally {
      setGenerating(false)
    }
  }

  return <main className="future-page">
    <header className="future-topbar"><Link className="future-back-link" href="/"><ArrowLeft size={16} /> Workspace</Link><nav className="future-nav" aria-label="Future Skills pages"><Link href="/dashboard/future-skills/recommendations">Recommendations</Link><Link aria-current={view === 'history' ? 'page' : undefined} href="/dashboard/future-skills/history">History</Link><Link aria-current={view === 'forecast' ? 'page' : undefined} href="/dashboard/future-skills/forecast">Forecasting</Link></nav><span>ResumeIntel</span><ThemeSwitcher /><SignOutButton compact /></header>
    <section className="future-hero">
      <div><p className="eyebrow">{view === 'history' ? 'HISTORICAL SKILLS INTELLIGENCE' : 'VALIDATED FUTURE DEMAND'}</p><h1>{view === 'history' ? 'Historical market evidence' : 'Future demand forecasts'}</h1><p>{view === 'history' ? 'Explore observed job-posting demand from the collected dataset. These records describe the sample, not the entire market.' : 'Forecasts are shown only when the data, model, and evaluation gates pass. Personalized AI skill recommendations are separate from statistical forecasts.'}</p></div>
      <span className="future-updated"><RefreshCw size={14} /> Report snapshot · {data?.coverage.endDate ?? 'date unavailable'}</span>
    </section>

    {pageState === 'loading' && <section className="future-state" role="status"><div className="future-spinner" />Loading verified historical skill data…</section>}
    {pageState === 'error' && <section className="future-state future-error" role="alert"><AlertCircle size={20} /><div><strong>Future Skills data is unavailable</strong><p>{error instanceof Error ? error.message : 'Future Skills data could not be loaded.'}</p><button className="text-button" onClick={() => void mutate()}>Try again</button></div></section>}
    {pageState === 'empty' && <section className="future-state" role="status"><Database size={20} /><div><strong>No historical skills data is available yet.</strong><p>{data?.forecast.reason ?? 'No verified observation rows were found.'}</p></div></section>}

    {pageState === 'ready' && data && <>
      {view === 'history' && <div className="future-notice"><ShieldCheck size={17} /><div><strong>Observed history only</strong><p>Counts come from the dated posting report. Source update dates are excluded. Missing months are not interpolated.</p></div></div>}

      {view === 'history' && <><section className="future-section-heading"><div><h2>Data coverage</h2><p>Coverage is shown so you can judge how much the historical signal can support.</p></div></section>
      <section className="future-stat-grid" aria-label="Dataset coverage">
        <div><Database size={17} /><span>Full job descriptions</span><strong>{data.coverage.usableDescriptions.toLocaleString()}</strong></div>
        <div><ShieldCheck size={17} /><span>Reliable publication dates</span><strong>{data.coverage.datedPostings.toLocaleString()} / {data.coverage.totalPostings.toLocaleString()}</strong></div>
        <div><BarChart3 size={17} /><span>Observed skill-month rows</span><strong>{data.monthlyDemand.length.toLocaleString()}</strong></div>
        <div><TrendingUp size={17} /><span>Months with observations</span><strong>{data.coverage.distinctMonths} <small>· {data.coverage.missingMonths} missing</small></strong></div>
      </section>
      <section className="future-coverage-panel" aria-label="Coverage proportions">
        <CoverageBar label="Descriptions with reliable publication dates" value={data.coverage.datedPostings} total={data.coverage.totalPostings} />
        <CoverageBar label="Months with observations in the reported date span" value={data.coverage.distinctMonths} total={data.coverage.distinctMonths + data.coverage.missingMonths} />
        <p>Bars show coverage only. Missing publication dates are excluded from temporal comparisons; the report has {data.coverage.missingMonths} missing calendar months, and gaps are left visible in the chart.</p>
      </section>
      <p className="future-source-note">Date range: {data.coverage.startDate ?? 'unknown'} to {data.coverage.endDate ?? 'unknown'} · {data.coverage.companyCount} companies · {data.coverage.sourceCount} ATS source families · {data.coverage.skillCount} skills. Source-updated timestamps are excluded from time-based demand.</p>
      {view === 'history' && <section className="future-history-controls" aria-label="Historical chart filters">
        <label htmlFor="history-period-count">Time period
          <select id="history-period-count" value={historyPeriodCount} onChange={(event) => setHistoryPeriodCount(event.target.value)}>
            <option value="all">All {monthlyPostingVolume.length} reported months</option>
            {monthlyPostingVolume.length >= 24 && <option value="24">Latest 24 reported months</option>}
            {monthlyPostingVolume.length >= 12 && <option value="12">Latest 12 reported months</option>}
          </select>
        </label>
        <p>Applies to both time-series charts. Role and skill-category filters are unavailable: the checked-in historical aggregate contains skill-by-month observations, not role or category dimensions.</p>
      </section>}

      <div className="future-history-overview">
        <section className="future-panel future-distribution-panel">
          <div className="future-panel-heading"><div><h2>Skill mention distribution</h2><p>Denominator: all tracked-skill mentions across dated posting rows. A posting can contribute more than one skill mention.</p></div></div>
          <div className="future-distribution-list">{[...data.skills].sort((a,b)=>b.totalPostings-a.totalPostings).slice(0,8).map((skill)=>{const mentions=data.skills.reduce((sum,item)=>sum+item.totalPostings,0);const share=mentions?skill.totalPostings/mentions:0;return <div key={skill.skillId}><span>{skill.skillName}</span><i><b style={{width:`${Math.max(1,share*100)}%`}}/></i><strong>{(share*100).toFixed(1)}%</strong><small>{skill.totalPostings}</small></div>})}</div>
        </section>
        <section className="future-panel future-category-empty">
          <div className="future-panel-heading"><div><h2>Category distribution</h2><p>Role and category segmentation</p></div></div>
          <div className="future-empty"><strong>Not available in this dataset</strong><span>Historical observations contain skill-by-month totals without role or category fields. No category shares or role filters are inferred.</span></div>
        </section>
      </div>

      <section className="future-panel future-explorer">
        <div className="future-panel-heading"><div><h2>Top skills by dated posting count</h2><p>Actual report counts; one posting may mention multiple skills.</p></div></div>
        <div className="future-ranking-list">{[...data.skills].sort((a,b)=>b.totalPostings-a.totalPostings).slice(0,10).map((skill,index)=><button type="button" key={skill.skillId} onClick={()=>{setSelectedSkillId(skill.skillId);setSkillSearch(skill.skillName)}}><span>{String(index+1).padStart(2,'0')}</span><strong>{skill.skillName}</strong><i style={{width:`${Math.max(3, skill.totalPostings / Math.max(1,...data.skills.map((item)=>item.totalPostings))*100)}%`}}/><b>{skill.totalPostings}</b></button>)}</div>
      </section>
      </>}

      {view === 'forecast' && <>
      <section className="future-panel future-forecast-status">
        <div><span className={`future-status-pill ${data.forecast.status}`}>{data.forecast.status === 'available' ? 'VALIDATED FORECAST AVAILABLE' : 'FORECAST UNAVAILABLE'}</span><h2>Forecast provider status</h2><p>{data.forecast.reason}</p><p className="future-muted">Evaluation: {data.forecast.evaluation} · Horizons: {supportedHorizons.length ? supportedHorizons.join(', ') + ' months' : 'none'}</p><p className="future-muted">Qwen-generated learning recommendations are available on the separate Recommendations page; they are not forecast inputs or demand predictions.</p><Link className="text-button" href="/dashboard/future-skills/recommendations">Explore personalized recommendations</Link></div>
        <div className="future-callout"><BookOpen size={18} /><span>Recommendations do not imply predicted demand or guaranteed career outcomes.</span></div>
      </section>
      {data.forecast.status === 'available' && <section className="future-panel future-forecast-controls">
        <div className="future-panel-heading"><div><h2>Generate a validated forecast</h2><p>Select an observed skill and a supported horizon. Forecast values remain separate from historical observations.</p></div></div>
        <div className="future-generation-controls">
          <label>Skill<select value={activeSkillId} onChange={(event) => { setSelectedSkillId(event.target.value); setGeneratedForecast(null) }}>{data.skills.map((skill) => <option key={skill.skillId} value={skill.skillId}>{skill.skillName}</option>)}</select></label>
          <label>Prediction horizon<select value={activeHorizonMonths} onChange={(event) => { setSelectedHorizonMonths(Number(event.target.value)); setGeneratedForecast(null) }}>{supportedHorizons.map((months) => <option key={months} value={months}>{months / 12} year{months === 12 ? '' : 's'}</option>)}</select></label>
          <button className="primary-button" onClick={() => void requestForecast()} disabled={generating || !activeSkillId}>{generating ? 'Generating…' : 'Generate validated forecast'}</button>
        </div>
        {forecastError && <p className="future-api-error" role="alert">{forecastError}</p>}
        {generatedForecast && <div className="future-generated-output"><h3>{generatedForecast.modelId} · {generatedForecast.horizonMonths / 12}-year forecast</h3><p>Uncertainty method: {generatedForecast.uncertaintyMethod}</p><ul>{generatedForecast.values.map((point) => <li key={point.period}><span>{point.period}</span><strong>{formatPercent(point.demandShare)}</strong></li>)}</ul><small>These are provider forecast values, separate from observed historical demand.</small></div>}
      </section>}
      </>}

      {view === 'history' && <section className="future-panel future-emerging-panel">
          <div className="future-panel-heading"><div><h2>Emerging and declining signals</h2><p>Audit classifications are exploratory heuristics, not validated market trends. Small or concentrated samples are displayed as insufficient support.</p></div></div>
        <div className="future-signal-groups">
          <div className="future-signal-group"><h3>Emerging signals <span className="future-count">{emerging.length}</span></h3>{emerging.length ? <div className="future-signal-list">{emerging.map((skill) => <div className="future-signal-row" key={skill.skillId}><strong>{skill.skillName}</strong><span>{classificationLabel(getDisplayClassification(skill))}</span><small>{skill.companyCount} companies · {skill.totalPostings} dated postings</small></div>)}</div> : <div className="future-empty"><strong>No supported emerging labels</strong><span>No skill currently meets the report’s emerging-growth criteria.</span></div>}</div>
          <div className="future-signal-group"><h3>Declining signals <span className="future-count">{declining.length}</span></h3>{declining.length ? <div className="future-signal-list">{declining.map((skill) => <div className="future-signal-row" key={skill.skillId}><strong>{skill.skillName}</strong><span>{classificationLabel(getDisplayClassification(skill))}</span><small>{skill.companyCount} companies · {skill.totalPostings} dated postings</small></div>)}</div> : <div className="future-empty"><strong>No supported declining labels</strong><span>No skill currently meets the report’s declining-signal criteria.</span></div>}</div>
        </div>
        <p className="future-muted">Classification is a screening label, not a validated market trend. The current collection is small and company/source biased.</p>
      </section>}

      {view === 'history' && <div className="future-two-column future-history-charts">
        <section className="future-panel">
          <div className="future-panel-heading"><div><h2>Dated posting volume</h2><p>Eligible postings in each month represented in the collected report.</p></div></div>
          <MonthlyPostingVolumeChart observations={visibleHistoryPeriods} />
        </section>
        <section className="future-panel">
          <div className="future-panel-heading"><div><h2>Historical demand</h2><p>Observed monthly share of eligible dated postings mentioning the selected skill.</p></div></div>
          <div className="future-select-label future-skill-combobox"><label htmlFor="future-skill-search">Find a skill</label><div className="future-combobox-input"><input id="future-skill-search" role="combobox" aria-autocomplete="list" aria-expanded={dropdownOpen} aria-controls="future-skill-options" aria-activedescendant={dropdownOpen&&dropdownSkills[highlightedOption]?`future-skill-option-${dropdownSkills[highlightedOption].skillId}`:undefined} value={skillSearch || data.skills.find((skill) => skill.skillId === activeSkillId)?.skillName || ''} onFocus={()=>{setDropdownOpen(true);setHighlightedOption(0)}} onClick={()=>{setDropdownOpen(true);setSkillSearch('')}} onBlur={()=>window.setTimeout(()=>setDropdownOpen(false),120)} onChange={(event) => { setSkillSearch(event.target.value); setDropdownOpen(true); setHighlightedOption(0); const match = data.skills.find((skill) => skill.skillName.toLowerCase() === event.target.value.toLowerCase()); if (match) setSelectedSkillId(match.skillId) }} onKeyDown={(event)=>{if(event.key==='ArrowDown'){event.preventDefault();setDropdownOpen(true);setHighlightedOption((value)=>Math.min(value+1,Math.max(0,dropdownSkills.length-1)))}else if(event.key==='ArrowUp'){event.preventDefault();setHighlightedOption((value)=>Math.max(0,value-1))}else if(event.key==='Enter'&&dropdownSkills[highlightedOption]){event.preventDefault();const skill=dropdownSkills[highlightedOption];setSelectedSkillId(skill.skillId);setSkillSearch(skill.skillName);setDropdownOpen(false)}else if(event.key==='Escape'){setDropdownOpen(false)}}} placeholder="Type a skill name"/><button type="button" aria-label="Show skills" onMouseDown={(event)=>event.preventDefault()} onClick={()=>{setSkillSearch('');setDropdownOpen((value)=>!value)}}><ChevronDown size={15}/></button>{dropdownOpen&&<ul id="future-skill-options" role="listbox">{dropdownSkills.length?dropdownSkills.map((skill,index)=><li id={`future-skill-option-${skill.skillId}`} role="option" aria-selected={skill.skillId===activeSkillId} className={index===highlightedOption?'active':''} key={skill.skillId} onMouseDown={(event)=>event.preventDefault()} onClick={()=>{setSelectedSkillId(skill.skillId);setSkillSearch(skill.skillName);setDropdownOpen(false)}}>{skill.skillName}</li>):<li className="future-no-options">No matching skills</li>}</ul>}</div></div>
          {selectedSkill && <div className="future-selected-skill"><strong>{selectedSkill.skillName}</strong><span>{selectedClassification === 'insufficient-data' ? 'insufficient support' : classificationLabel(selectedClassification!)} · {selectedSkill.totalPostings} dated postings · {selectedSkill.companyCount} companies · {selectedSkill.sourceCount} source families</span></div>}
          {selectedSkill && <p className="future-detail-context">{data.resumeProfile.skills.find((item)=>item.skillId===selectedSkill.skillId)?.resumeSignal==='mentioned'?'This skill has a supported mention in your latest saved resume. A mention does not establish proficiency.':data.recommendations.some((item)=>item.skillId===selectedSkill.skillId)?'The deterministic evidence screen links this skill to the profile; that screen is separate from Qwen-generated recommendations.':'No direct resume match or profile relationship is available for this skill.'}</p>}
          {selectedSkill && <p className="future-market-context">Historical evidence: {selectedSkill.totalPostings} dated postings, {selectedSkill.companyCount} companies and {selectedSkill.sourceCount} source families in the collected sample. Rule-based profile relationship: {data.recommendations.some((item)=>item.skillId===selectedSkill.skillId)?'available':'not identified'}.</p>}
          {selectedSkill && selectedClassification === 'insufficient-data' && <div className="future-support-note">This skill does not meet the display floor of 30 dated postings across 3 companies and 2 source families persisting across 6 periods. The floor is only a guard against over-reading very small samples; it does not validate a trend.</div>}
          <DemandChart observations={chartData} />
        </section>

      </div>}

      {view === 'forecast' && <section className="future-panel future-personal-panel">
          <div className="future-panel-heading"><div><h2>Your resume comparison</h2><p>Only the latest saved resume and its latest saved analysis are used.</p></div></div>
          {data.resumeProfile.status === 'no_resume' ? <div className="future-empty"><strong>No saved resume found.</strong><span>Upload a resume first; no personal skill profile has been inferred.</span><Link className="text-button" href="/">Go to your workspace</Link></div> : <>
            <p className="future-resume-label">Resume: <strong>{data.resumeProfile.filename}</strong></p>
            <p className="future-profile-source">Using the latest resume saved by your signed-in account{data.resumeProfile.latestAnalysisAt ? ' and the latest analysis linked to that same resume.' : '. No analysis is linked to this resume yet.'}</p>
            <p className="future-muted">A detected mention is not verified proficiency. Skills outside the existing ResumeIntel taxonomy remain unassessed.</p>
            <div className="future-comparison-summary" aria-label="Resume comparison summary"><div><strong>{mentionedSkills.length}</strong><span>supported taxonomy mentions</span></div><div><strong>{explicitGaps.length}</strong><span>explicit role-specific gaps</span></div><div><strong>{data.resumeProfile.skills.length - mentionedSkills.length}</strong><span>not detected or not assessed</span></div></div>
            {explicitGaps.length ? <div className="future-recommendations"><h3>Job-specific skill gaps</h3>{explicitGaps.map((skill) => <div className="future-recommendation" key={skill.skillId}><div><strong>{skill.skillName}</strong><p>{skill.rationale}</p></div><span className={`future-priority ${skill.developmentPriority}`}>{skill.developmentPriority} priority</span></div>)}</div> : <div className="future-empty"><strong>No learning priority inferred.</strong><span>{data.resumeProfile.latestAnalysisAt ? 'The latest saved analysis contains no exact matching missing or partial skill requirements.' : 'Run a job-description analysis to connect your resume to role-specific requirements.'}</span><Link className="text-button" href="/">Open workspace</Link></div>}
            {mentionedSkills.length > 0 && <div className="future-mentioned-skills"><h3>Supported taxonomy mentions</h3><p>{mentionedSkills.map((skill) => skill.skillName).join(', ')}</p></div>}
          </>}
        </section>}

      {view === 'history' && <section className="future-panel future-explorer">
        <div className="future-panel-heading"><div><h2>Historical skill signals</h2><p>Observed counts and heuristic audit labels. Every label here is exploratory and none is a validated market trend.</p></div><span className="future-count">{data.skills.length} skills</span></div>
        <label className="future-search">Search skills<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Filter by skill name" /></label>
        {visibleSkills.length ? <div className="future-table-wrap"><table className="future-table"><thead><tr><th>Skill</th><th>Exploratory screen</th><th>Dated postings</th><th>Companies / sources</th><th>Recent observed difference*</th></tr></thead><tbody>{visibleSkills.map((skill) => { const displayClass = getDisplayClassification(skill); const hasSupport = displayClass !== 'insufficient-data'; return <tr key={skill.skillId}><td>{skill.skillName}</td><td><span className="future-classification">{hasSupport ? classificationLabel(displayClass) : 'insufficient support'}</span></td><td>{skill.totalPostings}</td><td>{skill.companyCount} / {skill.sourceCount}</td><td>{hasSupport ? `${skill.recentObservedDelta > 0 ? '+' : ''}${(skill.recentObservedDelta * 100).toFixed(1)} pp` : '— (small/concentrated sample)'}</td></tr> })}</tbody></table></div> : <div className="future-empty">No matching skill rows.</div>}
        <p className="future-chart-caption">* Difference in share between the recent observed points, in percentage points—not an annual growth rate. It is suppressed where the display floor is not met. The comparison can span non-adjacent periods; missing months are not treated as zero.</p>
      </section>
      }

      <details className="future-methodology"><summary>Methodology and limitations</summary><p>{data.methodology.historical}</p><p>{data.methodology.classification}</p><p>{data.methodology.resumeMatching}</p></details>
    </>}
  </main>
}
