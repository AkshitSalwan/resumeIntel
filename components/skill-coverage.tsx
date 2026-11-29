type RequirementStatus = 'matched' | 'partial' | 'missing' | 'uncertain'

export type SkillCoverageRequirement = {
  label: string
  importance: 'required' | 'preferred'
  status: RequirementStatus
  evidence?: string
}

const statuses: RequirementStatus[] = ['matched', 'partial', 'missing', 'uncertain']
const visibleRequirementLimit = 5

const statusClass: Record<RequirementStatus, string> = {
  matched: 'success',
  partial: 'warning',
  missing: 'danger',
  uncertain: 'neutral',
}

function RequirementRow({ requirement }: { requirement: SkillCoverageRequirement }) {
  return <div className="skill-row">
    <div className="skill-main">
      <div className="skill-main-heading">
        <strong>{requirement.label}</strong>
        <span className="skill-importance">{requirement.importance}</span>
      </div>
      <span className="skill-evidence">{requirement.evidence ?? 'No matching resume evidence'}</span>
    </div>
    <span className={`status-pill ${statusClass[requirement.status]}`}>{requirement.status}</span>
  </div>
}

export function SkillCoverage({ requirements }: { requirements: SkillCoverageRequirement[] }) {
  const counts = requirements.reduce<Record<RequirementStatus, number>>((summary, requirement) => {
    summary[requirement.status] += 1
    return summary
  }, { matched: 0, partial: 0, missing: 0, uncertain: 0 })
  const total = requirements.length
  const visibleRequirements = requirements.slice(0, visibleRequirementLimit)
  const remainingRequirements = requirements.slice(visibleRequirementLimit)

  return <div className="skill-card">
    {total === 0
      ? <div className="empty-state">No persisted requirement evidence is available.</div>
      : <>
        <div className="evidence-coverage">
          <div className="skill-coverage-heading">
            <strong>Evidence status</strong>
            <span>{total} assessed {total === 1 ? 'requirement' : 'requirements'}</span>
          </div>
          <div
            className="evidence-coverage-bar"
            role="img"
            aria-label={statuses.map((status) => `${status}: ${counts[status]} of ${total}`).join(', ')}
          >
            {statuses.map((status) => counts[status] > 0 && <span key={status} className={status} style={{ width: `${counts[status] / total * 100}%` }} />)}
          </div>
          <div className="evidence-coverage-legend">
            {statuses.map((status) => <span key={status}>
              <i className={status} />
              {status}
              <strong>{counts[status]} <small>({Math.round(counts[status] / total * 100)}%)</small></strong>
            </span>)}
          </div>
          <p>Missing or uncertain mentions do not prove a skill is absent.</p>
        </div>
        <div className="skill-evidence-heading">
          <strong>Requirement evidence</strong>
          <span>{Math.min(total, visibleRequirementLimit)} of {total} shown</span>
        </div>
        <div className="skill-evidence-list">
          {visibleRequirements.map((requirement, index) => <RequirementRow key={`${requirement.importance}-${requirement.label}-${index}`} requirement={requirement} />)}
        </div>
        {remainingRequirements.length > 0 && <details className="skill-evidence-details">
          <summary>
            <span>Additional evidence</span>
            <span className="skill-evidence-count">{remainingRequirements.length} more</span>
          </summary>
          <div className="skill-evidence-list">
            {remainingRequirements.map((requirement, index) => <RequirementRow key={`${requirement.importance}-${requirement.label}-${index + visibleRequirementLimit}`} requirement={requirement} />)}
          </div>
        </details>}
      </>}
  </div>
}
