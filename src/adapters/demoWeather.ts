import type { DeviceProfile, Mission, WeatherPoint, WeatherStatus } from '../domain/model'
import type {
  ForecastDataset,
  ForecastSourceMetadata,
  WeatherForecastAdapter,
} from './weatherAdapter'
import { ForecastAdapterError } from './weatherAdapter'

export type DemoScenarioId = 'recommended' | 'reschedule' | 'no-window'

export type DemoForecastSource = ForecastSourceMetadata

export interface DemoScenario {
  id: DemoScenarioId
  name: string
  label: string
  description: string
  expectedResult: string
  prompt: string
  mission: Mission
  weatherPoints: readonly WeatherPoint[]
  source: DemoForecastSource
}

const DEMO_DATE = '2026-07-26'
const TIMEZONE_OFFSET = '+08:00'

const standardDeviceProfile: DeviceProfile = {
  id: 'uav-standard-v1',
  name: '行业巡检标准机',
  maxWind: 8,
  maxGust: 12,
  precipitationLimit: 0.2,
  temperatureMin: -10,
  temperatureMax: 40,
  visibilityMin: 3000,
  thresholdMargin: 0.2,
}

const sensitiveDeviceProfile: DeviceProfile = {
  ...standardDeviceProfile,
  id: 'uav-sensitive-v1',
  name: '轻载精细作业机',
  maxWind: 6,
  maxGust: 9,
  visibilityMin: 5000,
}

function createDemoSource(
  locationName: string,
  latitude: number,
  longitude: number,
): DemoForecastSource {
  return {
    mode: 'snapshot',
    provider: '中科天机 API 兼容数据结构',
    locationName,
    coordinates: { latitude, longitude },
    requestedAt: '2026-07-25T20:05:00+08:00',
    issuedAt: '2026-07-25T20:00:00+08:00',
    capturedAt: '2026-07-25T20:06:00+08:00',
    coverageStart: `${DEMO_DATE}T00:00:00${TIMEZONE_OFFSET}`,
    coverageEnd: '2026-07-27T00:00:00+08:00',
    locationTimezone: 'Asia/Shanghai',
    freshness: 'valid',
    note: '当前为可复现演示快照，未伪装为实时预报。配置服务端 API 后可替换 Adapter。',
  }
}

interface HourlyWeatherValues {
  temperature: number
  windSpeed: number
  windGust: number
  precipitation: number
  humidity: number
  visibility: number
  status: WeatherStatus
}

function createTimestamp(hour: number): string {
  return `${DEMO_DATE}T${String(hour).padStart(2, '0')}:00:00${TIMEZONE_OFFSET}`
}

function createWeatherSeries(
  createHourlyValues: (hour: number) => HourlyWeatherValues,
): readonly WeatherPoint[] {
  return Array.from({ length: 24 }, (_, hour) => {
    const hourlyValues = createHourlyValues(hour)

    return {
      timestamp: createTimestamp(hour),
      temperature: hourlyValues.temperature,
      windSpeed: hourlyValues.windSpeed,
      windGust: hourlyValues.windGust,
      precipitation: hourlyValues.precipitation,
      humidity: hourlyValues.humidity,
      visibility: hourlyValues.visibility,
      status: hourlyValues.status,
    }
  })
}

const recommendedWeather = createWeatherSeries((hour) => {
  const daylightTemperature = 18 + Math.max(0, 7 - Math.abs(hour - 14))
  const morningCalm = hour >= 7 && hour <= 11
  const afternoonWind = hour >= 13 && hour <= 18
  const lateRain = hour >= 20

  return {
    temperature: daylightTemperature,
    windSpeed: morningCalm ? 3.4 + Math.abs(hour - 9) * 0.3 : afternoonWind ? 6.8 + (hour % 2) * 0.5 : 5.1,
    windGust: morningCalm ? 5.8 + Math.abs(hour - 9) * 0.35 : afternoonWind ? 10.6 + (hour % 3) * 0.5 : 8.2,
    precipitation: lateRain ? 0.45 : 0,
    humidity: lateRain ? 88 : morningCalm ? 61 : 72,
    visibility: lateRain ? 2600 : morningCalm ? 11000 : 7600,
    status: lateRain ? 'rain' : morningCalm ? 'clear' : 'partly-cloudy',
  }
})

