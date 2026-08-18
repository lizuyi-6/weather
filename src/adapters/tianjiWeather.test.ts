import { describe, expect, it } from 'vitest'
import {
  isLiveWeatherModeRequested,
  tianjiWeatherTestExports,
} from './tianjiWeather'

function createProxyPayload() {
  const issuedAt = new Date().toISOString()

  return {
    provider: '中科天机',
    requestedAt: issuedAt,
    issuedAt,
    coordinates: { longitude: 115.868, latitude: 39.047 },
    resolutionMinutes: 15,
    dataLimitations: ['供应商套餐未提供水平能见度。'],
    records: [
      {
        time: '2026-07-27T09:00:00+08:00',
        gust: 5.2,
        ws10m: 2.4,
        wd10m: 168,
        ws30m: 3.1,
        wd30m: 171,
        ws50m: 3.8,
        wd50m: 174,
        ws70m: 4.2,
        wd70m: 178,
        ws100m: 4.8,
        wd100m: 182,
        ws150m: 5.6,
        wd150m: 187,
        t2m: 28.5,
        rh2m: 70,
        psz: 100_730,
        qnh: 1_009,
        tp: 0,
        cldl: 0.1,
        cldm: 0.1,
        cldh: 0,
        cldt: 0.15,
        base_reflectivity: 0,
        max_reflectivity: 0,
        cape: 1_570,
        dust_conc: 0.1,
      },
      {
        time: '2026-07-27T09:15:00+08:00',
        gust: 5.4,
        ws10m: 2.6,
        wd10m: 170,
        ws30m: 3.2,
        wd30m: 172,
        ws50m: 3.9,
        wd50m: 175,
        ws70m: 4.3,
        wd70m: 179,
        ws100m: 4.9,
        wd100m: 183,
        ws150m: 5.8,
        wd150m: 188,
        t2m: 28.7,
        rh2m: 69,
        psz: 100_720,
        qnh: 1_008.8,
        tp: 0,
        cldl: 0.2,
        cldm: 0.1,
        cldh: 0,
        cldt: 0.24,
        base_reflectivity: 0,
        max_reflectivity: 0,
        cape: 1_600,
        dust_conc: 0.1,
      },
    ],
  }
}

describe('Tianji weather response normalization', () => {
  it('uses the strongest low-altitude wind layer and keeps visibility unverified', () => {
    const forecastDataset = tianjiWeatherTestExports.parseTianjiProxyResponse(
      createProxyPayload(),
      '雄安新区光伏园区',
    )
    const firstWeatherPoint = forecastDataset.weatherPoints[0]

    expect(firstWeatherPoint).toMatchObject({
      windSpeed: 5.6,
      windDirection: 187,
      windGust: 5.2,
      visibility: null,
      status: 'clear',
    })
    expect(firstWeatherPoint?.windProfile).toHaveLength(6)
    expect(forecastDataset.source).toMatchObject({
      mode: 'live',
      provider: '中科天机 · 航空气象 + 多高度风场',
      freshness: 'valid',
    })
    expect(forecastDataset.source.note).toContain('能见度')
  })

  it('tolerates one missed twice-daily upstream run before reporting stale data', () => {
    const proxyPayload = createProxyPayload()
    proxyPayload.issuedAt = new Date(Date.now() - 20 * 3_600_000).toISOString()

    const forecastDataset = tianjiWeatherTestExports.parseTianjiProxyResponse(
      proxyPayload,
      '雄安新区光伏园区',
    )

    expect(forecastDataset.source.freshness).toBe('valid')
  })

  it('marks data stale when the upstream run is older than the freshness limit', () => {
    const proxyPayload = createProxyPayload()
    proxyPayload.issuedAt = new Date(Date.now() - 30 * 3_600_000).toISOString()

    const forecastDataset = tianjiWeatherTestExports.parseTianjiProxyResponse(
      proxyPayload,
      '雄安新区光伏园区',
    )

    expect(forecastDataset.source.freshness).toBe('stale')
  })

  it('judges data age against the proxy server clock instead of the device clock', () => {
    const proxyPayload = createProxyPayload()
    proxyPayload.issuedAt = new Date(Date.now() - 20 * 3_600_000).toISOString()
    // 模拟用户设备时钟快了一天：没有 serverTime 时会被误判为过期。
    ;(proxyPayload as Record<string, unknown>).serverTime = new Date(
      Date.parse(proxyPayload.issuedAt) + 2 * 3_600_000,
    ).toISOString()

    const forecastDataset = tianjiWeatherTestExports.parseTianjiProxyResponse(
      proxyPayload,
      '雄安新区光伏园区',
    )

    expect(forecastDataset.source.freshness).toBe('valid')
  })

  it('derives thunderstorm status from a strong modeled radar echo', () => {
    const proxyPayload = createProxyPayload()
    proxyPayload.records[0]!.max_reflectivity = 46

    const forecastDataset = tianjiWeatherTestExports.parseTianjiProxyResponse(
      proxyPayload,
      '雄安新区光伏园区',
    )

    expect(forecastDataset.weatherPoints[0]?.status).toBe('thunderstorm')
  })

  it('uses live mode by default while allowing deterministic demo requests', () => {
    expect(isLiveWeatherModeRequested('')).toBe(true)
    expect(isLiveWeatherModeRequested('?weather=live')).toBe(true)
    expect(isLiveWeatherModeRequested('?weather=demo')).toBe(false)
  })
})
