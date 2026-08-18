import type {
  WeatherDiagnostics,
  WeatherPoint,
  WeatherStatus,
  WindLayerPoint,
} from '../domain/model'
import { getDemoScenario } from './demoWeather'
import type {
  ForecastDataset,
  ForecastSourceMetadata,
  WeatherForecastAdapter,
} from './weatherAdapter'
import { ForecastAdapterError } from './weatherAdapter'

interface TianjiForecastRecord {
  time?: unknown
  [fieldName: string]: unknown
}

interface TianjiProxyResponse {
  provider?: unknown
  requestedAt?: unknown
  issuedAt?: unknown
  serverTime?: unknown
  coordinates?: {
    longitude?: unknown
    latitude?: unknown
  }
  resolutionMinutes?: unknown
  records?: unknown
  dataLimitations?: unknown
  message?: unknown
}

const WIND_LAYER_HEIGHTS = [10, 30, 50, 70, 100, 150] as const
// 供应商每日两次滚动起报（间隔约 12 小时）。阈值须容忍一次缺报/延迟，
// 否则上游晚于 6 小时更新时所有用户都会被误判为“数据已过期”。
const FORECAST_FRESHNESS_LIMIT_MILLISECONDS = 26 * 60 * 60 * 1_000
const EXPECTED_RESOLUTION_MINUTES = 15

function readFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function normalizeLocationName(locationName: string): string {
  return locationName.trim().replace(/\s+/g, '')
}

function createWindProfile(record: TianjiForecastRecord): WindLayerPoint[] {
  return WIND_LAYER_HEIGHTS.map((heightMeters) => ({
    heightMeters,
    speed: readFiniteNumber(record[`ws${heightMeters}m`]),
    direction: readFiniteNumber(record[`wd${heightMeters}m`]),
  }))
}

function selectConservativeWindLayer(
  windProfile: readonly WindLayerPoint[],
): WindLayerPoint | null {
  return windProfile.reduce<WindLayerPoint | null>((strongestLayer, candidateLayer) => {
    if (candidateLayer.speed === null) return strongestLayer
    if (strongestLayer?.speed !== null && strongestLayer?.speed !== undefined) {
      return candidateLayer.speed > strongestLayer.speed ? candidateLayer : strongestLayer
    }
    return candidateLayer
  }, null)
}

function deriveWeatherStatus(
  precipitation: number | null,
  diagnostics: WeatherDiagnostics,
): WeatherStatus {
  const maximumReflectivity = diagnostics.maximumReflectivityDbz
  const baseReflectivity = diagnostics.baseReflectivityDbz
  const convectiveEnergy = diagnostics.convectiveAvailablePotentialEnergy
  const strongRadarEchoIsPresent = (
    (maximumReflectivity !== null && maximumReflectivity >= 40)
    || (baseReflectivity !== null && baseReflectivity >= 40)
  )
  const organizedConvectionIsPossible = convectiveEnergy !== null
    && convectiveEnergy >= 1_500
    && maximumReflectivity !== null
    && maximumReflectivity >= 30

  if (strongRadarEchoIsPresent || organizedConvectionIsPossible) return 'thunderstorm'
  if (precipitation !== null && precipitation >= 2) return 'heavy-rain'
  if (precipitation !== null && precipitation > 0.02) return 'rain'

  const totalCloudFraction = diagnostics.totalCloudFraction
  if (totalCloudFraction !== null && totalCloudFraction >= 0.8) return 'cloudy'
  if (totalCloudFraction !== null && totalCloudFraction >= 0.3) return 'partly-cloudy'
  return 'clear'
}