const rescheduleWeather = createWeatherSeries((hour) => {
  const highMorningWind = hour >= 6 && hour <= 9
  const stableMiddayWindow = hour >= 10 && hour <= 14
  const eveningFog = hour >= 18

  return {
    temperature: 16 + Math.max(0, 8 - Math.abs(hour - 14)),
    windSpeed: highMorningWind ? 6.8 : stableMiddayWindow ? 3.7 + (hour - 10) * 0.2 : 5.4,
    windGust: highMorningWind ? 10.2 : stableMiddayWindow ? 5.8 + (hour - 10) * 0.25 : 8.4,
    precipitation: 0,
    humidity: eveningFog ? 92 : 66,
    visibility: eveningFog ? 3200 : stableMiddayWindow ? 9200 : 6800,
    status: eveningFog ? 'fog' : stableMiddayWindow ? 'clear' : 'cloudy',
  }
})

const noWindowWeather = createWeatherSeries((hour) => {
  const thunderstormPeriod = hour >= 12 && hour <= 15
  const heavyRainPeriod = hour >= 7 && hour <= 19

  return {
    temperature: 23 + (hour >= 10 && hour <= 17 ? 4 : 0),
    windSpeed: thunderstormPeriod ? 10.6 : hour % 3 === 0 ? 8.6 : 7.4,
    windGust: thunderstormPeriod ? 16.8 : 12.8,
    precipitation: heavyRainPeriod ? 1.8 : 0.45,
    humidity: 91,
    visibility: heavyRainPeriod ? 1800 : 2800,
    status: thunderstormPeriod ? 'thunderstorm' : heavyRainPeriod ? 'heavy-rain' : 'rain',
  }
})

export const demoScenarios: readonly DemoScenario[] = [
  {
    id: 'recommended',
    name: '正常执行',
    label: '01 / 推荐窗口',
    description: '晨间风况稳定，自动选择连续低风险窗口。',
    expectedResult: '推荐执行',
    prompt: '明天上午在雄安新区光伏园区执行无人机组件巡检，任务约 40 分钟，使用行业巡检标准机，最大风速 8m/s。',
    mission: {
      location: '雄安新区光伏园区',
      desiredStart: `${DEMO_DATE}T09:00:00${TIMEZONE_OFFSET}`,
      operationDurationMinutes: 40,
      bufferBeforeMinutes: 10,
      bufferAfterMinutes: 10,
      taskType: '光伏组件巡检',
      deviceProfile: standardDeviceProfile,
    },
    weatherPoints: recommendedWeather,
    source: createDemoSource('雄安新区光伏园区', 39.047, 115.868),
  },
  {
    id: 'reschedule',
    name: '自动改期',
    label: '02 / 避开阵风',
    description: '原定时段阵风偏高，寻找更晚的稳定窗口。',
    expectedResult: '建议改期',
    prompt: '明天 8 点在张家口山地风场进行叶片复检，连续作业 60 分钟，轻载设备最大风速 6m/s，需预留返航缓冲。',
    mission: {
      location: '张家口山地风场',
      desiredStart: `${DEMO_DATE}T08:00:00${TIMEZONE_OFFSET}`,
      operationDurationMinutes: 60,
      bufferBeforeMinutes: 10,
      bufferAfterMinutes: 15,
      taskType: '风机叶片复检',
      deviceProfile: sensitiveDeviceProfile,
    },
    weatherPoints: rescheduleWeather,
    source: createDemoSource('张家口山地风场', 40.768, 114.886),
  },
  {
    id: 'no-window',
    name: '禁止执行',
    label: '03 / 无可用窗口',
    description: '降水、阵风与低能见度持续触发硬限制。',
    expectedResult: '不建议执行',
    prompt: '明天在白洋淀河道执行汛后应急巡查，任务 30 分钟，要求无降水、能见度至少 3km，并预留 10 分钟返航时间。',
    mission: {
      location: '白洋淀河道巡查段',
      desiredStart: `${DEMO_DATE}T09:00:00${TIMEZONE_OFFSET}`,
      operationDurationMinutes: 30,
      bufferBeforeMinutes: 10,
      bufferAfterMinutes: 10,
      taskType: '汛后河道巡查',
      deviceProfile: {
        ...standardDeviceProfile,
        id: 'uav-emergency-v1',
        name: '应急巡查机',
        precipitationLimit: 0,
      },
    },
    weatherPoints: noWindowWeather,
    source: createDemoSource('白洋淀河道巡查段', 38.917, 115.933),
  },
]

