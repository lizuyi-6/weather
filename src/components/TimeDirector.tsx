import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, CSSProperties, ReactNode } from 'react'
import type { OperationWindow, RiskPoint, RiskState, WeatherPoint, WeatherStatus } from '../domain/model'
import {
  advancePlaybackIndex,
  createTimelineTimestamps,
  findTimelineIndex,
} from './TimeDirectorUtils'
import './TimeDirector.css'

const HOUR_IN_MILLISECONDS = 60 * 60 * 1_000
const PLAYBACK_INTERVALS: Record<PlaybackSpeed, number> = {
  1: 1_000,
  2: 500,
}

const RISK_STATE_LABELS: Record<RiskState, string> = {
  safe: '安全',
  caution: '谨慎',
  blocked: '禁止',
  unknown: '未知',
}

const RISK_STATE_MARKS: Record<RiskState, string> = {
  safe: '安',
  caution: '谨',
  blocked: '禁',
  unknown: '未',
}

const WEATHER_STATUS_LABELS: Record<WeatherStatus, string> = {
  clear: '晴朗',
  'partly-cloudy': '局部多云',
  cloudy: '多云',
  rain: '有雨',
  'heavy-rain': '强降雨',
  fog: '有雾',
  thunderstorm: '雷暴',
  unknown: '未知天气',
}

type PlaybackSpeed = 1 | 2

export interface TimeDirectorProps {
  riskPoints: readonly RiskPoint[]
  weatherPoints: readonly WeatherPoint[]
  selectedTimestamp: string | null
  onSelectTimestamp: (timestamp: string) => void
  primaryWindow: OperationWindow | null
  alternativeWindows: readonly OperationWindow[]
  disabled?: boolean
}

interface TimelineTrackProps {
  label: string
  detail: string
  children: ReactNode
}

interface WeatherMetricProps {
  label: string
  value: number | null
  unit: string
  digits?: number
}

function formatDirectorDateTime(timestamp: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Shanghai',
  }).format(new Date(timestamp))
}

function formatDirectorHour(timestamp: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    hour12: false,
    timeZone: 'Asia/Shanghai',
  }).format(new Date(timestamp))
}

function formatDirectorDay(timestamp: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    timeZone: 'Asia/Shanghai',
  }).format(new Date(timestamp))
}

function getRiskPointForTimestamp(
  riskPoints: readonly RiskPoint[],
  timestamp: string,
): RiskPoint | null {
  const frameMilliseconds = Date.parse(timestamp)

  return riskPoints.find((riskPoint) => {
    const riskStartMilliseconds = Date.parse(riskPoint.timestamp)
    const riskEndMilliseconds = Date.parse(riskPoint.validTo)
    return riskStartMilliseconds <= frameMilliseconds && frameMilliseconds < riskEndMilliseconds
  }) ?? null
}

function getWeatherPointForTimestamp(
  weatherPoints: readonly WeatherPoint[],
  timestamp: string,
): WeatherPoint | null {
  const exactWeatherPoint = weatherPoints.find((weatherPoint) => weatherPoint.timestamp === timestamp)
  if (exactWeatherPoint) return exactWeatherPoint

  const frameMilliseconds = Date.parse(timestamp)
  return weatherPoints.find((weatherPoint) => {
    const weatherStartMilliseconds = Date.parse(weatherPoint.timestamp)
    return weatherStartMilliseconds <= frameMilliseconds
      && frameMilliseconds < weatherStartMilliseconds + HOUR_IN_MILLISECONDS
  }) ?? null
}

function frameIntersectsWindow(
  frameStart: string,
  frameEnd: string | undefined,
  operationWindow: OperationWindow,
): boolean {
  const frameStartMilliseconds = Date.parse(frameStart)
  const frameEndMilliseconds = frameEnd
    ? Date.parse(frameEnd)
    : frameStartMilliseconds + HOUR_IN_MILLISECONDS
  const windowStartMilliseconds = Date.parse(operationWindow.operationStart)
  const windowEndMilliseconds = Date.parse(operationWindow.operationEnd)

  return frameStartMilliseconds < windowEndMilliseconds && frameEndMilliseconds > windowStartMilliseconds
}

function getWindowFrameLabel(operationWindow: OperationWindow): string {
  return `${formatDirectorDateTime(operationWindow.operationStart)} 至 ${formatDirectorDateTime(operationWindow.operationEnd)}`
}

function formatMetricValue(value: number | null, digits: number): string {
  return value === null || !Number.isFinite(value) ? '--' : value.toFixed(digits)
}

function PlayIcon({ paused }: { paused: boolean }) {
  return paused ? (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 20 20">
      <path d="m7 5 7 5-7 5Z" />
    </svg>
  ) : (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 20 20">
      <path d="M6.5 5.5v9M13.5 5.5v9" />
    </svg>
  )
}

