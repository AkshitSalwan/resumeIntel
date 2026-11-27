export type ExploratorySkillClassification = 'rapidly-growing' | 'emerging' | 'established' | 'declining' | 'insufficient-data'

export type ExploratorySkillSignal = {
  classification: ExploratorySkillClassification
  totalPostings: number
  companyCount: number
  sourceCount: number
  persistentPeriods: number
}

/** A conservative display floor for exploratory labels, not a validation threshold. */
export function getDisplayClassification(skill: ExploratorySkillSignal): ExploratorySkillClassification {
  if (skill.totalPostings < 30 || skill.companyCount < 3 || skill.sourceCount < 2 || skill.persistentPeriods < 6) {
    return 'insufficient-data'
  }
  return skill.classification
}
