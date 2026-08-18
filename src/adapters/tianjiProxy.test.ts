import { describe, expect, it, vi } from 'vitest'
import { createTianjiForecastHandler } from '../../server/tjweatherProxy.mjs'

interface CapturedServerResponse {
  response: {
    statusCode: number
    setHeader: ReturnType<typeof vi.fn>
    end: (body: string) => void
  }
  getPayload: () => Record<string, unknown>
}

function createCapturedResponse(): CapturedServerResponse {
  let responseBody = ''
  const response = {
    statusCode: 0,
    setHeader: vi.fn(),
    end: (body: string) => {
      responseBody = body
    },
  }

  return {
    response,
    getPayload: () => JSON.parse(responseBody) as Record<string, unknown>,
  }
}

function createRequest() {
  return {
    method: 'GET',
    url: '/api/weather/forecast?longitude=115.868&latitude=39.047&forecastHours=24',
  }
}

function createUpstreamResponse(requestUrl: string): Response {
  const requestSearchParameters = new URL(requestUrl).searchParams
  const isAviationRequest = requestSearchParameters.get('subscriptionId') === 'aviation-test'
  const record = isAviationRequest
    ? {
        time: '2026-07-27T09:00+08:00',
        gust: 5,
        ws10m: 2,
        wd10m: 170,
        t2m: 28,
        rh2m: 70,
        tp: 0,
      }
    : {
        time: '2026-07-27T09:00+08:00',
        ws30m: 3,
        wd30m: 175,
        ws150m: 5.5,
        wd150m: 185,
      }

  return new Response(JSON.stringify({
    code: 200,
    message: '成功',
    data: {
      units: {},
      data: [record],
      time_init: '2026-07-27T08:00+08:00',
    },
  }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('Tianji server proxy', () => {
  it('coalesces simultaneous identical requests and never returns credentials', async () => {
    const fetchImplementation = vi.fn((requestUrl: string | URL | Request) => (
      Promise.resolve(createUpstreamResponse(String(requestUrl)))
    ))
    const handler = createTianjiForecastHandler({
      environment: {
        TJWEATHER_API_KEY: 'server-only-test-key',
        TJWEATHER_AVIATION_SUBSCRIPTION_ID: 'aviation-test',
        TJWEATHER_WIND_SUBSCRIPTION_ID: 'wind-test',
        TJWEATHER_CACHE_TTL_SECONDS: '600',
      },
      fetchImplementation: fetchImplementation as typeof fetch,
    })
    const firstCapturedResponse = createCapturedResponse()
    const secondCapturedResponse = createCapturedResponse()

    await Promise.all([
      handler(createRequest() as never, firstCapturedResponse.response as never),
      handler(createRequest() as never, secondCapturedResponse.response as never),
    ])

    const responsePayloads = [
      firstCapturedResponse.getPayload(),
      secondCapturedResponse.getPayload(),
    ]
    const serializedResponses = JSON.stringify(responsePayloads)

    expect(fetchImplementation).toHaveBeenCalledTimes(2)
    expect(responsePayloads.map(({ cache }) => cache).sort()).toEqual(['coalesced', 'miss'])
    expect(responsePayloads[0]?.records).toEqual([
      expect.objectContaining({ ws10m: 2, ws30m: 3, ws150m: 5.5 }),
    ])
    expect(serializedResponses).not.toContain('server-only-test-key')
    expect(serializedResponses).not.toContain('aviation-test')
    expect(serializedResponses).not.toContain('wind-test')
  })

  it('stamps every response with the proxy server time, including cache hits', async () => {
    const fetchImplementation = vi.fn((requestUrl: string | URL | Request) => (
      Promise.resolve(createUpstreamResponse(String(requestUrl)))
    ))
    const handler = createTianjiForecastHandler({
      environment: {
        TJWEATHER_API_KEY: 'server-only-test-key',
        TJWEATHER_AVIATION_SUBSCRIPTION_ID: 'aviation-test',
        TJWEATHER_WIND_SUBSCRIPTION_ID: 'wind-test',
        TJWEATHER_CACHE_TTL_SECONDS: '600',
      },
      fetchImplementation: fetchImplementation as typeof fetch,
    })
    const firstCapturedResponse = createCapturedResponse()
    const secondCapturedResponse = createCapturedResponse()

    await handler(createRequest() as never, firstCapturedResponse.response as never)
    await handler(createRequest() as never, secondCapturedResponse.response as never)

    const firstPayload = firstCapturedResponse.getPayload()
    const secondPayload = secondCapturedResponse.getPayload()

    expect(firstPayload.cache).toBe('miss')
    expect(secondPayload.cache).toBe('hit')
    for (const payload of [firstPayload, secondPayload]) {
      expect(typeof payload.serverTime).toBe('string')
      expect(Number.isFinite(Date.parse(payload.serverTime as string))).toBe(true)
    }
  })
})
