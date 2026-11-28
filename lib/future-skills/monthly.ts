export type MonthlyPostingVolume = {
  period: string
  eligiblePostings: number | null
}

export function summarizeMonthlyPostingVolume(
  observations: { period: string; eligiblePostings: number }[],
): MonthlyPostingVolume[] {
  const postingsByPeriod = new Map<string, Set<number>>()
  for (const observation of observations) {
    const values = postingsByPeriod.get(observation.period) ?? new Set<number>()
    values.add(observation.eligiblePostings)
    postingsByPeriod.set(observation.period, values)
  }
  return [...postingsByPeriod]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([period, values]) => ({
      period,
      eligiblePostings: values.size === 1 ? values.values().next().value ?? null : null,
    }))
}
