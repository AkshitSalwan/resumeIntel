'use client'

import { useMemo, useState } from 'react'
import useSWR from 'swr'
import Link from 'next/link'
import { AlertCircle, ArrowLeft, ArrowRight, BookmarkCheck, BookmarkPlus, BookOpen, CheckCircle2, Database, RefreshCw, Sparkles } from 'lucide-react'
import { SignOutButton } from '@/components/sign-out-button'
import { ThemeSwitcher } from '@/components/theme-switcher'

type Recommendation = {
  skillId: string
  skillName: string
  category: string
  skill: string
  reason: string
  priority: 'high' | 'medium' | 'low'
  prioritySource: string
  explanation: string
  explanationSource: string
  relatedExistingSkills: Array<{
    skillId: string
    skillName: string
    evidenceNote: string
    proficiencyEstimate: {
      level: string
      confidence: string
      explanation: string
      evidence: Array<{ excerpt: string; section: string; signal: string }>
    } | null
  }>
  existing_skill_connection: string[]
  prerequisitesAlreadyDemonstrated: Array<{ skillId: string; skillName: string; evidenceNote: string }>
  prerequisitesStillToLearn: Array<{ skillId: string; skillName: string; evidenceNote: string }>
  relevantRoles: string[]
  historicalEvidence: {
    available: boolean
    message: string
    datedPostings: number
    companies: number
    sourceFamilies: number
    classification: string
    dateRange: { start: string | null; end: string | null }
    limitation: string
  }
  forecast: null
  difficulty: { estimate: string; source: string }
  learning_path: string[]
  learningRoadmap: string[]
  project: string
  practicalProject: string
  evidence: Array<{
    kind: string
    skillId: string
    skillName: string
    source: string
    sourceRecord: string
    detail: string
  }>
  evidenceReferences: Array<{
    source: string
    sourceRecord: string
    startDate: string | null
    endDate: string | null
    postingMentions: number
    companies: number
    sourceFamilies: number
  }>
}

type RecommendationRecord = {
  model_id: string
  recommendations: Recommendation[]
  created_at: string
}

type ProviderStatus = {
  provider: 'openai-compatible-qwen-endpoint'
  configured: boolean
  connection: 'not_configured' | 'not_verified' | 'verified'
  modelId: string
  lastSuccessfulGenerationAt: string | null
}

type RecommendationResponse = {
  resume: { id: string; filename: string; hasAnalysis: boolean; targetRole: string | null } | null
  recommendation: RecommendationRecord | null
  provider: ProviderStatus
}

type LearningItem = {
  skill_id: string
  skill_name: string
  status: 'interested' | 'learning' | 'completed'
}

async function fetchRecommendationData(url: string): Promise<RecommendationResponse> {
  const response = await fetch(url, { cache: 'no-store' })
  const body = await response.json() as RecommendationResponse | { error?: string }
  if (!response.ok) throw new Error('error' in body && body.error ? body.error : 'Recommendation data could not be loaded.')
  return body as RecommendationResponse
}

async function fetchLearningList(url: string): Promise<{ skills: LearningItem[] }> {
  const response = await fetch(url, { cache: 'no-store' })
  const body = await response.json() as { skills?: LearningItem[]; error?: string }
  if (!response.ok) throw new Error(body.error ?? 'Learning list could not be loaded.')
  return { skills: body.skills ?? [] }
}

function priorityRank(priority: Recommendation['priority']) {
  return priority === 'high' ? 3 : priority === 'medium' ? 2 : 1
}

