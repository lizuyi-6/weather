import type { ForecastSourceMetadata } from '../adapters/weatherAdapter'
import type {
  Mission,
  RiskPoint,
  WeatherPoint,
  WindowSelection,
} from '../domain/model'

export const MISSION_PLAN_SCHEMA_VERSION = 'weatherops-mission-plan-v1'
export const WEATHEROPS_APP_VERSION = '1.0.0'
export const WEATHEROPS_RULESET_VERSION = 'WeatherOps UAV-OPS-01 v1.0'
export const WEATHEROPS_DISCLAIMER = '气象决策辅助，不构成飞行许可或安全保证。'

export interface MissionChecklistItem {
  label: string
  checked: boolean
}

export interface MissionPlan {
  schemaVersion: typeof MISSION_PLAN_SCHEMA_VERSION
  appVersion: typeof WEATHEROPS_APP_VERSION
  rulesetVersion: typeof WEATHEROPS_RULESET_VERSION
  decision: string
  resultGeneratedAt: string
  exportedAt: string
  mission: Mission
  source: ForecastSourceMetadata
  weatherPoints: readonly WeatherPoint[]
  riskPoints: readonly RiskPoint[]
  windowSelection: WindowSelection
  checklist: readonly MissionChecklistItem[]
  abortConditions: readonly string[]
  disclaimer: typeof WEATHEROPS_DISCLAIMER
}

export interface BuildMissionPlanInput {
  decision: string
  resultGeneratedAt: string
  exportedAt: string
  mission: Mission
  source: ForecastSourceMetadata
  weatherPoints: readonly WeatherPoint[]
  riskPoints: readonly RiskPoint[]
  windowSelection: WindowSelection
  checklist: readonly MissionChecklistItem[]
}

export function buildAbortConditions(mission: Mission): readonly string[] {
  return [
    `现场持续风速达到或超过 ${mission.deviceProfile.maxWind} m/s，或阵风达到或超过 ${mission.deviceProfile.maxGust} m/s`,
    `检测到小时降水超过 ${mission.deviceProfile.precipitationLimit} mm/h`,
    `能见度下降至 ${mission.deviceProfile.visibilityMin} m 以下`,
    '气象数据中断且现场条件无法完成复核',
  ]
}

export function buildMissionPlan(input: BuildMissionPlanInput): MissionPlan {
  return {
    schemaVersion: MISSION_PLAN_SCHEMA_VERSION,
    appVersion: WEATHEROPS_APP_VERSION,
    rulesetVersion: WEATHEROPS_RULESET_VERSION,
    decision: input.decision,
    resultGeneratedAt: input.resultGeneratedAt,
    exportedAt: input.exportedAt,
    mission: input.mission,
    source: input.source,
    weatherPoints: input.weatherPoints,
    riskPoints: input.riskPoints,
    windowSelection: input.windowSelection,
    checklist: input.checklist,
    abortConditions: buildAbortConditions(input.mission),
    disclaimer: WEATHEROPS_DISCLAIMER,
  }
}
