export type ForecastGenerationRequest = {
  horizonMonths: number
  skillId: string
}

export type ForecastGenerationResult = {
  skillId: string
  horizonMonths: number
  modelId: string
  uncertaintyMethod: string
  values: Array<{ period: string; demandShare: number }>
}

export type ForecastInferenceProvider = {
  providerId: string
  generate(request: ForecastGenerationRequest, signal: AbortSignal): Promise<ForecastGenerationResult>
}

/** Register a validated inference provider here only after model and readiness gates pass. */
export function getForecastInferenceProvider(): ForecastInferenceProvider | null {
  return null
}

export type ForecastAvailability = {
  featureEnabled: boolean
  providerAvailable: boolean
  status: 'disabled' | 'insufficient_data' | 'provider_unavailable' | 'available'
}

export function getForecastAvailability(
  readinessStatus: string,
  featureEnabled = process.env.FUTURE_SKILLS_MODEL_ENABLED === 'true',
  provider: ForecastInferenceProvider | null = getForecastInferenceProvider(),
  forecastSupportStatus = 'blocked',
  supportedHorizonsMonths: number[] = [],
): ForecastAvailability {
  if (!featureEnabled) return { featureEnabled: false, providerAvailable: provider !== null, status: 'disabled' }
  const hasSupportedHorizon = supportedHorizonsMonths.some((horizon) => [12, 36, 60].includes(horizon))
  if (readinessStatus !== 'ready_for_backtesting' || forecastSupportStatus !== 'validated' || !hasSupportedHorizon) {
    return { featureEnabled: true, providerAvailable: provider !== null, status: 'insufficient_data' }
  }
  if (!provider) return { featureEnabled: true, providerAvailable: false, status: 'provider_unavailable' }
  return { featureEnabled: true, providerAvailable: true, status: 'available' }
}

export function validateForecastResult(
  value: ForecastGenerationResult,
  request: ForecastGenerationRequest,
): ForecastGenerationResult | null {
  if (!value || value.skillId !== request.skillId || value.horizonMonths !== request.horizonMonths) return null
  if (!/^[a-zA-Z0-9._-]{1,100}$/.test(value.modelId) || typeof value.uncertaintyMethod !== 'string' || value.uncertaintyMethod.length > 240) return null
  if (!value.uncertaintyMethod.trim() || !Array.isArray(value.values) || value.values.length !== request.horizonMonths || value.values.length > 60) return null
  const periods = new Set<string>()
  let previousMonth = -1
  for (const point of value.values) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(point.period) || periods.has(point.period)) return null
    if (typeof point.demandShare !== 'number' || !Number.isFinite(point.demandShare) || point.demandShare < 0 || point.demandShare > 1) return null
    periods.add(point.period)
    const month = Number(point.period.slice(0, 4)) * 12 + Number(point.period.slice(5, 7))
    if (month !== previousMonth + 1 && previousMonth !== -1) return null
    previousMonth = month
  }
  return {
    skillId: value.skillId,
    horizonMonths: value.horizonMonths,
    modelId: value.modelId,
    uncertaintyMethod: value.uncertaintyMethod.trim(),
    values: value.values.map(({ period, demandShare }) => ({ period, demandShare })),
  }
}

export type ForecastProviderRun =
  | { ok: true; forecast: ForecastGenerationResult }
  | { ok: false; reason: 'timeout' | 'provider_error' | 'invalid_result' }

export async function runForecastProvider(
  provider: ForecastInferenceProvider,
  request: ForecastGenerationRequest,
  timeoutMs = 8000,
): Promise<ForecastProviderRun> {
  const controller = new AbortController()
  let timedOut = false
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    const generated = await Promise.race([
      provider.generate(request, controller.signal),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => {
          timedOut = true
          controller.abort()
          reject(new Error('Forecast request timeout.'))
        }, timeoutMs)
      }),
    ])
    const forecast = validateForecastResult(generated, request)
    return forecast ? { ok: true, forecast } : { ok: false, reason: 'invalid_result' }
  } catch {
    return { ok: false, reason: timedOut ? 'timeout' : 'provider_error' }
  } finally {
    if (timeout) clearTimeout(timeout)
  }
}
