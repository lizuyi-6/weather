import { describe, expect, it } from 'vitest'
import {
  demoScenarios,
  getDemoScenario,
  validateMissionAgainstDemoScenario,
} from './demoWeather'
import { searchOperationWindows } from '../domain/windowSearch'

describe('WeatherOps golden demo scenarios', () => {
  it('keeps all competition scenarios available and deterministic', () => {
    expect(demoScenarios.map((scenario) => scenario.id)).toEqual([
      'recommended',
      'reschedule',
      'no-window',
    ])
  })

  it('selects the lower-risk 09:10 window after applying the preparation buffer', () => {
    const scenario = getDemoScenario('recommended')
    const selection = searchOperationWindows(scenario.weatherPoints, scenario.mission)

    expect(selection.primary?.operationStart).toBe('2026-07-26T01:10:00.000Z')
    expect(selection.primary?.state).toBe('safe')
  })

  it('moves the high-wind morning mission to the first lower-risk minute boundary', () => {
    const scenario = getDemoScenario('reschedule')
    const selection = searchOperationWindows(scenario.weatherPoints, scenario.mission)

    expect(selection.primary?.operationStart).toBe('2026-07-26T02:10:00.000Z')
    expect(selection.primary?.state).toBe('safe')
  })

  it('returns no operation window in the blocked scenario', () => {
    const scenario = getDemoScenario('no-window')
    const selection = searchOperationWindows(scenario.weatherPoints, scenario.mission)

    expect(selection.primary).toBeNull()
    expect(selection.blockedSummary.length).toBeGreaterThanOrEqual(2)
  })

  it('rejects assigning a snapshot to another location or date', () => {
    const scenario = getDemoScenario('recommended')
    const mismatchedMission = {
      ...scenario.mission,
      location: '上海浦东',
      desiredStart: '2027-07-26T09:00:00+08:00',
    }

    expect(validateMissionAgainstDemoScenario(mismatchedMission, scenario)).toEqual([
      expect.stringContaining('绑定地点'),
      expect.stringContaining('有效覆盖范围'),
    ])
  })
})
