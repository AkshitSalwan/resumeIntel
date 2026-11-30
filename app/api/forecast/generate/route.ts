import { NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/auth'
import { forecastReadiness } from '@/lib/forecast/readiness'
import { getForecastAvailability, getForecastInferenceProvider, runForecastProvider } from '@/lib/forecast/provider'
import { isValidSkillId } from '@/lib/forecast/validation'
import { FutureSkillsArtifactError, readFutureSkillsArtifacts } from '@/lib/future-skills/data'

export const runtime = 'nodejs'
export const maxDuration = 10

export async function POST(request: Request) {
  const auth = await getAuthenticatedUser()
  if (!auth.user) return NextResponse.json({ error: auth.error === 'not_configured' ? 'Authentication is not configured.' : 'Sign in to generate a forecast.' }, { status: auth.error === 'not_configured' ? 503 : 401 })
  if (!request.headers.get('content-type')?.toLowerCase().includes('application/json')) {
    return NextResponse.json({ error: 'A JSON request body is required.' }, { status: 415 })
  }
  const contentLength = Number(request.headers.get('content-length') ?? 0)
  if (contentLength > 1024) return NextResponse.json({ error: 'The request body is too large.' }, { status: 413 })
  const rawBody = await request.text().catch(() => '')
  if (new TextEncoder().encode(rawBody).byteLength > 1024) return NextResponse.json({ error: 'The request body is too large.' }, { status: 413 })
  let body: { skillId?: unknown; horizonYears?: unknown } | null
  try {
    body = JSON.parse(rawBody || 'null') as typeof body
  } catch {
    return NextResponse.json({ error: 'The JSON request body is invalid.' }, { status: 400 })
  }
  const horizonYears = body?.horizonYears
  if (!body || typeof body.skillId !== 'string' || !isValidSkillId(body.skillId) || typeof horizonYears !== 'number' || !new Set([1, 3, 5]).has(horizonYears)) {
    return NextResponse.json({ error: 'A supported skillId and horizonYears (1, 3, or 5) are required.' }, { status: 400 })
  }
  const readiness = await forecastReadiness()
  const availability = getForecastAvailability(
    String(readiness.readiness?.status ?? 'unavailable'),
    undefined,
    undefined,
    String(readiness.forecastSupport?.status ?? 'blocked'),
    Array.isArray(readiness.forecastSupport?.supported_horizons_months)
      ? readiness.forecastSupport.supported_horizons_months.filter((value): value is number => typeof value === 'number')
      : [],
  )
  if (availability.status === 'disabled') {
    return NextResponse.json({
      error: 'forecast_unavailable',
      code: 'FORECAST_MODEL_DISABLED',
      message: 'Model forecasts are disabled. Historical observations remain available separately.',
    }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } })
  }
  if (availability.status === 'insufficient_data') {
    return NextResponse.json({
      error: 'forecast_unavailable',
      code: 'FORECAST_INSUFFICIENT_DATA',
      message: readiness.message,
    }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } })
  }
  const provider = getForecastInferenceProvider()
  if (availability.status === 'provider_unavailable' || !provider) {
    return NextResponse.json({
      error: 'forecast_unavailable',
      code: 'FORECAST_PROVIDER_UNAVAILABLE',
      message: 'No validated forecast inference provider is configured.',
    }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } })
  }
  const forecastRequest = { skillId: body.skillId, horizonMonths: horizonYears * 12 }
  const supportedHorizons = Array.isArray(readiness.forecastSupport?.supported_horizons_months)
    ? readiness.forecastSupport.supported_horizons_months : []
  if (!supportedHorizons.includes(forecastRequest.horizonMonths)) {
    return NextResponse.json({ error: 'forecast_unavailable', code: 'FORECAST_HORIZON_UNSUPPORTED', message: 'The requested horizon is not supported by the validated data.' }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } })
  }
  try {
    const artifacts = await readFutureSkillsArtifacts()
    if (!artifacts.skills.some((skill) => skill.skillId === forecastRequest.skillId)) {
      return NextResponse.json({ error: 'Unknown skillId.' }, { status: 400 })
    }
  } catch (error) {
    if (error instanceof FutureSkillsArtifactError) {
      return NextResponse.json({
        error: 'Forecast input data is unavailable because a required dataset artifact is missing.',
        code: error.code,
        missingPath: error.missingPath,
      }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } })
    }
    return NextResponse.json({ error: 'Forecast input data is temporarily unavailable.' }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } })
  }
  const outcome = await runForecastProvider(provider, forecastRequest)
  if (outcome.ok) return NextResponse.json({ forecast: outcome.forecast }, { headers: { 'Cache-Control': 'private, no-store' } })
  if (outcome.reason === 'invalid_result') return NextResponse.json({ error: 'The forecast provider returned an invalid result.' }, { status: 502, headers: { 'Cache-Control': 'private, no-store' } })
  if (outcome.reason === 'timeout') return NextResponse.json({ error: 'Forecast generation timed out.' }, { status: 504, headers: { 'Cache-Control': 'private, no-store' } })
  console.error('Forecast provider request failed')
  return NextResponse.json({ error: 'Forecast generation is temporarily unavailable.' }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } })
}
