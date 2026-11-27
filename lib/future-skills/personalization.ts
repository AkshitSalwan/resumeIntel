import { aliases, extractSkills } from '@/lib/analysis'

export type SavedRequirement = {
  label: string
  status: 'matched' | 'partial' | 'missing' | 'uncertain'
  importance: 'required' | 'preferred'
}

export type PersonalizationSkill = {
  skillId: string
  skillName: string
  resumeSignal: 'mentioned' | 'not_detected_by_supported_taxonomy'
  jobRequirementStatus: SavedRequirement['status'] | 'not_assessed'
  developmentPriority: 'high' | 'medium' | 'low' | null
  rationale: string
}

function normalize(value: string) {
  return value.normalize('NFKC').trim().toLocaleLowerCase('en-US').replace(/\s+/g, ' ')
}

export function buildPersonalizedSkills(
  resumeText: string | null,
  signals: Array<{ skillId: string; skillName: string }>,
  requirements: SavedRequirement[] = [],
): PersonalizationSkill[] {
  const extracted = new Set(resumeText === null ? [] : extractSkills(resumeText))
  return signals.map((signal) => {
    const idsInResume = Object.entries(aliases)
      .filter(([id, terms]) => extracted.has(id) && terms.some((term) => normalize(term) === normalize(signal.skillName)))
      .map(([id]) => id)
    const requirement = requirements.find((item) => normalize(item.label) === normalize(signal.skillName))
    const resumeSignal = idsInResume.length > 0 ? 'mentioned' : 'not_detected_by_supported_taxonomy'
    const gapStatus = requirement?.status
    const developmentPriority = requirement && gapStatus === 'missing'
      ? requirement.importance === 'required' ? 'high' : 'low'
      : requirement && gapStatus === 'partial'
        ? requirement.importance === 'required' ? 'medium' : 'low'
        : null
    const rationale = !requirement
      ? 'No matching requirement was found in the latest saved analysis; this skill has not been assessed as a gap.'
      : requirement.status === 'missing'
        ? 'The latest saved job analysis marked this requirement missing. This is a resume-evidence gap, not proof the person lacks the skill.'
        : requirement.status === 'partial'
          ? 'The latest saved job analysis marked this requirement partial. Review the cited evidence before prioritizing learning.'
          : requirement.status === 'uncertain'
            ? 'The latest saved job analysis marked this requirement uncertain; no learning priority is inferred.'
            : 'The latest saved job analysis found matched evidence; no learning priority is inferred.'
    return {
      ...signal,
      resumeSignal,
      jobRequirementStatus: requirement?.status ?? 'not_assessed',
      developmentPriority,
      rationale,
    }
  })
}
