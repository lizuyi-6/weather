const MAXIMUM_TIMELINE_FRAMES = 96
const TIMELINE_DURATION_MILLISECONDS = 24 * 60 * 60 * 1_000

interface TimestampedPoint {
  timestamp: string
}

export interface PlaybackAdvance {
  nextIndex: number
  reachedEnd: boolean
}

export function createTimelineTimestamps(
  weatherPoints: readonly TimestampedPoint[],
  riskPoints: readonly TimestampedPoint[],
): string[] {
  const uniqueTimestamps = new Map<number, string>()

  for (const point of [...weatherPoints, ...riskPoints]) {
    const timestampMilliseconds = Date.parse(point.timestamp)
    if (!Number.isFinite(timestampMilliseconds) || uniqueTimestamps.has(timestampMilliseconds)) continue
    uniqueTimestamps.set(timestampMilliseconds, point.timestamp)
  }

  const sortedTimestampEntries = [...uniqueTimestamps.entries()]
    .sort(([firstTimestamp], [secondTimestamp]) => firstTimestamp - secondTimestamp)
  const firstTimestampMilliseconds = sortedTimestampEntries[0]?.[0]

  return sortedTimestampEntries
    .filter(([timestampMilliseconds]) => (
      firstTimestampMilliseconds === undefined
      || timestampMilliseconds < firstTimestampMilliseconds + TIMELINE_DURATION_MILLISECONDS
    ))
    .slice(0, MAXIMUM_TIMELINE_FRAMES)
    .map(([, timestamp]) => timestamp)
}

export function findTimelineIndex(
  timelineTimestamps: readonly string[],
  selectedTimestamp: string | null,
): number {
  if (timelineTimestamps.length === 0) return -1
  if (!selectedTimestamp) return 0

  const exactIndex = timelineTimestamps.indexOf(selectedTimestamp)
  if (exactIndex >= 0) return exactIndex

  const selectedMilliseconds = Date.parse(selectedTimestamp)
  if (!Number.isFinite(selectedMilliseconds)) return 0

  let closestIndex = 0
  let closestDistance = Number.POSITIVE_INFINITY

  timelineTimestamps.forEach((timestamp, timestampIndex) => {
    const timestampMilliseconds = Date.parse(timestamp)
    const distance = Math.abs(timestampMilliseconds - selectedMilliseconds)

    if (Number.isFinite(distance) && distance < closestDistance) {
      closestDistance = distance
      closestIndex = timestampIndex
    }
  })

  return closestIndex
}

export function advancePlaybackIndex(
  currentIndex: number,
  frameCount: number,
  frameStep = 1,
): PlaybackAdvance {
  if (frameCount <= 0) return { nextIndex: -1, reachedEnd: true }

  const finalIndex = frameCount - 1
  const normalizedCurrentIndex = Math.min(Math.max(Math.trunc(currentIndex), 0), finalIndex)
  const normalizedFrameStep = Math.max(Math.trunc(frameStep), 1)
  const nextIndex = Math.min(normalizedCurrentIndex + normalizedFrameStep, finalIndex)

  return {
    nextIndex,
    reachedEnd: nextIndex === finalIndex,
  }
}
