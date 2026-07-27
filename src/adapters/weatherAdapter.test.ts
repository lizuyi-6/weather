import { describe, expect, it, vi } from 'vitest'
import { getDemoScenario } from './demoWeather'
import type { ForecastDataset, WeatherForecastAdapter } from './weatherAdapter'
import { ForecastAdapterError, requestForecastWithPolicy } from './weatherAdapter'

function createDataset(): ForecastDataset {
  const scenario = getDemoScenario('recommended')
  return {
    weatherPoints: scenario.weatherPoints,
    source: scenario.source,
  }
}

describe('requestForecastWithPolicy', () => {
  it('retries one transient provider failure and returns the second response', async () => {
    const getForecast = vi.fn<WeatherForecastAdapter['getForecast']>()
      .mockRejectedValueOnce(new ForecastAdapterError('UNAVAILABLE', 'temporary', true))
      .mockResolvedValueOnce(createDataset())
    const adapter: WeatherForecastAdapter = { getForecast }
    const mission = getDemoScenario('recommended').mission

    const result = await requestForecastWithPolicy(
      adapter,
      { mission },
      undefined,
      { timeoutMilliseconds: 100, maximumAttempts: 2 },
    )

    expect(result.source.locationName).toBe(mission.location)
    expect(getForecast).toHaveBeenCalledTimes(2)
  })

  it('does not retry a non-retryable location mismatch', async () => {
    const getForecast = vi.fn<WeatherForecastAdapter['getForecast']>()
      .mockRejectedValue(new ForecastAdapterError('MISMATCH', 'location mismatch', false))
    const adapter: WeatherForecastAdapter = { getForecast }

    await expect(requestForecastWithPolicy(
      adapter,
      { mission: getDemoScenario('recommended').mission },
      undefined,
      { timeoutMilliseconds: 100, maximumAttempts: 2 },
    )).rejects.toMatchObject({ code: 'MISMATCH' })
    expect(getForecast).toHaveBeenCalledTimes(1)
  })

  it('converts an attempt timeout into a retryable timeout error', async () => {
    const adapter: WeatherForecastAdapter = {
      getForecast: (_request, signal) => new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          reject(new ForecastAdapterError('ABORTED', 'aborted', false))
        }, { once: true })
      }),
    }

    await expect(requestForecastWithPolicy(
      adapter,
      { mission: getDemoScenario('recommended').mission },
      undefined,
      { timeoutMilliseconds: 5, maximumAttempts: 1 },
    )).rejects.toMatchObject({ code: 'TIMEOUT', retryable: true })
  })
})
