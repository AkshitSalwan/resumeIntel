'use client'

import useSWR from 'swr'
import { useEffect, useState } from 'react'
import { ResearchWorkspace } from '@/components/research-workspace'
import { SkillCoverage } from '@/components/skill-coverage'
import { SignOutButton } from '@/components/sign-out-button'
import { ThemeSwitcher } from '@/components/theme-switcher'
import { formatDashboardDate } from '@/lib/date-format'
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Check,
  ChevronDown,
  CircleHelp,
  FileText,
  FlaskConical,
  LayoutDashboard,
  Menu,
  Plus,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react'
import Link from 'next/link'

type StoredAnalysis = {
  id: string
  resume_id: string
  job_description: string
  result: {
    score: number
    targetRole?: string
    scoreDefinition?: string
    proficiencyDefinition?: string
    proficiencies?: Array<{
      skill: string
      normalizedName: string
      level: 'NOT_ENOUGH_EVIDENCE' | 'FOUNDATIONAL' | 'INTERMEDIATE' | 'ADVANCED'
      confidence: 'LOW' | 'MEDIUM' | 'HIGH'
      explanation: string
      uncertainty: string
      evidence: Array<{ excerpt: string; section: string; sourceLocation: string; signal: string }>
    }>
    scoreBreakdown?: {
      required: { count: number; matched: number; partial: number; missing: number; uncertain: number; weightedScore: number; earnedWeight?: number; possibleWeight?: number }
      preferred: { count: number; matched: number; partial: number; missing: number; uncertain: number; weightedScore: number; earnedWeight?: number; possibleWeight?: number }
    }
    requirements: Array<{
      label: string
      requirementText?: string
      importance: 'required' | 'preferred'
      weight?: number
      status: 'matched' | 'partial' | 'missing' | 'uncertain'
      evidence?: string
      section?: string
      source?: string
      sourceLocation?: string
      explanation?: string
      scoreContribution?: { credit: number; earnedWeight: number; possibleWeight: number }
    }>
  }
  created_at: string
}
type StoredResume = { id: string; filename: string; mime_type: string; size_bytes: number; created_at: string }
type ResearchRun = { id: string; result: Record<string, unknown>; executed_at: string }
type Profile = { email: string | null; displayName: string | null }

const fetcher = (url: string) => fetch(url).then(async (response) => {
  if (!response.ok) throw new Error('Could not load saved analyses')
  return response.json()
})

const nav = [
  { label: 'Overview', icon: LayoutDashboard },
  { label: 'New analysis', icon: Plus },
  { label: 'Robustness lab', icon: FlaskConical },
  { label: 'Research', icon: BarChart3 },
]