export function getDemoScenario(scenarioId: DemoScenarioId): DemoScenario {
  const scenario = demoScenarios.find((candidateScenario) => candidateScenario.id === scenarioId)

  if (!scenario) {
    throw new Error(`Unknown WeatherOps demo scenario: ${scenarioId}`)
  }

  return scenario
}

export async function loadDemoScenario(
  scenarioId: DemoScenarioId,
  signal?: AbortSignal,
): Promise<DemoScenario> {
  if (signal?.aborted) {
    throw new ForecastAdapterError('ABORTED', '气象请求已取消。', false)
  }

  await new Promise<void>((resolve, reject) => {
    const handleAbort = () => {
      globalThis.clearTimeout(timeoutId)
      reject(new ForecastAdapterError('ABORTED', '气象请求已取消。', false))
    }
    const timeoutId = globalThis.setTimeout(() => {
      signal?.removeEventListener('abort', handleAbort)
      resolve()
    }, 650)

    signal?.addEventListener('abort', handleAbort, { once: true })
  })

  return getDemoScenario(scenarioId)
}

function normalizeLocationName(locationName: string): string {
  return locationName.trim().replace(/\s+/g, '')
}

export function validateMissionAgainstDemoScenario(
  mission: Mission,
  scenario: DemoScenario,
): readonly string[] {
  const validationMessages: string[] = []
  const desiredStartMilliseconds = Date.parse(mission.desiredStart)
  const coverageStartMilliseconds = Date.parse(scenario.source.coverageStart)
  const coverageEndMilliseconds = Date.parse(scenario.source.coverageEnd)

  if (normalizeLocationName(mission.location) !== normalizeLocationName(scenario.source.locationName)) {
    validationMessages.push(
      `演示快照绑定地点为“${scenario.source.locationName}”，不能用于“${mission.location || '未填写地点'}”的正式分析。`,
    )
  }

  if (
    !Number.isFinite(desiredStartMilliseconds)
    || desiredStartMilliseconds < coverageStartMilliseconds
    || desiredStartMilliseconds >= coverageEndMilliseconds
  ) {
    validationMessages.push('期望时间不在当前演示快照的有效覆盖范围内。')
  }

  return validationMessages
}

export class DemoWeatherAdapter implements WeatherForecastAdapter {
  async getForecast(
    request: { mission: Mission; scenarioId?: string },
    signal?: AbortSignal,
  ): Promise<ForecastDataset> {
    const scenarioId = request.scenarioId as DemoScenarioId | undefined
    if (!scenarioId) {
      throw new ForecastAdapterError('UNAVAILABLE', '缺少演示场景标识。', false)
    }

    const scenario = getDemoScenario(scenarioId)
    const validationMessages = validateMissionAgainstDemoScenario(request.mission, scenario)
    if (validationMessages.length > 0) {
      throw new ForecastAdapterError('MISMATCH', validationMessages.join(' '), false)
    }

    const loadedScenario = await loadDemoScenario(scenarioId, signal)
    return {
      weatherPoints: loadedScenario.weatherPoints,
      source: loadedScenario.source,
    }
  }
}

export const demoWeatherAdapter = new DemoWeatherAdapter()
