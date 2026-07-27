import type { Mission } from '../domain/model'

export interface MissionParseResult {
  mission: Mission
  parsedFields: readonly string[]
  unresolvedFields: readonly string[]
}

function resolveTaskType(prompt: string, currentTaskType: string): string {
  if (prompt.includes('光伏')) return '光伏组件巡检'
  if (prompt.includes('叶片') || prompt.includes('风机')) return '风机叶片复检'
  if (prompt.includes('河道') || prompt.includes('汛后')) return '汛后河道巡查'
  return currentTaskType
}

export function parseMissionPrompt(
  prompt: string,
  currentMission: Mission,
): MissionParseResult {
  const durationMatch = prompt.match(
    /(?:任务(?:约|时长)?|作业(?:约|时长)?|连续作业)\s*(\d{1,3})\s*分钟/,
  ) ?? prompt.match(/(\d{1,3})\s*分钟/)
  const maximumWindMatch = prompt.match(
    /(?:最大风速|风速(?:不超过|低于|≤))\s*(\d+(?:\.\d+)?)\s*m\/?s/i,
  )
  const maximumGustMatch = prompt.match(
    /(?:阵风(?:不超过|低于|上限为|≤)|最大阵风)\s*(\d+(?:\.\d+)?)\s*m\/?s/i,
  )
  const visibilityMatch = prompt.match(
    /能见度(?:至少|不低于|≥)\s*(\d+(?:\.\d+)?)\s*(km|公里|m|米)/i,
  )
  const bufferBeforeMatch = prompt.match(
    /(?:起飞前|前)\s*(?:预留)?\s*(\d{1,3})\s*分钟(?:准备|缓冲)?/,
  )
  const bufferAfterMatch = prompt.match(
    /(?:返航|后)\s*(?:预留)?\s*(\d{1,3})\s*分钟(?:返航|缓冲|时间)?/,
  )
  const desiredHourMatch = prompt.match(/(?:上午|早上|明天)?\s*(\d{1,2})\s*[点时]/)
  const locationMatch = prompt.match(/(?:在|地点[:：])([^，。,\n]{2,24})(?:执行|进行|开展|巡检)/)
  const parsedFields: string[] = []

  const parsedLocation = locationMatch?.[1]?.trim() ?? ''
  const normalizedCurrentLocation = currentMission.location.replace(/\s+/g, '')
  const normalizedParsedLocation = parsedLocation.replace(/\s+/g, '')
  const resolvedLocation = normalizedParsedLocation
    && !normalizedCurrentLocation.includes(normalizedParsedLocation)
    ? parsedLocation
    : currentMission.location
  if (parsedLocation) parsedFields.push('location')

  const visibilityValue = visibilityMatch
    ? Number(visibilityMatch[1]) * (/km|公里/i.test(visibilityMatch[2] ?? '') ? 1000 : 1)
    : currentMission.deviceProfile.visibilityMin
  if (visibilityMatch) parsedFields.push('visibilityMin')

  const parsedHour = desiredHourMatch ? Number(desiredHourMatch[1]) : null
  const desiredStart = parsedHour !== null && parsedHour >= 0 && parsedHour <= 23
    ? `${currentMission.desiredStart.slice(0, 10)}T${String(parsedHour).padStart(2, '0')}:00:00+08:00`
    : currentMission.desiredStart
  if (parsedHour !== null && parsedHour >= 0 && parsedHour <= 23) parsedFields.push('desiredStart')
  if (durationMatch) parsedFields.push('operationDurationMinutes')
  if (bufferBeforeMatch) parsedFields.push('bufferBeforeMinutes')
  if (bufferAfterMatch) parsedFields.push('bufferAfterMinutes')
  if (maximumWindMatch) parsedFields.push('maxWind')
  if (maximumGustMatch) parsedFields.push('maxGust')
  if (prompt.includes('无降水')) parsedFields.push('precipitationLimit')

  const mission: Mission = {
    ...currentMission,
    location: resolvedLocation,
    desiredStart,
    operationDurationMinutes: durationMatch
      ? Number(durationMatch[1])
      : currentMission.operationDurationMinutes,
    bufferBeforeMinutes: bufferBeforeMatch
      ? Number(bufferBeforeMatch[1])
      : currentMission.bufferBeforeMinutes,
    bufferAfterMinutes: bufferAfterMatch
      ? Number(bufferAfterMatch[1])
      : currentMission.bufferAfterMinutes,
    taskType: resolveTaskType(prompt, currentMission.taskType),
    deviceProfile: {
      ...currentMission.deviceProfile,
      maxWind: maximumWindMatch
        ? Number(maximumWindMatch[1])
        : currentMission.deviceProfile.maxWind,
      maxGust: maximumGustMatch
        ? Number(maximumGustMatch[1])
        : currentMission.deviceProfile.maxGust,
      precipitationLimit: prompt.includes('无降水')
        ? 0
        : currentMission.deviceProfile.precipitationLimit,
      visibilityMin: visibilityValue,
    },
  }

  const requiredFieldNames = [
    'location',
    'desiredStart',
    'operationDurationMinutes',
    'maxWind',
    'maxGust',
    'precipitationLimit',
    'visibilityMin',
  ]

  return {
    mission,
    parsedFields,
    unresolvedFields: requiredFieldNames.filter((fieldName) => !parsedFields.includes(fieldName)),
  }
}
