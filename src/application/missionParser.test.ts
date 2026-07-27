import { describe, expect, it } from 'vitest'
import { getDemoScenario } from '../adapters/demoWeather'
import { parseMissionPrompt } from './missionParser'

describe('parseMissionPrompt', () => {
  it('extracts explicit operational limits without mistaking buffers for duration', () => {
    const currentMission = getDemoScenario('recommended').mission
    const parseResult = parseMissionPrompt(
      '在雄安新区光伏园区执行巡检，作业 45 分钟，起飞前 15 分钟缓冲，返航预留 20 分钟，最大风速 7m/s，最大阵风 10m/s，能见度至少 4km，要求无降水。',
      currentMission,
    )

    expect(parseResult.mission).toMatchObject({
      operationDurationMinutes: 45,
      bufferBeforeMinutes: 15,
      bufferAfterMinutes: 20,
      deviceProfile: {
        maxWind: 7,
        maxGust: 10,
        visibilityMin: 4000,
        precipitationLimit: 0,
      },
    })
    expect(parseResult.parsedFields).toEqual(expect.arrayContaining([
      'operationDurationMinutes',
      'bufferBeforeMinutes',
      'bufferAfterMinutes',
      'maxWind',
      'maxGust',
      'visibilityMin',
      'precipitationLimit',
    ]))
  })

  it('preserves the scenario location when the prompt uses its shorter alias', () => {
    const scenario = getDemoScenario('no-window')
    const parseResult = parseMissionPrompt(scenario.prompt, scenario.mission)

    expect(parseResult.mission.location).toBe('白洋淀河道巡查段')
    expect(parseResult.mission.operationDurationMinutes).toBe(30)
    expect(parseResult.mission.deviceProfile.visibilityMin).toBe(3000)
    expect(parseResult.mission.deviceProfile.precipitationLimit).toBe(0)
  })

  it('reports fields that were not present instead of claiming full extraction', () => {
    const currentMission = getDemoScenario('recommended').mission
    const parseResult = parseMissionPrompt('在雄安新区光伏园区执行巡检，作业 40 分钟。', currentMission)

    expect(parseResult.unresolvedFields).toEqual(expect.arrayContaining([
      'desiredStart',
      'maxWind',
      'maxGust',
      'precipitationLimit',
      'visibilityMin',
    ]))
  })
})