function createWeatherPoint(record: TianjiForecastRecord): WeatherPoint | null {
  if (typeof record.time !== 'string' || !Number.isFinite(Date.parse(record.time))) {
    return null
  }

  const windProfile = createWindProfile(record)
  const conservativeWindLayer = selectConservativeWindLayer(windProfile)
  const precipitation = readFiniteNumber(record.tp)
  const diagnostics: WeatherDiagnostics = {
    surfacePressurePascals: readFiniteNumber(record.psz),
    qnhHectopascals: readFiniteNumber(record.qnh),
    lowCloudFraction: readFiniteNumber(record.cldl),
    middleCloudFraction: readFiniteNumber(record.cldm),
    highCloudFraction: readFiniteNumber(record.cldh),
    totalCloudFraction: readFiniteNumber(record.cldt),
    baseReflectivityDbz: readFiniteNumber(record.base_reflectivity),
    maximumReflectivityDbz: readFiniteNumber(record.max_reflectivity),
    convectiveAvailablePotentialEnergy: readFiniteNumber(record.cape),
    dustConcentrationMicrogramsPerCubicMeter: readFiniteNumber(record.dust_conc),
  }

  return {
    timestamp: record.time,
    temperature: readFiniteNumber(record.t2m),
    windSpeed: conservativeWindLayer?.speed ?? null,
    windDirection: conservativeWindLayer?.direction ?? null,
    windGust: readFiniteNumber(record.gust),
    precipitation,
    humidity: readFiniteNumber(record.rh2m),
    visibility: null,
    status: deriveWeatherStatus(precipitation, diagnostics),
    windProfile,
    diagnostics,
  }
}

function readRequiredTimestamp(value: unknown, fieldLabel: string): string {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    throw new ForecastAdapterError(
      'UNAVAILABLE',
      `中科天机响应缺少有效的${fieldLabel}。`,
      true,
    )
  }

  return value
}

function parseTianjiProxyResponse(
  responsePayload: TianjiProxyResponse,
  locationName: string,
): ForecastDataset {
  if (!Array.isArray(responsePayload.records)) {
    throw new ForecastAdapterError('UNAVAILABLE', '中科天机响应缺少预报时间序列。', true)
  }

  const weatherPoints = responsePayload.records
    .map((record) => createWeatherPoint(record as TianjiForecastRecord))
    .filter((weatherPoint): weatherPoint is WeatherPoint => weatherPoint !== null)
    .sort((leftPoint, rightPoint) => Date.parse(leftPoint.timestamp) - Date.parse(rightPoint.timestamp))

  if (weatherPoints.length < 2) {
    throw new ForecastAdapterError('UNAVAILABLE', '中科天机返回的有效预报点不足。', true)
  }

  const longitude = readFiniteNumber(responsePayload.coordinates?.longitude)
  const latitude = readFiniteNumber(responsePayload.coordinates?.latitude)
  const issuedAt = readRequiredTimestamp(responsePayload.issuedAt, '起报时间')
  const requestedAt = readRequiredTimestamp(responsePayload.requestedAt, '请求时间')
  const firstWeatherPoint = weatherPoints[0]
  const finalWeatherPoint = weatherPoints.at(-1)

  if (longitude === null || latitude === null || !firstWeatherPoint || !finalWeatherPoint) {
    throw new ForecastAdapterError('UNAVAILABLE', '中科天机响应缺少有效坐标或覆盖范围。', true)
  }

  const issuedAtMilliseconds = Date.parse(issuedAt)
  // 优先以代理服务器时钟判断数据年龄，避免用户设备时钟不准造成误杀；
  // 仅在代理未提供 serverTime 时回退到浏览器本地时钟。
  const serverTimeMilliseconds = typeof responsePayload.serverTime === 'string'
    ? Date.parse(responsePayload.serverTime)
    : Number.NaN
  const referenceTimestamp = Number.isFinite(serverTimeMilliseconds)
    ? serverTimeMilliseconds
    : Date.now()
  const sourceIsFresh = referenceTimestamp - issuedAtMilliseconds
    <= FORECAST_FRESHNESS_LIMIT_MILLISECONDS
  const coverageEndMilliseconds = Date.parse(finalWeatherPoint.timestamp)
    + EXPECTED_RESOLUTION_MINUTES * 60 * 1_000
  const source: ForecastSourceMetadata = {
    mode: 'live',
    provider: typeof responsePayload.provider === 'string'
      ? `${responsePayload.provider} · 航空气象 + 多高度风场`
      : '中科天机 · 航空气象 + 多高度风场',
    locationName,
    coordinates: { latitude, longitude },
    requestedAt,
    issuedAt,
    capturedAt: new Date().toISOString(),
    coverageStart: firstWeatherPoint.timestamp,
    coverageEnd: new Date(coverageEndMilliseconds).toISOString(),
    locationTimezone: 'Asia/Shanghai',
    freshness: sourceIsFresh ? 'valid' : 'stale',
    note: [
      '15 分钟单点数值预报；持续风采用 10–150 米高度层最大风速进行保守评估。',
      ...(Array.isArray(responsePayload.dataLimitations)
        ? responsePayload.dataLimitations.filter((item): item is string => typeof item === 'string')
        : []),
    ].join(' '),
  }

  return { weatherPoints, source }
}

