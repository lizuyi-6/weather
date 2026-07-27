import { describe, expect, it } from 'vitest'
import { getDemoScenario } from '../adapters/demoWeather'
import { evaluateRiskPoints } from '../domain/riskEngine'
import { searchOperationWindows } from '../domain/windowSearch'
import {
  buildMissionPlan,
  MISSION_PLAN_SCHEMA_VERSION,
  WEATHEROPS_DISCLAIMER,
} from './missionPlan'

describe('buildMissionPlan', () => {
  it('creates a versioned and traceable structured mission plan', () => {
    const scenario = getDemoScenario('recommended')
    const riskPoints = evaluateRiskPoints(scenario.weatherPoints, scenario.mission.deviceProfile)
    const windowSelection = searchOperationWindows(scenario.weatherPoints, scenario.mission)

    const missionPlan = buildMissionPlan({
      decision: '推荐执行',
      resultGeneratedAt: '2026-07-25T22:00:00.000Z',
      exportedAt: '2026-07-25T22:01:00.000Z',
      mission: scenario.mission,
      source: scenario.source,
      weatherPoints: scenario.weatherPoints,
      riskPoints,
      windowSelection,
      checklist: [{ label: '已核对现场风况', checked: true }],
    })

    expect(missionPlan.schemaVersion).toBe(MISSION_PLAN_SCHEMA_VERSION)
    expect(missionPlan.source.locationName).toBe(scenario.mission.location)
    expect(missionPlan.weatherPoints).toHaveLength(24)
    expect(missionPlan.checklist).toEqual([{ label: '已核对现场风况', checked: true }])
    expect(missionPlan.abortConditions).toEqual(expect.arrayContaining([
      expect.stringContaining('持续风速达到或超过'),
      expect.stringContaining(`${scenario.mission.deviceProfile.precipitationLimit} mm/h`),
    ]))
    expect(missionPlan.disclaimer).toBe(WEATHEROPS_DISCLAIMER)
  })
})
