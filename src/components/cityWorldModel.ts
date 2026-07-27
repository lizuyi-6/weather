import type { DemoScenarioId } from '../adapters/demoWeather'

export type CityViewLevel = 'city' | 'district' | 'site' | 'corridor' | 'weather'
export type WorldVectorTuple = readonly [number, number, number]

export interface CityDistrictDefinition {
  scenarioId: DemoScenarioId
  districtName: string
  districtCode: string
  siteLabel: string
  position: WorldVectorTuple
  staticViewBox: string
  staticSiteViewBox: string
}

export interface CityCameraDefinition {
  position: WorldVectorTuple
  target: WorldVectorTuple
  minimumDistance: number
  maximumDistance: number
}

export const SYNTHETIC_CITY_NAME = '冀中低空运营示范城'
export const SYNTHETIC_CITY_DISCLAIMER = '合成无缝城市示意（非真实城市、非真实相对位置）'

export const CITY_DISTRICTS: readonly CityDistrictDefinition[] = [
  {
    scenarioId: 'recommended',
    districtName: '能源智造西区',
    districtCode: 'ENERGY WEST / D-01',
    siteLabel: '光伏巡检作业场',
    position: [-176, 0.28, 78],
    staticViewBox: '54 205 385 276',
    staticSiteViewBox: '86 260 270 196',
  },
  {
    scenarioId: 'reschedule',
    districtName: '山地能源北区',
    districtCode: 'RIDGE NORTH / D-02',
    siteLabel: '风机复检作业场',
    position: [152, 0.28, -98],
    staticViewBox: '500 55 405 300',
    staticSiteViewBox: '585 115 285 218',
  },
  {
    scenarioId: 'no-window',
    districtName: '水域生态东区',
    districtCode: 'WETLAND EAST / D-03',
    siteLabel: '河道应急巡查场',
    position: [160, 0.28, 104],
    staticViewBox: '520 258 410 265',
    staticSiteViewBox: '610 318 285 185',
  },
]

export const CITY_WORLD_SIZE = {
  width: 600,
  depth: 440,
} as const

export function getCityDistrict(scenarioId: DemoScenarioId): CityDistrictDefinition {
  const district = CITY_DISTRICTS.find((candidateDistrict) => (
    candidateDistrict.scenarioId === scenarioId
  ))

  if (!district) {
    throw new Error(`Unknown synthetic city district: ${scenarioId}`)
  }

  return district
}

export function getCityCameraDefinition(
  viewLevel: CityViewLevel,
  scenarioId: DemoScenarioId,
): CityCameraDefinition {
  const activeDistrict = getCityDistrict(scenarioId)
  const [districtPositionX, districtPositionY, districtPositionZ] = activeDistrict.position

  if (viewLevel === 'city') {
    return {
      position: [246, 194, 266],
      target: [-6, 8, -12],
      minimumDistance: 112,
      maximumDistance: 760,
    }
  }

  if (viewLevel === 'district') {
    return {
      position: [districtPositionX + 124, districtPositionY + 72, districtPositionZ + 116],
      target: [districtPositionX, districtPositionY + 7, districtPositionZ],
      minimumDistance: 46,
      maximumDistance: 330,
    }
  }

  if (viewLevel === 'site') {
    return {
      position: [districtPositionX + 64, districtPositionY + 34, districtPositionZ + 66],
      target: [districtPositionX, districtPositionY + 5, districtPositionZ],
      minimumDistance: 18,
      maximumDistance: 180,
    }
  }

  if (viewLevel === 'corridor') {
    return {
      position: [districtPositionX + 24, districtPositionY + 16, districtPositionZ + 46],
      target: [districtPositionX, districtPositionY + 8, districtPositionZ - 3],
      minimumDistance: 13,
      maximumDistance: 150,
    }
  }

  return {
    position: [-312, 168, 264],
    target: [districtPositionX * 0.24, 24, districtPositionZ * 0.24],
    minimumDistance: 95,
    maximumDistance: 650,
  }
}

export function getStaticCityViewBox(
  viewLevel: CityViewLevel,
  scenarioId: DemoScenarioId,
): string {
  if (viewLevel === 'city' || viewLevel === 'weather') return '0 0 960 540'

  const activeDistrict = getCityDistrict(scenarioId)
  return viewLevel === 'district'
    ? activeDistrict.staticViewBox
    : activeDistrict.staticSiteViewBox
}