export function isLiveWeatherModeRequested(searchParameters: string): boolean {
  return new URLSearchParams(searchParameters).get('weather') !== 'demo'
}

export class TianjiWeatherAdapter implements WeatherForecastAdapter {
  async getForecast(
    request: Parameters<WeatherForecastAdapter['getForecast']>[0],
    signal?: AbortSignal,
  ): Promise<ForecastDataset> {
    const scenarioId = request.scenarioId
    if (!scenarioId) {
      throw new ForecastAdapterError('MISMATCH', '实时天气请求缺少场景坐标。', false)
    }

    let scenario
    try {
      scenario = getDemoScenario(scenarioId as Parameters<typeof getDemoScenario>[0])
    } catch {
      throw new ForecastAdapterError('MISMATCH', '当前任务没有已校核的查询坐标。', false)
    }

    if (
      normalizeLocationName(request.mission.location)
      !== normalizeLocationName(scenario.source.locationName)
    ) {
      throw new ForecastAdapterError(
        'MISMATCH',
        `任务地点“${request.mission.location}”没有已校核坐标，请先完成地理编码。`,
        false,
      )
    }

    const requestUrl = new URL(
      `${import.meta.env.BASE_URL}api/weather/forecast`,
      window.location.origin,
    )
    requestUrl.searchParams.set('longitude', String(scenario.source.coordinates.longitude))
    requestUrl.searchParams.set('latitude', String(scenario.source.coordinates.latitude))
    requestUrl.searchParams.set('forecastHours', '48')
    requestUrl.searchParams.set('location', request.mission.location)

    let serviceResponse: Response
    try {
      serviceResponse = await fetch(requestUrl, {
        headers: { Accept: 'application/json' },
        signal,
      })
    } catch (error) {
      if (signal?.aborted) {
        throw new ForecastAdapterError('ABORTED', '实时气象请求已取消。', false)
      }
      throw new ForecastAdapterError(
        'UNAVAILABLE',
        error instanceof Error ? `实时气象连接失败：${error.message}` : '实时气象连接失败。',
        true,
      )
    }

    const responsePayload = await serviceResponse.json() as TianjiProxyResponse
    if (!serviceResponse.ok) {
      throw new ForecastAdapterError(
        'UNAVAILABLE',
        typeof responsePayload.message === 'string'
          ? responsePayload.message
          : `实时气象服务返回 HTTP ${serviceResponse.status}。`,
        serviceResponse.status >= 500,
      )
    }

    return parseTianjiProxyResponse(responsePayload, request.mission.location)
  }
}

export const tianjiWeatherAdapter = new TianjiWeatherAdapter()

export const tianjiWeatherTestExports = {
  createWeatherPoint,
  deriveWeatherStatus,
  parseTianjiProxyResponse,
}