function StepIcon({ direction }: { direction: 'previous' | 'next' }) {
  return (
    <svg
      aria-hidden="true"
      className={direction === 'next' ? 'time-director-icon-next' : undefined}
      focusable="false"
      viewBox="0 0 20 20"
    >
      <path d="M6 5v10M14 5.5 8 10l6 4.5Z" />
    </svg>
  )
}

function TimelineTrack({ label, detail, children }: TimelineTrackProps) {
  return (
    <div className="time-director-track-row">
      <div className="time-director-track-label">
        <strong>{label}</strong>
        <span>{detail}</span>
      </div>
      <div className="time-director-track-cells">{children}</div>
    </div>
  )
}

function WeatherMetric({ label, value, unit, digits = 1 }: WeatherMetricProps) {
  return (
    <div className="time-director-weather-metric">
      <dt>{label}</dt>
      <dd>
        <strong>{formatMetricValue(value, digits)}</strong>
        <span>{unit}</span>
      </dd>
    </div>
  )
}

export function TimeDirector({
  riskPoints,
  weatherPoints,
  selectedTimestamp,
  onSelectTimestamp,
  primaryWindow,
  alternativeWindows,
  disabled = false,
}: TimeDirectorProps) {
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1)
  const [isPlaying, setIsPlaying] = useState(false)
  const automaticPlaybackWasConsidered = useRef(false)

  const timelineTimestamps = useMemo(
    () => createTimelineTimestamps(weatherPoints, riskPoints),
    [riskPoints, weatherPoints],
  )
  const selectedIndex = findTimelineIndex(timelineTimestamps, selectedTimestamp)
  const selectedFrameTimestamp = selectedIndex >= 0
    ? timelineTimestamps[selectedIndex] ?? null
    : null
  const selectedRiskPoint = selectedFrameTimestamp
    ? getRiskPointForTimestamp(riskPoints, selectedFrameTimestamp)
    : null
  const selectedWeatherPoint = selectedFrameTimestamp
    ? getWeatherPointForTimestamp(weatherPoints, selectedFrameTimestamp)
    : null
  const selectedVisibilityKilometers = selectedWeatherPoint?.visibility !== null
    && selectedWeatherPoint?.visibility !== undefined
    ? selectedWeatherPoint.visibility / 1000
    : null
  const selectedRiskState = selectedRiskPoint?.state ?? 'unknown'
  const hasTimeline = timelineTimestamps.length > 0
  const isAtBeginning = selectedIndex <= 0
  const isAtEnd = selectedIndex < 0 || selectedIndex >= timelineTimestamps.length - 1
  const timelineProgress = timelineTimestamps.length <= 1
    ? 0
    : (Math.max(selectedIndex, 0) / (timelineTimestamps.length - 1)) * 100
  const rangeStyle = {
    '--time-director-progress': `${timelineProgress}%`,
  } as CSSProperties

  useEffect(() => {
    if (disabled || automaticPlaybackWasConsidered.current || timelineTimestamps.length <= 1) return
    automaticPlaybackWasConsidered.current = true

    const prefersReducedMotion = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

    if (!prefersReducedMotion) setIsPlaying(true)
  }, [disabled, timelineTimestamps.length])

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    const handleReducedMotionChange = (mediaQueryEvent: MediaQueryListEvent) => {
      if (mediaQueryEvent.matches) setIsPlaying(false)
    }

    reducedMotionQuery.addEventListener('change', handleReducedMotionChange)
    return () => reducedMotionQuery.removeEventListener('change', handleReducedMotionChange)
  }, [])

  useEffect(() => {
    if (disabled) {
      setIsPlaying(false)
      automaticPlaybackWasConsidered.current = false
    }
  }, [disabled])

  useEffect(() => {
    if (!isPlaying || disabled || selectedIndex < 0 || timelineTimestamps.length <= 1) return

    if (isAtEnd) {
      setIsPlaying(false)
      return
    }

    const playbackTimer = window.setTimeout(() => {
      const playbackAdvance = advancePlaybackIndex(selectedIndex, timelineTimestamps.length)
      const nextTimestamp = timelineTimestamps[playbackAdvance.nextIndex]

      if (nextTimestamp) onSelectTimestamp(nextTimestamp)
      if (playbackAdvance.reachedEnd) setIsPlaying(false)
    }, PLAYBACK_INTERVALS[playbackSpeed])

    return () => window.clearTimeout(playbackTimer)
  }, [
    disabled,
    isAtEnd,
    isPlaying,
    onSelectTimestamp,
    playbackSpeed,
    selectedIndex,
    timelineTimestamps,
  ])

  function selectFrame(frameIndex: number, shouldPausePlayback = true) {
    const timestamp = timelineTimestamps[frameIndex]
    if (disabled || !timestamp) return

    if (shouldPausePlayback) setIsPlaying(false)
    onSelectTimestamp(timestamp)
  }

  function handlePlaybackToggle() {
    if (disabled || timelineTimestamps.length <= 1) return

    if (isPlaying) {
      setIsPlaying(false)
      return
    }

    if (isAtEnd) selectFrame(0, false)
    setIsPlaying(true)
  }

  function handleRangeChange(changeEvent: ChangeEvent<HTMLInputElement>) {
    selectFrame(Number(changeEvent.currentTarget.value))
  }

  function togglePlaybackSpeed() {
    if (disabled) return
    setPlaybackSpeed((currentSpeed) => currentSpeed === 1 ? 2 : 1)
  }

  const rangeValueText = selectedFrameTimestamp
    ? `第 ${selectedIndex + 1} 帧，${formatDirectorDateTime(selectedFrameTimestamp)}`
    : '无可用时间切片'
  const primaryWindowDetail = primaryWindow ? getWindowFrameLabel(primaryWindow) : '无主窗口'
  const alternativeWindowDetail = alternativeWindows.length > 0
    ? `${alternativeWindows.length} 个备选窗口`
    : '无备选窗口'

  return (
    <section
      aria-disabled={disabled || undefined}
      aria-label="24 小时时间导演台"
      className={`time-director${disabled ? ' time-director-disabled' : ''}`}
    >
      <header className="time-director-header">
        <div className="time-director-title-block">
          <span className="time-director-kicker">TIME DIRECTOR / 24H</span>
          <h2>时间导演台</h2>
          <p>逐时审阅任务窗口、风险状态与天气截面</p>
        </div>

        <div aria-live="polite" className="time-director-current-status">
          <span className={`time-director-risk-flag risk-${selectedRiskState}`}>
            {RISK_STATE_LABELS[selectedRiskState]}
          </span>
          <div>
            <strong>{selectedFrameTimestamp ? formatDirectorDateTime(selectedFrameTimestamp) : '--'}</strong>
            <small>
              {selectedIndex >= 0 ? `帧 ${String(selectedIndex + 1).padStart(2, '0')} / ${String(timelineTimestamps.length).padStart(2, '0')}` : '等待时间数据'}
            </small>
          </div>
        </div>
      </header>

      <div aria-label="播放控制" className="time-director-controls" role="group">
        <button
          aria-label="前一帧"
          className="time-director-icon-button"
          disabled={disabled || !hasTimeline || isAtBeginning}
          onClick={() => selectFrame(selectedIndex - 1)}
          type="button"
        >
          <StepIcon direction="previous" />
        </button>
        <button
          aria-label={isPlaying ? '暂停时间轴' : '播放时间轴'}
          aria-pressed={isPlaying}
          className="time-director-play-button"
          disabled={disabled || timelineTimestamps.length <= 1}
          onClick={handlePlaybackToggle}
          type="button"
        >
          <PlayIcon paused={!isPlaying} />
          <span>{isPlaying ? '暂停' : '播放'}</span>
        </button>
        <button
          aria-label="后一帧"
          className="time-director-icon-button"
          disabled={disabled || !hasTimeline || isAtEnd}
          onClick={() => selectFrame(selectedIndex + 1)}
          type="button"
        >
          <StepIcon direction="next" />
        </button>
        <button
          aria-label={`切换播放速度，当前 ${playbackSpeed} 倍速`}
          className="time-director-speed-button"
          disabled={disabled}
          onClick={togglePlaybackSpeed}
          type="button"
        >
          {playbackSpeed}x
        </button>
        <span aria-live="polite" className="time-director-playback-state">
          {isPlaying ? `正在以 ${playbackSpeed} 倍速播放` : '已暂停'}
        </span>
      </div>

      {hasTimeline ? (
        <div className="time-director-console">
          <div className="time-director-range-row">
            <label htmlFor="time-director-range">时间定位</label>
            <input
              aria-label="拖动选择逐时时间切片"
              aria-valuetext={rangeValueText}
              disabled={disabled}
              id="time-director-range"
              max={timelineTimestamps.length - 1}
              min={0}
              onChange={handleRangeChange}
              step={1}
              style={rangeStyle}
              type="range"
              value={Math.max(selectedIndex, 0)}
            />
          </div>

          <div aria-label="逐时时间切片" className="time-director-frame-strip" role="list">
            {timelineTimestamps.map((timestamp, frameIndex) => {
              const frameRiskState = getRiskPointForTimestamp(riskPoints, timestamp)?.state ?? 'unknown'
              const isSelected = frameIndex === selectedIndex
              return (
                <button
                  aria-current={isSelected ? 'time' : undefined}
                  aria-label={`选择 ${formatDirectorDateTime(timestamp)}，风险状态${RISK_STATE_LABELS[frameRiskState]}`}
                  className={`time-director-frame${isSelected ? ' selected' : ''}`}
                  disabled={disabled}
                  key={timestamp}
                  onClick={() => selectFrame(frameIndex)}
                  role="listitem"
                  type="button"
                >
                  <span>{formatDirectorHour(timestamp)}</span>
                  <small>{frameIndex === 0 || formatDirectorDay(timestamp) !== formatDirectorDay(timelineTimestamps[frameIndex - 1] ?? timestamp) ? formatDirectorDay(timestamp) : '时'}</small>
                </button>
              )
            })}
          </div>

          <div aria-label="任务与风险轨道" className="time-director-tracks" role="region" tabIndex={0}>
            <TimelineTrack detail={primaryWindowDetail} label="主窗口">
              {timelineTimestamps.map((timestamp, frameIndex) => {
                const isWindowFrame = primaryWindow
                  ? frameIntersectsWindow(timestamp, timelineTimestamps[frameIndex + 1], primaryWindow)
                  : false
                return (
                  <span
                    aria-label={`${formatDirectorDateTime(timestamp)}${isWindowFrame ? '位于主窗口' : '不在主窗口'}`}
                    className={`time-director-track-cell primary${isWindowFrame ? ' active' : ''}${frameIndex === selectedIndex ? ' current' : ''}`}
                    key={timestamp}
                    role="img"
                  >
                    {isWindowFrame ? '主' : ''}
                  </span>
                )
              })}
            </TimelineTrack>

            <TimelineTrack detail={alternativeWindowDetail} label="备选">
              {timelineTimestamps.map((timestamp, frameIndex) => {
                const isWindowFrame = alternativeWindows.some((operationWindow) => (
                  frameIntersectsWindow(timestamp, timelineTimestamps[frameIndex + 1], operationWindow)
                ))
                return (
                  <span
                    aria-label={`${formatDirectorDateTime(timestamp)}${isWindowFrame ? '位于备选窗口' : '不在备选窗口'}`}
                    className={`time-director-track-cell alternative${isWindowFrame ? ' active' : ''}${frameIndex === selectedIndex ? ' current' : ''}`}
                    key={timestamp}
                    role="img"
                  >
                    {isWindowFrame ? '备' : ''}
                  </span>
                )
              })}
            </TimelineTrack>

            <TimelineTrack detail="沿用上游风险判定" label="风险">
              {timelineTimestamps.map((timestamp, frameIndex) => {
                const frameRiskState = getRiskPointForTimestamp(riskPoints, timestamp)?.state ?? 'unknown'
                return (
                  <span
                    aria-label={`${formatDirectorDateTime(timestamp)}风险状态${RISK_STATE_LABELS[frameRiskState]}`}
                    className={`time-director-track-cell risk risk-${frameRiskState}${frameIndex === selectedIndex ? ' current' : ''}`}
                    key={timestamp}
                    role="img"
                  >
                    {RISK_STATE_MARKS[frameRiskState]}
                  </span>
                )
              })}
            </TimelineTrack>
          </div>
        </div>
      ) : (
        <div className="time-director-empty" role="status">
          <strong>暂无时间切片</strong>
          <span>等待天气与风险序列接入</span>
        </div>
      )}

      <aside aria-label="当前时刻天气摘要" className="time-director-weather">
        <div className="time-director-weather-heading">
          <div>
            <span>WEATHER SNAPSHOT</span>
            <h3>当前时刻天气</h3>
          </div>
          <strong>{selectedWeatherPoint?.status ? WEATHER_STATUS_LABELS[selectedWeatherPoint.status] : '数据缺失'}</strong>
        </div>
        <dl>
          <WeatherMetric label="温度" unit="°C" value={selectedWeatherPoint?.temperature ?? null} />
          <WeatherMetric label="持续风" unit="m/s" value={selectedWeatherPoint?.windSpeed ?? null} />
          <WeatherMetric label="阵风" unit="m/s" value={selectedWeatherPoint?.windGust ?? null} />
          <WeatherMetric label="降水" unit="mm/h" value={selectedWeatherPoint?.precipitation ?? null} />
          <WeatherMetric digits={0} label="湿度" unit="%" value={selectedWeatherPoint?.humidity ?? null} />
          <WeatherMetric label="能见度" unit="km" value={selectedVisibilityKilometers} />
        </dl>
      </aside>
    </section>
  )
}

export default TimeDirector
