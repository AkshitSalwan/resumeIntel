import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SkillCoverage, type SkillCoverageRequirement } from '@/components/skill-coverage'

function requirement(
  label: string,
  status: SkillCoverageRequirement['status'],
): SkillCoverageRequirement {
  return { label, status, importance: 'required', evidence: `Evidence for ${label}` }
}

function renderCoverage(requirements: SkillCoverageRequirement[]) {
  return renderToStaticMarkup(createElement(SkillCoverage, { requirements }))
}

describe('persisted skill coverage display', () => {
  it('handles an empty persisted requirement list without a zero-denominator bar', () => {
    const markup = renderCoverage([])

    expect(markup).toContain('No persisted requirement evidence is available.')
    expect(markup).not.toContain('evidence-coverage-bar')
  })

  it('shows short evidence lists and the persisted status distribution', () => {
    const markup = renderCoverage([
      requirement('TypeScript', 'matched'),
      requirement('Accessibility', 'partial'),
      requirement('React', 'missing'),
      requirement('System design', 'uncertain'),
    ])

    expect(markup).toContain('aria-label="matched: 1 of 4, partial: 1 of 4, missing: 1 of 4, uncertain: 1 of 4"')
    expect(markup).toContain('TypeScript')
    expect(markup).toContain('Evidence for System design')
    expect(markup).toContain('class="status-pill neutral">uncertain</span>')
    expect(markup).not.toContain('skill-evidence-details')
  })

  it('keeps long evidence lists expandable with an explicit remaining count', () => {
    const requirements = Array.from({ length: 8 }, (_, index) =>
      requirement(`Requirement ${index + 1}`, index < 3 ? 'missing' : 'uncertain'),
    )
    const markup = renderCoverage(requirements)

    expect(markup).toContain('5 of 8 shown')
    expect(markup).toContain('<details class="skill-evidence-details">')
    expect(markup).toContain('Additional evidence')
    expect(markup).toContain('3 more')
    expect(markup).toContain('Requirement 8')
    expect(markup).toContain('aria-label="matched: 0 of 8, partial: 0 of 8, missing: 3 of 8, uncertain: 5 of 8"')
  })
})