export function FutureSkillRecommendations() {
  const { data, error: loadError, isLoading, mutate } = useSWR<RecommendationResponse>(
    '/api/future-skills/recommendations',
    fetchRecommendationData,
    { revalidateOnFocus: false },
  )
  const {
    data: learningData,
    error: learningLoadError,
    isLoading: learningLoading,
    mutate: mutateLearning,
  } = useSWR<{ skills: LearningItem[] }>(
    data?.resume ? `/api/future-skills/learning-list?resumeId=${encodeURIComponent(data.resume.id)}` : null,
    fetchLearningList,
    { revalidateOnFocus: false },
  )
  const [generating, setGenerating] = useState(false)
  const [savingSkill, setSavingSkill] = useState('')
  const [generationError, setGenerationError] = useState('')
  const [learningError, setLearningError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [priorityFilter, setPriorityFilter] = useState('all')
  const [sort, setSort] = useState('relevance')

  const recommendations = useMemo(() => data?.recommendation?.recommendations ?? [], [data?.recommendation?.recommendations])
  const types = useMemo(() => [...new Set(recommendations.map((item) => item.category))].sort(), [recommendations])
  const visibleRecommendations = useMemo(() => {
    const filtered = recommendations.filter((item) => (
      item.skillName.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
      && (typeFilter === 'all' || item.category === typeFilter)
      && (priorityFilter === 'all' || item.priority === priorityFilter)
    ))
    return filtered.sort((a, b) => {
      if (sort === 'name') return a.skillName.localeCompare(b.skillName)
      if (sort === 'historical') return b.historicalEvidence.datedPostings - a.historicalEvidence.datedPostings
      return priorityRank(b.priority) - priorityRank(a.priority)
    })
  }, [recommendations, search, typeFilter, priorityFilter, sort])

  async function generate(regenerate: boolean) {
    setGenerating(true)
    setGenerationError('')
    setNotice('')
    try {
      const response = await fetch('/api/future-skills/recommendations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ resumeId: data?.resume?.id, regenerate }),
      })
      const result = await response.json() as { recommendation?: RecommendationRecord; cached?: boolean; provider?: ProviderStatus; error?: string }
      if (!response.ok || !result.recommendation) throw new Error(result.error ?? 'Qwen recommendation generation failed.')
      await mutate({
        resume: data?.resume ?? null,
        recommendation: result.recommendation,
        provider: result.provider ?? data?.provider ?? {
          provider: 'openai-compatible-qwen-endpoint',
          configured: false,
          connection: 'not_configured',
          modelId: result.recommendation.model_id,
          lastSuccessfulGenerationAt: null,
        },
      }, { revalidate: false })
      setNotice(result.cached ? 'Loaded the saved result for this analysis.' : 'Generated and saved recommendations with Qwen.')
    } catch (requestError) {
      setGenerationError(requestError instanceof Error ? requestError.message : 'Qwen recommendation generation failed.')
    } finally {
      setGenerating(false)
    }
  }

  const provider = data?.provider
  const savedAt = data?.recommendation?.created_at
  const learningBySkill = useMemo(() => new Map((learningData?.skills ?? []).map((item) => [item.skill_id, item])), [learningData?.skills])

  async function updateLearningItem(skill: Recommendation, status?: LearningItem['status']) {
    if (!data?.resume) return
    const saved = learningBySkill.get(skill.skillId)
    setSavingSkill(skill.skillId)
    setLearningError('')
    try {
      const response = await fetch('/api/future-skills/learning-list', {
        method: status ? 'PUT' : 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ resumeId: data.resume.id, skillId: skill.skillId, ...(status ? { status } : {}) }),
      })
      const result = await response.json() as { error?: string }
      if (!response.ok) throw new Error(result.error ?? 'Learning-list update failed.')
      await mutateLearning()
      setNotice(status
        ? saved ? 'Learning status saved.' : 'Skill added to your learning list.'
        : 'Skill removed from your learning list.')
    } catch (requestError) {
      setLearningError(requestError instanceof Error ? requestError.message : 'Learning-list update failed.')
    } finally {
      setSavingSkill('')
    }
  }

  return <main className="recommendations-page">
    <header className="recommendations-topbar">
      <Link href="/" className="future-back-link"><ArrowLeft size={15} /> Workspace</Link>
      <nav className="future-nav" aria-label="Future Skills pages">
        <Link href="/dashboard/future-skills/recommendations" aria-current="page">Recommendations</Link>
        <Link href="/dashboard/future-skills/history">Historical skills</Link>
        <Link href="/dashboard/future-skills/forecast">Forecasting</Link>
      </nav>
      <span>ResumeIntel</span>
      <ThemeSwitcher />
      <SignOutButton compact />
    </header>

    <section className="recommendations-hero">
      <div>
        <p className="eyebrow">PERSONALIZED AI RECOMMENDATIONS</p>
        <h1>Skills worth learning next</h1>
        <p>Qwen considers detected resume skill mentions, explicit skill relationships, saved analysis requirements, and the available historical posting sample. Recommendations are not predictions of future demand.</p>
      </div>
      <button className="primary-button" type="button" onClick={() => void generate(Boolean(data?.recommendation))} disabled={generating || isLoading || !provider?.configured || !data?.resume?.hasAnalysis || !data.resume.targetRole}>
        {generating ? <><RefreshCw size={16} className="recommendations-spin" /> Generating…</> : data?.recommendation ? <><RefreshCw size={16} /> Regenerate</> : <><Sparkles size={16} /> Generate recommendations</>}
      </button>
    </section>

    {isLoading && <section className="recommendation-state" role="status"><span className="recommendations-spinner" /> Loading your saved profile and provider status…</section>}
    {loadError && <section className="recommendation-state recommendation-error" role="alert"><AlertCircle size={20} /><div><strong>Recommendation data is unavailable.</strong><p>{loadError.message}</p><button className="text-button" type="button" onClick={() => void mutate()}>Try again</button></div></section>}

    {!isLoading && !loadError && data && provider && <>
      <section className="provider-status-card" aria-label="Qwen provider status">
        <div className="provider-status-icon"><Sparkles size={18} /></div>
        <div className="provider-status-copy">
          <strong>Pretrained Qwen · {provider.modelId}</strong>
          <span>{provider.connection === 'verified'
            ? `A successful inference was recorded${provider.lastSuccessfulGenerationAt ? ` at ${new Date(provider.lastSuccessfulGenerationAt).toLocaleString()}` : ''}.`
            : provider.configured
              ? 'Endpoint credentials are configured; live connectivity will be confirmed by an actual generation.'
              : 'The managed inference endpoint is not configured.'}</span>
        </div>
        <span className={`provider-status-indicator ${provider.configured ? 'ready' : 'missing'}`}>
          {provider.configured ? provider.connection === 'verified' ? 'Verified' : 'Configured · unverified' : 'Not configured'}
        </span>
      </section>

      {!provider.configured && <section className="recommendation-callout"><AlertCircle size={17} /><div><strong>Real inference is not available yet</strong><p>Configure an HTTPS OpenAI-compatible endpoint for your loaded Kaggle model. Set <code>QWEN_INFERENCE_ENDPOINT_URL</code> and the server-only <code>QWEN_INFERENCE_API_KEY</code>; the model defaults to <code>Qwen/Qwen3-4B-Instruct-2507</code>. No mock or deterministic fallback is shown here.</p><p>See <code>docs/qwen-inference-setup.md</code> for Kaggle session and tunnel limitations.</p></div></section>}

      {data.resume && <p className="recommendation-resume">Profile source: <strong>{data.resume.filename}</strong> · {data.resume.hasAnalysis ? `Selected role: ${data.resume.targetRole ?? 'not recorded'}. Skill-specific evidence excerpts and estimated proficiency from the deterministic analysis are sent; the complete resume is not.` : 'Run a saved resume-to-role analysis before requesting recommendations.'}</p>}

      {generationError && <div className="recommendation-inline-error" role="alert"><AlertCircle size={16} /><span>{generationError}</span></div>}
      {learningError && <div className="recommendation-inline-error" role="alert"><AlertCircle size={16} /><span>{learningError}</span></div>}
      {learningLoadError && <div className="recommendation-inline-error" role="alert"><AlertCircle size={16} /><span>{learningLoadError.message}</span></div>}
      {notice && <div className="recommendation-inline-success" role="status"><CheckCircle2 size={16} /><span>{notice}</span></div>}

      {!data.resume && <section className="recommendation-empty"><BookOpen size={22} /><div><strong>Upload and analyze a resume to personalize recommendations.</strong><p>ResumeIntel will use detected skill mentions and an existing analysis; it will not infer that a skill is absent simply because it is not mentioned.</p><Link className="outline-button" href="/">Go to resume workspace <ArrowRight size={14} /></Link></div></section>}

      {data.resume && !data.resume.hasAnalysis && <section className="recommendation-empty"><BookOpen size={22} /><div><strong>Complete a resume-to-role analysis first.</strong><p>Qwen recommendations use the deterministic analyzer&apos;s saved requirement statuses alongside supported resume skill mentions.</p><Link className="outline-button" href="/">Analyze a resume <ArrowRight size={14} /></Link></div></section>}

      {data.resume?.hasAnalysis && !data.resume.targetRole && <section className="recommendation-empty"><BookOpen size={22} /><div><strong>Add a selected target career role.</strong><p>This saved analysis predates explicit role selection. Rerun it with a target role so recommendations can be checked against its actual requirements.</p><Link className="outline-button" href="/">Run an analysis with target role <ArrowRight size={14} /></Link></div></section>}

      {data.resume && recommendations.length === 0 && <section className="recommendation-empty"><Database size={22} /><div><strong>{savedAt ? 'No saved recommendations match the current profile.' : 'No Qwen recommendations have been generated for this resume.'}</strong><p>{savedAt ? 'The saved analysis changed or the configured model changed. Generate a new result to refresh the profile-bound recommendations.' : 'Generate a recommendation only when the endpoint is configured and the profile has evidence-supported complementary candidates.'}</p></div></section>}

      {recommendations.length > 0 && <>
        <section className="recommendations-summary" aria-label="Generation details">
          <div><span>Recommendations</span><strong>{recommendations.length}</strong></div>
          <div><span>Model</span><strong>{data.recommendation?.model_id}</strong></div>
          <div><span>Saved</span><strong>{savedAt ? new Date(savedAt).toLocaleString() : 'Not available'}</strong></div>
          <div><span>Forecasting</span><strong>Not applied</strong></div>
        </section>

        <section className="recommendation-controls" aria-label="Recommendation search and filters">
          <label className="recommendation-search">Search skills<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search recommendations" /></label>
          <label>Recommendation type<select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}><option value="all">All types</option>{types.map((type) => <option key={type} value={type}>{type.replaceAll('-', ' ')}</option>)}</select></label>
          <label>Priority<select value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value)}><option value="all">All priorities</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label>
          <label>Sort by<select value={sort} onChange={(event) => setSort(event.target.value)}><option value="relevance">Learning priority</option><option value="historical">Historical mentions</option><option value="name">Skill name</option></select></label>
        </section>

        {visibleRecommendations.length ? <section className="recommendation-list" aria-label="Personalized skill recommendations">
          {visibleRecommendations.map((item, index) => <article className="recommendation-card" key={`${item.skillId}-${index}`}>
            <header className="recommendation-card-header">
              <span className="recommendation-index">{String(index + 1).padStart(2, '0')}</span>
              <div><p>{item.category}</p><h2>{item.skillName}</h2></div>
              <span className={`recommendation-priority ${item.priority}`}>{item.priority} learning priority</span>
            </header>
            <p className="recommendation-explanation">{item.explanation}</p>
            <p className="recommendation-source">{item.explanationSource} {item.prioritySource}</p>
            <div className="recommendation-linked-skills"><strong>Builds on</strong>{item.relatedExistingSkills.length ? item.relatedExistingSkills.map((skill) => <span key={skill.skillId} title={skill.evidenceNote}>{skill.skillName}{skill.proficiencyEstimate ? ` · ${skill.proficiencyEstimate.level.toLocaleLowerCase().replaceAll('_', ' ')} estimated` : ' · proficiency estimate unavailable'}</span>) : <span>No directly related resume mention was selected.</span>}</div>
            <div className="recommendation-learning-actions">
              <button type="button" className="outline-button" disabled={savingSkill === item.skillId || learningLoading || Boolean(learningLoadError)} onClick={() => void updateLearningItem(item, learningBySkill.has(item.skillId) ? undefined : 'interested')}>
                {learningBySkill.has(item.skillId) ? <BookmarkCheck size={15} /> : <BookmarkPlus size={15} />}
                {savingSkill === item.skillId ? 'Saving…' : learningBySkill.has(item.skillId) ? 'Remove from learning list' : 'Add to learning list'}
              </button>
              {learningBySkill.has(item.skillId) && <label>Learning status<select value={learningBySkill.get(item.skillId)?.status ?? 'interested'} disabled={savingSkill === item.skillId} onChange={(event) => void updateLearningItem(item, event.target.value as LearningItem['status'])}><option value="interested">Interested</option><option value="learning">Learning</option><option value="completed">Completed</option></select></label>}
            </div>
            <div className={`recommendation-market ${item.historicalEvidence.available ? '' : 'insufficient'}`}><Database size={16} /><div><strong>{item.historicalEvidence.message}</strong><span>Historical evidence only · {item.historicalEvidence.dateRange.start ?? 'start unavailable'} to {item.historicalEvidence.dateRange.end ?? 'end unavailable'} · {item.historicalEvidence.limitation}</span></div></div>
            <details className="recommendation-details">
              <summary>Learning path, prerequisites, and evidence</summary>
              <div className="recommendation-details-grid">
                <section><h3>Learning roadmap</h3><ol>{item.learningRoadmap.map((step, stepIndex) => <li key={`${stepIndex}-${step}`}>{step}</li>)}</ol><p><strong>Practical project:</strong> {item.practicalProject}</p></section>
                <section><h3>Prerequisite readiness</h3><p><strong>Demonstrated mentions:</strong> {item.prerequisitesAlreadyDemonstrated.length ? item.prerequisitesAlreadyDemonstrated.map((skill) => skill.skillName).join(', ') : 'None recorded'}</p><p><strong>Not detected:</strong> {item.prerequisitesStillToLearn.length ? item.prerequisitesStillToLearn.map((skill) => skill.skillName).join(', ') : 'No prerequisite gaps identified by the supported relationship map'}</p><p>Resume mentions do not establish proficiency; non-detection does not establish a skill gap.</p></section>
                <section><h3>Career context</h3><p><strong>Selected target role:</strong> {item.relevantRoles.join(', ')}</p><p><strong>Difficulty:</strong> {item.difficulty.estimate} · {item.difficulty.source}</p></section>
                <section><h3>Evidence boundary</h3><p>{item.historicalEvidence.message}</p><p>Demand classification: {item.historicalEvidence.classification}. This descriptive screen is not a forecast and should not be read as a market-wide estimate.</p><p>Forecast result: unavailable/not applied.</p></section>
                <section><h3>Application-linked evidence</h3>{item.evidence?.length ? <ul>{item.evidence.map((entry, evidenceIndex) => <li key={`${entry.kind}-${entry.sourceRecord}-${evidenceIndex}`}><strong>{entry.source}:</strong> {entry.detail} <small>{entry.sourceRecord}</small></li>)}</ul> : <p>No source-backed evidence records were attached.</p>}<p>Evidence is attached from ResumeIntel records; Qwen-generated reasoning is not treated as evidence.</p></section>
              </div>
            </details>
          </article>)}
        </section> : <div className="recommendation-empty compact"><strong>No recommendations match these filters.</strong><p>Change your search or filters to see the saved results.</p></div>}
      </>}
    </>}
  </main>
}
