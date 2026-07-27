import { describe, expect, it } from 'vitest'
import {
  advancePlaybackIndex,
  createTimelineTimestamps,
  findTimelineIndex,
} from './TimeDirectorUtils'

function createTimestamp(hour: number): string {
  return new Date(Date.UTC(2026, 6, 26, hour)).toISOString()
}

describe('createTimelineTimestamps', () => {
  it('sorts, deduplicates, and excludes invalid timestamps without mutating sources', () => {
    const weatherPoints = [
      { timestamp: createTimestamp(2) },
      { timestamp: createTimestamp(0) },
    ]
    const riskPoints = [
      { timestamp: createTimestamp(1) },
      { timestamp: createTimestamp(2) },
      { timestamp: 'invalid-timestamp' },
    ]
    const originalWeatherOrder = weatherPoints.map(({ timestamp }) => timestamp)
    const originalRiskOrder = riskPoints.map(({ timestamp }) => timestamp)

    expect(createTimelineTimestamps(weatherPoints, riskPoints)).toEqual([
      createTimestamp(0),
      createTimestamp(1),
      createTimestamp(2),
    ])
    expect(weatherPoints.map(({ timestamp }) => timestamp)).toEqual(originalWeatherOrder)
    expect(riskPoints.map(({ timestamp }) => timestamp)).toEqual(originalRiskOrder)
  })

  it('limits an hourly director timeline to the first 24 hours', () => {
    const weatherPoints = Array.from({ length: 30 }, (_, hourOffset) => ({
      timestamp: createTimestamp(hourOffset),
    }))

    const timelineTimestamps = createTimelineTimestamps(weatherPoints, [])

    expect(timelineTimestamps).toHaveLength(24)
    expect(timelineTimestamps[0]).toBe(createTimestamp(0))
    expect(timelineTimestamps[23]).toBe(createTimestamp(23))
  })

  it('retains 96 quarter-hour frames across the same 24-hour horizon', () => {
    const startingTimestamp = Date.parse(createTimestamp(0))
    const weatherPoints = Array.from({ length: 120 }, (_, frameIndex) => ({
      timestamp: new Date(startingTimestamp + frameIndex * 15 * 60 * 1_000).toISOString(),
    }))

    const timelineTimestamps = createTimelineTimestamps(weatherPoints, [])

    expect(timelineTimestamps).toHaveLength(96)
    expect(timelineTimestamps.at(-1)).toBe(
      new Date(startingTimestamp + 95 * 15 * 60 * 1_000).toISOString(),
    )
  })
})

describe('findTimelineIndex', () => {
  const timelineTimestamps = [createTimestamp(0), createTimestamp(1), createTimestamp(2)]

  it('returns exact indexes and a deterministic initial frame', () => {
    expect(findTimelineIndex(timelineTimestamps, createTimestamp(2))).toBe(2)
    expect(findTimelineIndex(timelineTimestamps, null)).toBe(0)
    expect(findTimelineIndex([], createTimestamp(0))).toBe(-1)
  })

  it('uses the closest frame for a selected time outside the available slices', () => {
    const halfPastFirstFrame = new Date(Date.parse(createTimestamp(0)) + 30 * 60 * 1_000).toISOString()
    const afterTimeline = new Date(Date.parse(createTimestamp(2)) + 45 * 60 * 1_000).toISOString()

    expect(findTimelineIndex(timelineTimestamps, halfPastFirstFrame)).toBe(0)
    expect(findTimelineIndex(timelineTimestamps, afterTimeline)).toBe(2)
    expect(findTimelineIndex(timelineTimestamps, 'invalid-timestamp')).toBe(0)
  })
})

describe('advancePlaybackIndex', () => {
  it('advances one frame while playback remains inside the timeline', () => {
    expect(advancePlaybackIndex(4, 24)).toEqual({ nextIndex: 5, reachedEnd: false })
  })

  it('clamps playback at the final frame and reports completion', () => {
    expect(advancePlaybackIndex(22, 24)).toEqual({ nextIndex: 23, reachedEnd: true })
    expect(advancePlaybackIndex(23, 24)).toEqual({ nextIndex: 23, reachedEnd: true })
    expect(advancePlaybackIndex(50, 24)).toEqual({ nextIndex: 23, reachedEnd: true })
  })

  it('normalizes invalid bounds and supports larger frame steps', () => {
    expect(advancePlaybackIndex(-3, 5, 2)).toEqual({ nextIndex: 2, reachedEnd: false })
    expect(advancePlaybackIndex(3, 5, 10)).toEqual({ nextIndex: 4, reachedEnd: true })
    expect(advancePlaybackIndex(0, 0)).toEqual({ nextIndex: -1, reachedEnd: true })
  })
})
