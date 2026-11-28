import { aliases, extractSkills } from '@/lib/analysis'

export type SavedRequirement = {
  id?: string
  label: string
  status: 'matched' | 'partial' | 'missing' | 'uncertain'
  importance: 'required' | 'preferred'
  evidence?: string
}

export type PersonalizationSkill = {
  skillId: string
  skillName: string
  resumeSignal: 'mentioned' | 'not_detected_by_supported_taxonomy'
  jobRequirementStatus: SavedRequirement['status'] | 'not_assessed'
  developmentPriority: 'high' | 'medium' | 'low' | null
  rationale: string
}

export type RoadmapRecommendation = {
  skillId: string
  skillName: string
  categories: Array<'complementary' | 'emerging' | 'career-expansion' | 'foundation' | 'high-priority'>
  priority: 'high' | 'medium' | 'explore'
  buildsOn: string[]
  historicalPostings: number
  companies: number
  sources: number
  trend: string
  confidence: 'limited' | 'moderate'
  prerequisites: string[]
  allPrerequisites: string[]
  resumeEvidence: string
  marketEvidence: string
  reason: string
  score: number
}

const RELATIONSHIPS: Record<string, { buildsOn: string[]; prerequisites?: string[] }> = {
  testing: { buildsOn: ['javascript', 'typescript', 'react', 'next', 'node'], prerequisites: ['javascript'] },
  aws: { buildsOn: ['node', 'next', 'python', 'postgresql'], prerequisites: ['node'] },
  kubernetes: { buildsOn: ['aws', 'node', 'python'], prerequisites: ['aws'] },
  python: { buildsOn: ['sql', 'javascript', 'typescript'] },
  sql: { buildsOn: ['python', 'node', 'postgresql'] },
  postgresql: { buildsOn: ['node', 'next', 'typescript', 'python'], prerequisites: ['sql'] },
  accessibility: { buildsOn: ['react', 'next', 'javascript', 'typescript'] },
  react: { buildsOn: ['javascript', 'typescript'], prerequisites: ['javascript'] },
  typescript: { buildsOn: ['javascript'], prerequisites: ['javascript'] },
  next: { buildsOn: ['react', 'typescript'], prerequisites: ['react'] },
  node: { buildsOn: ['javascript', 'typescript'], prerequisites: ['javascript'] },
}

export function buildRoadmapRecommendations(input: {
  profile: PersonalizationSkill[]
  signals: Array<{
    skillId: string; skillName: string; classification: string; totalPostings: number
    companyCount: number; sourceCount: number; persistentPeriods: number; recentObservedDelta: number
  }>
}): RoadmapRecommendation[] {
  if (!input.profile.length || input.profile.every((skill) => skill.resumeSignal === 'not_detected_by_supported_taxonomy')) return []
  const present = new Set(input.profile.filter((skill) => skill.resumeSignal === 'mentioned').map((skill) => skill.skillId))
  const profiles = new Map(input.profile.map((skill) => [skill.skillId, skill]))
  const candidates = input.signals.flatMap((signal) => {
    const relationship = RELATIONSHIPS[signal.skillId]
    const buildsOn = (relationship?.buildsOn ?? []).filter((id) => profiles.has(id))
    const matchedBuildsOn = buildsOn.filter((id) => present.has(id))
    const resumeItem = profiles.get(signal.skillId)
    const historicalSupport = signal.totalPostings >= 10 && signal.companyCount >= 2
    const taxonomySupport = buildsOn.length > 0
    if ((!historicalSupport && !taxonomySupport) || resumeItem?.resumeSignal === 'mentioned') return []
    const related = taxonomySupport
    const thresholdTrend = signal.totalPostings >= 30 && signal.companyCount >= 3 && signal.sourceCount >= 2 && signal.persistentPeriods >= 6
    const trend = thresholdTrend ? signal.classification : 'insufficient support for trend'
    const categories: RoadmapRecommendation['categories'] = []
    if (related) categories.push('complementary')
    if (thresholdTrend && ['emerging', 'rapidly-growing'].includes(signal.classification)) categories.push('emerging')
    if (related && (signal.skillId === 'python' || signal.skillId === 'sql' || signal.skillId === 'aws')) categories.push('career-expansion')
    const allPrerequisites = relationship?.prerequisites ?? []
    const prerequisites = allPrerequisites.filter((id) => !present.has(id))
    if (prerequisites.length) categories.push('foundation')
    const score = (matchedBuildsOn.length ? 35 : 0) + Math.min(signal.totalPostings, 50) + (thresholdTrend ? 15 : 0) + (signal.companyCount >= 3 ? 10 : 0) + (resumeItem?.developmentPriority === 'high' ? 20 : resumeItem?.developmentPriority === 'medium' ? 10 : 0) - prerequisites.length * 8
    if (score >= 65) categories.push('high-priority')
    const supports = [
      `${signal.totalPostings} dated postings`,
      `${signal.companyCount} companies`,
      `${signal.sourceCount} source families`,
    ].join(' across ')
    return [{
      skillId: signal.skillId, skillName: signal.skillName, categories,
      priority: score >= 65 ? 'high' as const : score >= 35 ? 'medium' as const : 'explore' as const,
      buildsOn: matchedBuildsOn, historicalPostings: signal.totalPostings, companies: signal.companyCount, sources: signal.sourceCount,
      trend, confidence: signal.totalPostings >= 30 && signal.companyCount >= 3 && signal.sourceCount >= 2 ? 'moderate' as const : 'limited' as const,
      prerequisites, allPrerequisites, resumeEvidence: matchedBuildsOn.length ? `Detected mentions: ${matchedBuildsOn.map((id) => profiles.get(id)?.skillName ?? id).join(', ')}. A mention is not proficiency evidence.` : buildsOn.length ? `This has an explicit relationship to ${buildsOn.map((id) => profiles.get(id)?.skillName ?? id).join(', ')}, but no supported resume mention of those skills was detected.` : 'No directly related supported resume skill was detected.',
      marketEvidence: `${supports}. Counts describe this collected dataset and do not represent the whole job market.`,
      reason: matchedBuildsOn.length ? `Builds on detected resume mentions of ${matchedBuildsOn.map((id) => profiles.get(id)?.skillName ?? id).join(', ')}${historicalSupport ? ' and has historical posting evidence' : ' through an explicit skills relationship'}.` : 'Included because the historical dataset has at least 10 dated postings across 2 companies; direct stack complementarity is not established.',
      score,
    }]
  })
  return candidates.sort((a, b) => b.score - a.score || a.skillName.localeCompare(b.skillName))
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
