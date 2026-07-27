import type { Mission, WeatherPoint } from '../domain/model'

export type ForecastMode = 'snapshot' | 'live'
export type ForecastFreshness = 'valid' | 'stale' | 'unavailable'

export interface ForecastCoordinates {
  latitude: number
  longitude: number
}

export interface ForecastSourceMetadata {
  mode: ForecastMode
  provider: string
  locationName: string
  coordinates: ForecastCoordinates
  requestedAt: string
  issuedAt: string
  capturedAt: string
  coverageStart: string
  coverageEnd: string
  locationTimezone: string
  freshness: ForecastFreshness
  note: string
}

export interface ForecastDataset {
  weatherPoints: readonly WeatherPoint[]
  source: ForecastSourceMetadata
}

export interface ForecastRequest {
  mission: Mission
  scenarioId?: string
}

export interface WeatherForecastAdapter {
  getForecast(request: ForecastRequest, signal?: AbortSignal): Promise<ForecastDataset>
}

export class ForecastAdapterError extends Error {
  readonly code: 'ABORTED' | 'TIMEOUT' | 'UNAVAILABLE' | 'MISMATCH'
  readonly retryable: boolean

  constructor(
    code: ForecastAdapterError['code'],
    message: string,
    retryable: boolean,
  ) {
    super(message)
    this.name = 'ForecastAdapterError'
    this.code = code
    this.retryable = retryable
  }
}

export interface ForecastRequestPolicy {
  timeoutMilliseconds: number
  maximumAttempts: number
}

const DEFAULT_REQUEST_POLICY: ForecastRequestPolicy = {
  timeoutMilliseconds: 10_000,
  maximumAttempts: 2,
}

export async function requestForecastWithPolicy(
  adapter: WeatherForecastAdapter,
  request: ForecastRequest,
  signal?: AbortSignal,
  policy: ForecastRequestPolicy = DEFAULT_REQUEST_POLICY,
): Promise<ForecastDataset> {
  const maximumAttempts = Math.max(1, Math.floor(policy.maximumAttempts))

  for (let attemptNumber = 1; attemptNumber <= maximumAttempts; attemptNumber += 1) {
    if (signal?.aborted) {
      throw new ForecastAdapterError('ABORTED', '气象请求已取消。', false)
    }

    const attemptController = new AbortController()
    const forwardAbort = () => attemptController.abort()
    signal?.addEventListener('abort', forwardAbort, { once: true })
    const timeoutId = globalThis.setTimeout(
      () => attemptController.abort(),
      policy.timeoutMilliseconds,
    )

    try {
      return await adapter.getForecast(request, attemptController.signal)
    } catch (error) {
      const wasCancelledByCaller = signal?.aborted === true
      const timedOut = attemptController.signal.aborted && !wasCancelledByCaller
      const normalizedError = timedOut
        ? new ForecastAdapterError('TIMEOUT', '气象服务响应超时。', true)
        : error instanceof ForecastAdapterError
          ? error
          : new ForecastAdapterError('UNAVAILABLE', '气象服务暂不可用。', true)
      const shouldRetry = normalizedError.retryable && attemptNumber < maximumAttempts

      if (!shouldRetry) {
        throw normalizedError
      }
    } finally {
      globalThis.clearTimeout(timeoutId)
      signal?.removeEventListener('abort', forwardAbort)
    }
  }

  throw new ForecastAdapterError('UNAVAILABLE', '气象服务暂不可用。', true)
}
