const TIANJI_API_URL = 'https://api.tjweather.com/v2'
const DEFAULT_CACHE_TTL_SECONDS = 600
const MAXIMUM_FORECAST_HOURS = 240
const UPSTREAM_TIMEOUT_MILLISECONDS = 12_000

const AVIATION_FIELDS = [
  'gust',
  'ws10m',
  'wd10m',
  'ws100m',
  'wd100m',
  't2m',
  'rh2m',
  'psz',
  'qnh',
  'tp',
  'cldl',
  'cldm',
  'cldh',
  'cldt',
  'base_reflectivity',
  'max_reflectivity',
  'cape',
  'dust_conc',
  'prei',
  'pres',
]

const WIND_FIELDS = [
  'ws30m',
  'wd30m',
  'ws50m',
  'wd50m',
  'ws70m',
  'wd70m',
  'ws100m',
  'wd100m',
  'ws150m',
  'wd150m',
]

function writeJsonResponse(response, statusCode, payload) {
  response.statusCode = statusCode
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'private, max-age=60')
  response.end(JSON.stringify(payload))
}

function readFiniteQueryNumber(searchParameters, parameterName) {
  const rawValue = searchParameters.get(parameterName)
  if (!rawValue) return null

  const numericValue = Number(rawValue)
  return Number.isFinite(numericValue) ? numericValue : null
}

function readConfiguration(environment) {
  const cacheTtlSeconds = Number(environment.TJWEATHER_CACHE_TTL_SECONDS)

  return {
    apiKey: environment.TJWEATHER_API_KEY?.trim() ?? '',
    aviationSubscriptionId:
      environment.TJWEATHER_AVIATION_SUBSCRIPTION_ID?.trim() ?? '',
    windSubscriptionId:
      environment.TJWEATHER_WIND_SUBSCRIPTION_ID?.trim() ?? '',
    cacheTtlMilliseconds: (
      Number.isFinite(cacheTtlSeconds) && cacheTtlSeconds > 0
        ? cacheTtlSeconds
        : DEFAULT_CACHE_TTL_SECONDS
    ) * 1_000,
  }
}

function assertConfigurationIsComplete(configuration) {
  const missingVariableNames = []

  if (!configuration.apiKey) missingVariableNames.push('TJWEATHER_API_KEY')
  if (!configuration.aviationSubscriptionId) {
    missingVariableNames.push('TJWEATHER_AVIATION_SUBSCRIPTION_ID')
  }
  if (!configuration.windSubscriptionId) {
    missingVariableNames.push('TJWEATHER_WIND_SUBSCRIPTION_ID')
  }

  if (missingVariableNames.length > 0) {
    const configurationError = new Error(
      `天气代理缺少服务器环境变量：${missingVariableNames.join(', ')}`,
    )
    configurationError.statusCode = 503
    throw configurationError
  }
}

function createUpstreamUrl({
  apiKey,
  subscriptionId,
  fields,
  longitude,
  latitude,
  forecastDays,
}) {
  const searchParameters = new URLSearchParams({
    fields: fields.join(','),
    loc: `${longitude},${latitude}`,
    fcst_days: String(forecastDays),
    fcst_hours: '0',
    tz: '8',
    t_res: '15min',
    key: apiKey,
    subscriptionId,
  })

  return `${TIANJI_API_URL}?${searchParameters.toString()}`
}

async function requestUpstreamDataset(requestUrl, fetchImplementation) {
  const requestController = new AbortController()
  const timeoutIdentifier = setTimeout(
    () => requestController.abort(),
    UPSTREAM_TIMEOUT_MILLISECONDS,
  )

  try {
    const upstreamResponse = await fetchImplementation(requestUrl, {
      headers: { Accept: 'application/json' },
      signal: requestController.signal,
    })

    if (!upstreamResponse.ok) {
      const upstreamError = new Error(`气象供应商返回 HTTP ${upstreamResponse.status}`)
      upstreamError.statusCode = 502
      throw upstreamError
    }

    const responsePayload = await upstreamResponse.json()

    if (
      responsePayload?.code !== 200
      || !responsePayload.data
      || !Array.isArray(responsePayload.data.data)
    ) {
      const upstreamError = new Error(
        `气象供应商拒绝请求：${responsePayload?.message ?? '响应格式无效'}`,
      )
      upstreamError.statusCode = 502
      throw upstreamError
    }

    return responsePayload.data
  } catch (error) {
    if (requestController.signal.aborted) {
      const timeoutError = new Error('气象供应商响应超时')
      timeoutError.statusCode = 504
      throw timeoutError
    }

    throw error
  } finally {
    clearTimeout(timeoutIdentifier)
  }
}

function mergeForecastRecords(aviationRecords, windRecords) {
  const windRecordsByTimestamp = new Map(
    windRecords
      .filter((windRecord) => typeof windRecord?.time === 'string')
      .map((windRecord) => [windRecord.time, windRecord]),
  )

  return aviationRecords
    .filter((aviationRecord) => typeof aviationRecord?.time === 'string')
    .map((aviationRecord) => ({
      ...aviationRecord,
      ...(windRecordsByTimestamp.get(aviationRecord.time) ?? {}),
      time: aviationRecord.time,
    }))
    .sort((leftRecord, rightRecord) => (
      Date.parse(leftRecord.time) - Date.parse(rightRecord.time)
    ))
}