export default function Page() {
  const [active, setActive] = useState('Overview')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [showAllAnalyses, setShowAllAnalyses] = useState(false)
  const [fileName, setFileName] = useState('')
  const [resumeFile, setResumeFile] = useState<File | null>(null)
  const [jobDescription, setJobDescription] = useState('')
  const [targetRole, setTargetRole] = useState('')
  const [selectedAnalysis, setSelectedAnalysis] = useState<StoredAnalysis | null>(null)
  const [notice, setNotice] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [researchResume, setResearchResume] = useState('')
  const [researchJob, setResearchJob] = useState('')
  const [researchName, setResearchName] = useState('Counterfactual run')
  const [researchKind, setResearchKind] = useState<'counterfactual' | 'robustness' | 'baseline'>('counterfactual')
  const [researchOutput, setResearchOutput] = useState('')
  const [manuscript, setManuscript] = useState('')
  const [researchRunning, setResearchRunning] = useState(false)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [resumeNotice, setResumeNotice] = useState('')
  const { data: analysisData, error: analysisError, isLoading: analysesLoading, mutate: refreshAnalyses } = useSWR<{ analyses: StoredAnalysis[] }>('/api/analyses', fetcher)
  const { data: resumeData, error: resumeError, isLoading: resumesLoading, mutate: refreshResumes } = useSWR<{ resumes: StoredResume[] }>('/api/resumes', fetcher)
  const { data: researchData, error: researchError, isLoading: researchLoading } = useSWR<{ runs: ResearchRun[] }>('/api/research', fetcher)
  const { data: manuscriptData } = useSWR<{ sections: Array<{ id: string; title: string; content: string }>; revisions: Array<{ id: string; section_id: string; content: string; created_at: string }> }>('/api/manuscripts', fetcher)
  const analyses = analysisData?.analyses ?? []
  const resumes = resumeData?.resumes ?? []
  const researchRuns = researchData?.runs ?? []
  const displayName = profile?.displayName || profile?.email?.split('@')[0] || 'Workspace'
  const initials = displayName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || '?'

  useEffect(() => {
    fetch('/api/me').then((response) => response.ok ? response.json() : null).then((data) => { if (data?.user) setProfile({ email: data.user.email, displayName: data.user.displayName }) }).catch(() => undefined)
  }, [])

  function notify(message: string) {
    setNotice(message)
    window.setTimeout(() => setNotice(''), 2800)
  }

  async function openAnalysis(id: string) {
    try {
      const response = await fetch(`/api/analyses/${id}`)
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not load the saved report')
      setSelectedAnalysis(data.analysis)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not load the saved report')
    }
  }

  async function runResearch() {
    if (!researchResume.trim() || !researchJob.trim()) { notify('Provide both resume text and job description'); return }
    setResearchRunning(true)
    try {
      const response = await fetch('/api/research', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: researchName, kind: researchKind, resumeText: researchResume, jobDescription: researchJob, transformation: researchKind === 'baseline' ? undefined : 'reorder_sections', baseline: researchKind === 'baseline' ? 'keyword' : undefined }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Research run failed')
      setResearchOutput(JSON.stringify(data.run.result, null, 2))
      notify('Executed and persisted research run')
    } catch (error) { notify(error instanceof Error ? error.message : 'Research run failed') } finally { setResearchRunning(false) }
  }

  async function saveManuscript() {
    if (!manuscript.trim()) { notify('Write a manuscript section first'); return }
    try {
      const current = manuscriptData?.sections[0]
      const content = manuscript || current?.content || ''
      const response = await fetch('/api/manuscripts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sectionId: current?.id, title: current?.title ?? 'Research manuscript', content }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Manuscript save failed')
      setManuscript(data.section.content)
      notify('Manuscript revision saved')
    } catch (error) { notify(error instanceof Error ? error.message : 'Manuscript save failed') }
  }

  async function submitAnalysis() {
    if (!resumeFile) {
      notify('Choose a PDF or DOCX resume first')
      return
    }
    if (jobDescription.trim().length < 80) {
      notify('Add a longer job description so the comparison is meaningful')
      return
    }
    if (!targetRole.trim()) {
      notify('Enter the target career role for this analysis')
      return
    }

    setIsSubmitting(true)
    try {
      const uploadData = new FormData()
      uploadData.append('file', resumeFile)
      const uploadResponse = await fetch('/api/resumes', { method: 'POST', body: uploadData })
      const upload = await uploadResponse.json()
      if (!uploadResponse.ok) throw new Error(upload.error || 'Resume upload failed')

      const analysisResponse = await fetch('/api/analyses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resumeId: upload.resume.id, workflowToken: upload.resume.workflow_token, jobDescription, targetRole }),
      })
      const analysis = await analysisResponse.json()
      if (!analysisResponse.ok) throw new Error(analysis.error || 'Analysis failed')

      setActive('Overview')
      setResumeFile(null)
      setFileName('')
      setJobDescription('')
      setTargetRole('')
      refreshResumes()
      refreshAnalyses()
      notify(`Analysis complete: ${analysis.analysis.result.score}% match`)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Something went wrong. Try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="app-shell">
      <aside id="primary-navigation" className={`sidebar ${mobileNavOpen ? 'mobile-open' : ''}`}>
        <div className="brand"><div className="brand-mark"><Sparkles size={16} /></div><span>resume<span className="brand-accent">intel</span></span></div>
        <div className="workspace"><div className="avatar">{initials}</div><div><p className="workspace-name">{displayName}</p><p className="workspace-sub">Personal workspace</p></div><ChevronDown size={14} /></div>
        <nav className="nav-list" aria-label="Main navigation">
          {nav.map(({ label, icon: Icon }) => <button key={label} className={`nav-item ${active === label ? 'active' : ''}`} onClick={() => { setActive(label); setMobileNavOpen(false); if (label === 'Robustness lab' || label === 'Research') notify(`${label} workspace is ready for your next experiment`) }}><Icon size={17} /><span>{label}</span>{label === 'Research' && researchRuns.length > 0 && <span className="nav-badge">{researchRuns.length}</span>}</button>)}
          <div className="nav-group-label">Future Skills Intelligence</div>
          <Link className="nav-item" href="/dashboard/future-skills/recommendations" onClick={() => setMobileNavOpen(false)}><Sparkles size={17} /><span>Recommendations</span></Link>
          <Link className="nav-item" href="/dashboard/future-skills/history" onClick={() => setMobileNavOpen(false)}><BarChart3 size={17} /><span>Historical skills</span></Link>
          <Link className="nav-item" href="/dashboard/future-skills/forecast" onClick={() => setMobileNavOpen(false)}><TrendingUp size={17} /><span>Forecasting</span></Link>
        </nav>
        <div className="sidebar-bottom"><SignOutButton /><div className="privacy-note"><ShieldCheck size={16} /><span>Your resume stays private</span></div></div>
      </aside>

      <main className="main-content">
        {mobileNavOpen && <button className="mobile-nav-backdrop" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}
        <header className="topbar"><button className="mobile-menu" aria-label={mobileNavOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={mobileNavOpen} aria-controls="primary-navigation" onClick={() => setMobileNavOpen((open) => !open)}><Menu size={20} /></button><div className="breadcrumbs"><span>Workspace</span><span>/</span><strong>{active}</strong></div><div className="top-actions"><ThemeSwitcher /><div className="top-avatar" aria-label={`Signed in as ${displayName}`}>{initials}</div></div></header>
        <div className="content-wrap">
          {active === 'Research' ? <ResearchWorkspace researchResume={researchResume} setResearchResume={setResearchResume} researchJob={researchJob} setResearchJob={setResearchJob} researchName={researchName} setResearchName={setResearchName} researchKind={researchKind} setResearchKind={setResearchKind} runResearch={runResearch} researchRunning={researchRunning} researchOutput={researchOutput || (researchRuns[0] ? JSON.stringify(researchRuns[0].result, null, 2) : '')} manuscript={manuscript || manuscriptData?.sections[0]?.content || ''} setManuscript={setManuscript} saveManuscript={saveManuscript} /> : active === 'New analysis' ? <NewAnalysisPage fileName={fileName} setFileName={setFileName} setResumeFile={setResumeFile} jobDescription={jobDescription} setJobDescription={setJobDescription} targetRole={targetRole} setTargetRole={setTargetRole} submitAnalysis={submitAnalysis} isSubmitting={isSubmitting} /> : active === 'Robustness lab' ? <RobustnessLab onRun={() => { setActive('Research'); setResearchKind('robustness'); notify('Robustness experiment ready to execute') }} /> : <>
          <section className="hero-row"><div><p className="eyebrow">{formatDashboardDate(new Date())}</p><h1>Good morning, {displayName}.</h1><p className="hero-sub">Turn your resume into your next opportunity.</p></div><button className="primary-button" onClick={() => setActive('New analysis')}><Plus size={17} /> New analysis</button></section>

          <section className="metric-grid" aria-label="Workspace summary">
            <div className="metric-card"><div className="metric-icon indigo"><Target size={18} /></div><div><p className="metric-label">Average match</p><p className="metric-value">{analysesLoading ? '—' : analyses.length ? Math.round(analyses.reduce((sum, item) => sum + item.result.score, 0) / analyses.length) : '—'}{!analysesLoading && analyses.length > 0 && <span>%</span>}</p><p className="metric-foot"><em>{analysesLoading ? 'Loading saved analyses' : analyses.length ? 'From saved analyses' : 'Pending first analysis'}</em></p></div></div>
            <div className="metric-card"><div className="metric-icon violet"><FileText size={18} /></div><div><p className="metric-label">Analyses completed</p><p className="metric-value">{analysesLoading ? '—' : analyses.length}</p><p className="metric-foot"><em>{analysesLoading ? 'Loading saved data' : analysisError ? 'Unable to load saved data' : 'Persisted in workspace'}</em></p></div></div>
            <div className="metric-card"><div className="metric-icon amber"><BookOpen size={18} /></div><div><p className="metric-label">Role evidence gaps</p><p className="metric-value">{analysesLoading ? '—' : analyses.reduce((sum, item) => sum + item.result.requirements.filter((requirement) => requirement.status === 'missing' || requirement.status === 'partial').length, 0)}</p><p className="metric-foot"><em>Missing or partial mentions, not proof of skill absence</em></p></div></div>
            <div className="metric-card"><div className="metric-icon violet"><FlaskConical size={18} /></div><div><p className="metric-label">Research runs</p><p className="metric-value">{researchLoading ? '—' : researchRuns.length}</p><p className="metric-foot"><em>{researchLoading ? 'Loading saved research' : researchError ? 'Unable to load saved research' : 'Persisted in workspace'}</em></p></div></div>
          </section>

          <section className="section-heading"><div><h2>Recent analyses</h2><p>Review your latest resume-to-role comparisons.</p></div>{analyses.length > 5 && <button className="text-button" onClick={() => setShowAllAnalyses((show) => !show)}>{showAllAnalyses ? 'Show recent' : 'View all'} <ArrowRight size={15} /></button>}</section>
          <section className="analysis-card"><div className="table-head"><span>Analysis</span><span>Resume</span><span>Match</span><span>Status</span><span></span></div>{analysesLoading ? <DashboardSkeleton label="Loading saved analyses" /> : analyses.length ? analyses.slice(0, showAllAnalyses ? analyses.length : 5).map((analysis) => <AnalysisRow key={analysis.id} role={analysis.result.targetRole || 'Saved job comparison'} company="Persisted analysis" file={resumes.find((resume) => resume.id === analysis.resume_id)?.filename ?? analysis.resume_id} score={String(analysis.result.score)} date={new Date(analysis.created_at).toLocaleDateString()} status="Complete" tone="success" onOpen={openAnalysis} id={analysis.id} />) : <div className="empty-state">{analysisError ? 'Saved analyses could not be loaded.' : 'No analyses yet. Run a real comparison to populate this workspace.'}</div>}</section>
          <section className="section-heading compact"><div><h2>Your resumes</h2><p>Private files saved to your workspace.</p></div></section><section className="analysis-card">{resumesLoading ? <DashboardSkeleton label="Loading saved resumes" /> : resumeError ? <div className="empty-state">Saved resumes could not be loaded.</div> : resumes.length ? resumes.map((resume) => <div className="table-row" key={resume.id}><div className="role-cell"><div className="company-mark"><FileText size={15} /></div><div><strong>{resume.filename}</strong><span>{new Date(resume.created_at).toLocaleDateString()} · {Math.round(resume.size_bytes / 1024)} KB</span></div></div><span>{resume.mime_type === 'application/pdf' ? 'PDF' : 'DOCX'}</span><button className="text-button" onClick={async () => { const response = await fetch(`/api/resumes/${resume.id}`, { method: 'DELETE' }); setResumeNotice(response.ok ? 'Resume deleted.' : 'Resume could not be deleted.'); if (response.ok) refreshResumes() }}>Delete</button></div>) : <div className="empty-state">No resumes uploaded yet.</div>}{resumeNotice && <p className="auth-message notice" role="status">{resumeNotice}</p>}</section>

          <div className="lower-grid">
            <section>
              <div className="section-heading compact"><div><h2>Latest insight</h2><p>Derived from the most recent persisted result.</p></div></div>
              <div className="insight-card">{analysesLoading ? <DashboardSkeleton label="Loading latest insight" /> : analyses[0] ? <><div className="insight-top"><div className="insight-symbol"><Sparkles size={17} /></div><span className="tag">EVIDENCE-GROUNDED</span></div><h3>{analyses[0].result.requirements.find((requirement) => requirement.status !== 'matched')?.label ?? 'All detected requirements matched'}</h3><p>{analyses[0].result.requirements.find((requirement) => requirement.status !== 'matched')?.evidence ?? 'No evidence gaps were recorded in the latest executed analysis.'}</p></> : <><h3>No insight yet</h3><p>Run an analysis with an uploaded resume and job description to generate evidence-backed guidance.</p></>}</div>
            </section>
            <section>
              <div className="section-heading compact"><div><h2>Skill coverage</h2><p>From persisted analysis evidence.</p></div></div>
              {analysesLoading
                ? <div className="skill-card"><DashboardSkeleton label="Loading skill coverage" /></div>
                : analyses[0]
                  ? <SkillCoverage requirements={analyses[0].result.requirements} />
                  : <div className="skill-card"><div className="empty-state">{analysisError ? 'Persisted analysis evidence could not be loaded.' : 'Pending a real analysis run.'}</div></div>}
            </section>
          </div>
          {selectedAnalysis && <SavedReport analysis={selectedAnalysis} onClose={() => setSelectedAnalysis(null)} />}
          </>}
        </div>
      </main>

      {notice && <div className="toast" role="status">{notice}</div>}

    </div>
  )
}

function DashboardSkeleton({ label }: { label: string }) {
  return <div className="dashboard-skeleton" role="status" aria-label={label}>
    <span />
    <span />
    <span />
  </div>
}

function NewAnalysisPage({ fileName, setFileName, setResumeFile, jobDescription, setJobDescription, targetRole, setTargetRole, submitAnalysis, isSubmitting }: { fileName: string; setFileName: (value: string) => void; setResumeFile: (file: File | null) => void; jobDescription: string; setJobDescription: (value: string) => void; targetRole: string; setTargetRole: (value: string) => void; submitAnalysis: () => void; isSubmitting: boolean }) {
  const [dragging, setDragging] = useState(false)
  const [fileError, setFileError] = useState('')

  function chooseFile(file: File | null) {
    if (!file) return
    const extension = file.name.toLowerCase().split('.').pop()
    if (!['pdf', 'docx'].includes(extension ?? '')) {
      setResumeFile(null)
      setFileName('')
      setFileError('Choose a PDF or DOCX file.')
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      setResumeFile(null)
      setFileName('')
      setFileError('This file is larger than 10 MB. Choose a smaller resume.')
      return
    }
    setFileError('')
    setResumeFile(file)
    setFileName(file.name)
  }

  return <section className="page-panel"><div className="page-intro"><div><p className="eyebrow">ANALYSIS INTAKE</p><h1>Build a grounded comparison</h1><p className="hero-sub">Choose a target career role, then provide its job description. Extraction and scoring remain deterministic.</p></div><span className="status-pill success">PDF / DOCX supported</span></div><div className="intake-layout"><div className="intake-step"><span className="step-number">1</span><div><h2>Upload your resume</h2><p>PDF or DOCX, up to 10 MB. Text is extracted securely on the server.</p><label className={`upload-zone large ${dragging ? 'dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); chooseFile(event.dataTransfer.files[0] ?? null) }}><input type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" disabled={isSubmitting} onChange={(event) => { chooseFile(event.target.files?.[0] ?? null); event.target.value = '' }} />{fileName ? <><Check size={25} /><strong>Resume ready</strong><span>{fileName}</span><small>Ready for server-side extraction</small></> : <><Upload size={25} /><strong>Drop your resume here</strong><span>or click to browse · PDF and DOCX</span><small>Maximum file size: 10 MB</small></>}</label>{fileError && <p className="upload-error" role="alert">{fileError}</p>}{fileName && <button type="button" className="upload-clear-button" disabled={isSubmitting} onClick={() => { setResumeFile(null); setFileName(''); setFileError('') }}>Remove selected file</button>}{isSubmitting && <div className="upload-progress" role="status" aria-live="polite"><span>Extracting text and preparing your analysis…</span><div className="upload-progress-track" /></div>}</div></div><div className="intake-step"><span className="step-number">2</span><div><h2>Select the target role</h2><p>This exact role title scopes personalized future-skill recommendations.</p><input className="analysis-role-field" type="text" maxLength={120} value={targetRole} onChange={(event) => setTargetRole(event.target.value)} placeholder="e.g. Senior Frontend Engineer" aria-label="Target career role" /></div></div><div className="intake-step"><span className="step-number">3</span><div><h2>Paste the job description</h2><p>Requirements are classified with evidence from the extracted resume text.</p><textarea id="job-description" className="large-textarea" rows={12} value={jobDescription} onChange={(e) => setJobDescription(e.target.value)} placeholder="Paste the complete job description here..." aria-describedby="job-description-help" /><span id="job-description-help" className="field-help">{jobDescription.trim().length} / 80 minimum characters</span></div></div></div><div className="intake-footer"><span><ShieldCheck size={15} /> Private, deterministic, and explainable</span><button className="primary-button" onClick={submitAnalysis} disabled={isSubmitting} aria-busy={isSubmitting}>{isSubmitting ? 'Extracting and analyzing…' : 'Run analysis'} <ArrowRight size={16} /></button></div></section>
}

function RobustnessLab({ onRun }: { onRun: () => void }) {
  return <section className="page-panel"><div className="page-intro"><div><p className="eyebrow">QUALIFICATION-PRESERVING TESTS</p><h1>Robustness lab</h1><p className="hero-sub">Test whether the deterministic score survives harmless presentation changes.</p></div><span className="status-pill warning">No run selected</span></div><div className="robustness-grid"><div className="lab-card featured"><div className="lab-icon"><FlaskConical size={20} /></div><h2>Reorder sections</h2><p>Move resume sections without changing their content. A stable engine should preserve qualifications and produce an auditable comparison.</p><div className="lab-meta"><span>Transformation</span><strong>reorder_sections</strong></div><button className="primary-button" onClick={onRun}>Configure experiment <ArrowRight size={16} /></button></div><div className="lab-card"><div className="lab-icon muted"><ShieldCheck size={20} /></div><h2>Pending runs</h2><p>No robustness result is shown here until you execute a run with real resume text and a job description.</p><span className="pending-label">PENDING EXECUTION</span></div></div><div className="audit-note"><ShieldCheck size={16} /><div><strong>What this lab guarantees</strong><span>Every displayed metric will reference an executed, persisted research run. Pending work remains explicitly labelled.</span></div></div></section>
}

function AnalysisRow({ role, company, file, score, date, status, tone, onOpen, id }: { role: string; company: string; file: string; score: string; date: string; status: string; tone: string; onOpen: (id: string) => void; id: string }) {
  return <div className="table-row"><div className="role-cell"><div className="company-mark">{company.slice(0, 1)}</div><div><strong>{role}</strong><span>{company}</span></div></div><div className="file-cell"><FileText size={15} /><span>{file}</span></div><div className="score-cell"><strong>{score}%</strong><div className="score-track"><i style={{ width: `${score}%` }} /></div></div><div><span className={`status-pill ${tone}`}>{status}</span><span className="date">{date}</span></div><button className="row-arrow" aria-label={`Open ${role}`} onClick={() => onOpen(id)}><ArrowRight size={16} /></button></div>
}

function SavedReport({ analysis, onClose }: { analysis: StoredAnalysis; onClose: () => void }) {
  const requirements = analysis.result.requirements
  const counts = {
    matched: requirements.filter((item) => item.status === 'matched').length,
    partial: requirements.filter((item) => item.status === 'partial').length,
    missing: requirements.filter((item) => item.status === 'missing').length,
    uncertain: requirements.filter((item) => item.status === 'uncertain').length,
  }
  return <section className="saved-report" aria-label="Persisted analysis report" aria-live="polite">
    <header className="saved-report-header">
      <div className="report-score-overview">
        <div className="report-score-ring" role="img" aria-label={`${analysis.result.score}% job-description match score`} style={{ background: `conic-gradient(var(--indigo) ${analysis.result.score}%, var(--line) ${analysis.result.score}% 100%)` }}>
          <span>{analysis.result.score}<small>%</small></span>
        </div>
        <div className="report-score-copy">
          <strong>{analysis.result.score}% job-description match score</strong>
          <span>Persisted report · {new Date(analysis.created_at).toLocaleString()}</span>
          <p>{analysis.result.scoreDefinition ?? 'A deterministic score based on weighted resume evidence; it is not a hiring prediction.'}</p>
        </div>
      </div>
      <button className="outline-button saved-report-close" onClick={onClose}>Close <X size={14} /></button>
    </header>
    <div className="saved-report-body">
      <p className="saved-report-role"><strong>Selected target role:</strong> {analysis.result.targetRole ?? 'Not recorded for this saved analysis'}</p>
      <details className="saved-report-details">
        <summary><span>Job description</span><span className="saved-report-count">View saved text</span></summary>
        <p className="saved-report-job-description">{analysis.job_description}</p>
      </details>
      <div className="report-breakdown" aria-label="Requirement status summary">
        <span>Matched: {counts.matched}</span>
        <span>Partial: {counts.partial}</span>
        <span>Missing: {counts.missing}</span>
        <span>Uncertain: {counts.uncertain}</span>
        {analysis.result.scoreBreakdown && <>
          <span>Required: {analysis.result.scoreBreakdown.required.weightedScore}%</span>
          <span>Preferred: {analysis.result.scoreBreakdown.preferred.weightedScore}%</span>
        </>}
      </div>
      <details className="saved-report-details">
        <summary><span>Detailed requirement evidence</span><span className="saved-report-count">{requirements.length} requirements</span></summary>
        <div className="report-requirements-list">
          {requirements.map((requirement) => <div className="report-requirement" key={`${requirement.importance}-${requirement.label}`}>
            <div className="report-requirement-heading">
              <strong>{requirement.label}</strong>
              <span className={`status-pill ${requirement.status === 'matched' ? 'success' : requirement.status === 'partial' ? 'warning' : requirement.status === 'uncertain' ? 'neutral' : 'danger'}`}>{requirement.status}</span>
            </div>
            <span className="report-requirement-importance">{requirement.importance}</span>
            <small>{requirement.requirementText ? `Job requirement: ${requirement.requirementText}. ` : ''}{requirement.evidence ?? 'No supporting resume evidence was found.'}</small>
            <small>{requirement.explanation ?? 'No explanation recorded.'}{requirement.section ? ` Section: ${requirement.section}.` : ''}{requirement.sourceLocation ? ` Location: ${requirement.sourceLocation}.` : ''}</small>
            {requirement.scoreContribution && <small>Score contribution: {requirement.scoreContribution.earnedWeight.toFixed(2)} / {requirement.scoreContribution.possibleWeight.toFixed(2)} weight ({requirement.scoreContribution.credit.toFixed(2)} credit).</small>}
          </div>)}
        </div>
      </details>
      {analysis.result.proficiencies?.length ? <details className="saved-report-details">
        <summary><span>Evidence-based skill proficiency</span><span className="saved-report-count">{analysis.result.proficiencies.length} skills</span></summary>
        <p className="report-proficiency-definition">{analysis.result.proficiencyDefinition}</p>
        <div className="report-requirements-list">
          {analysis.result.proficiencies.map((proficiency) => <div className="report-requirement" key={proficiency.skill}>
            <div className="report-requirement-heading">
              <strong>{proficiency.normalizedName}</strong>
              <span className={`status-pill ${proficiency.level === 'ADVANCED' ? 'success' : proficiency.level === 'INTERMEDIATE' ? 'warning' : 'danger'}`}>{proficiency.level}</span>
            </div>
            <small>Evidence strength: {proficiency.confidence}</small>
            <small>{proficiency.explanation}</small>
            {proficiency.evidence.length
              ? proficiency.evidence.map((item) => <small key={`${item.section}-${item.excerpt}`}>“{item.excerpt}” · {item.section} · {item.signal}</small>)
              : <small>No supporting resume evidence was found. This does not establish that the skill is absent.</small>}
            <small>{proficiency.uncertainty}</small>
          </div>)}
        </div>
      </details> : null}
    </div>
  </section>
}
