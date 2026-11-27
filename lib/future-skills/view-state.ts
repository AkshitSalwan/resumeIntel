export type FutureSkillsPageState = 'loading' | 'error' | 'empty' | 'ready'

export function getFutureSkillsPageState(input: {
  loading: boolean
  error: unknown
  data: { skills: unknown[]; monthlyDemand: unknown[] } | null | undefined
}): FutureSkillsPageState {
  if (input.loading && !input.data) return 'loading'
  if (input.error && !input.data) return 'error'
  if (!input.data) return 'loading'
  if (input.data.skills.length === 0 && input.data.monthlyDemand.length === 0) return 'empty'
  return 'ready'
}