function createCacheKey(longitude, latitude, forecastHours) {
  return `${longitude.toFixed(4)}:${latitude.toFixed(4)}:${forecastHours}`
}

async function loadForecastPayload({
  configuration,
  fetchImplementation,
  longitude,
  latitude,
  forecastHours,
}) {
  const forecastDays = Math.max(1, Math.ceil(forecastHours / 24))
  const aviationRequestUrl = createUpstreamUrl({
    apiKey: configuration.apiKey,
    subscriptionId: configuration.aviationSubscriptionId,
    fields: AVIATION_FIELDS,
    longitude,
    latitude,
    forecastDays,
  })
  const windRequestUrl = createUpstreamUrl({
    apiKey: configuration.apiKey,
    subscriptionId: configuration.windSubscriptionId,
    fields: WIND_FIELDS,
    longitude,
    latitude,
    forecastDays,
  })
  const [aviationDataset, windDataset] = await Promise.all([
    requestUpstreamDataset(aviationRequestUrl, fetchImplementation),
    requestUpstreamDataset(windRequestUrl, fetchImplementation),
  ])
  const mergedRecords = mergeForecastRecords(
    aviationDataset.data,
    windDataset.data,
  )

  if (mergedRecords.length === 0) {
    const emptyDatasetError = new Error('气象供应商未返回可用时间点')
    emptyDatasetError.statusCode = 502
    throw emptyDatasetError
  }

  return {
    provider: '中科天机',
    requestedAt: new Date().toISOString(),
    issuedAt: aviationDataset.time_init,
    coordinates: { longitude, latitude },
    resolutionMinutes: 15,
    records: mergedRecords,
    units: {
      ...aviationDataset.units,
      ...windDataset.units,
    },
    dataLimitations: [
      '供应商套餐未提供水平能见度，能见度安全项保持未核验。',
      '数据每日两次滚动更新，不等同于现场分钟级实况。',
    ],
  }
}

export function createTianjiForecastHandler({
  environment = process.env,
  fetchImplementation = globalThis.fetch,
} = {}) {
  const responseCache = new Map()
  const inFlightRequests = new Map()

  return async function handleTianjiForecast(request, response, next) {
    const requestUrl = new URL(request.url ?? '/', 'http://weatherops.local')

    if (!requestUrl.pathname.endsWith('/api/weather/forecast')) {
      next?.()
      return
    }

    if (request.method !== 'GET') {
      writeJsonResponse(response, 405, {
        code: 'METHOD_NOT_ALLOWED',
        message: '天气接口仅支持 GET 请求。',
      })
      return
    }

    const longitude = readFiniteQueryNumber(requestUrl.searchParams, 'longitude')
    const latitude = readFiniteQueryNumber(requestUrl.searchParams, 'latitude')
    const requestedForecastHours = readFiniteQueryNumber(
      requestUrl.searchParams,
      'forecastHours',
    )
    const forecastHours = Math.min(
      MAXIMUM_FORECAST_HOURS,
      Math.max(24, Math.round(requestedForecastHours ?? 48)),
    )

    if (
      longitude === null
      || longitude < 50.5
      || longitude > 149.5
      || latitude === null
      || latitude < 0.05
      || latitude > 69.95
    ) {
      writeJsonResponse(response, 400, {
        code: 'INVALID_COORDINATES',
        message: '请提供中国区域范围内有效的经纬度。',
      })
      return
    }

    try {
      const configuration = readConfiguration(environment)
      assertConfigurationIsComplete(configuration)
      const cacheKey = createCacheKey(longitude, latitude, forecastHours)
      const cachedResponse = responseCache.get(cacheKey)
      const currentTimestamp = Date.now()

      if (cachedResponse && cachedResponse.expiresAt > currentTimestamp) {
        writeJsonResponse(response, 200, {
          ...cachedResponse.payload,
          serverTime: new Date(currentTimestamp).toISOString(),
          cache: 'hit',
        })
        return
      }

      const existingRequest = inFlightRequests.get(cacheKey)
      const forecastRequest = existingRequest ?? loadForecastPayload({
        configuration,
        fetchImplementation,
        longitude,
        latitude,
        forecastHours,
      })

      if (!existingRequest) {
        inFlightRequests.set(cacheKey, forecastRequest)
      }

      try {
        const payload = await forecastRequest
        responseCache.set(cacheKey, {
          expiresAt: currentTimestamp + configuration.cacheTtlMilliseconds,
          payload,
        })
        writeJsonResponse(response, 200, {
          ...payload,
          serverTime: new Date().toISOString(),
          cache: existingRequest ? 'coalesced' : 'miss',
        })
      } finally {
        if (!existingRequest) {
          inFlightRequests.delete(cacheKey)
        }
      }
    } catch (error) {
      const statusCode = Number.isInteger(error?.statusCode)
        ? error.statusCode
        : 500
      writeJsonResponse(response, statusCode, {
        code: statusCode === 500 ? 'WEATHER_PROXY_ERROR' : 'UPSTREAM_WEATHER_ERROR',
        message: error instanceof Error ? error.message : '天气服务暂不可用。',
      })
    }
  }
}
