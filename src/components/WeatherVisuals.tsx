import type { OperationWindow, RiskPoint, WeatherPoint } from '../domain/model'

interface RiskTimelineProps {
  riskPoints: readonly RiskPoint[]
  primaryWindow: OperationWindow | null
  alternativeWindows: readonly OperationWindow[]
  selectedTimestamp: string | null
  onSelectTimestamp: (timestamp: string) => void
  disabled?: boolean
}

const riskStateLabels: Record<RiskPoint['state'], string> = {
  safe: '推荐',
  caution: '谨慎',
  blocked: '禁止',
  unknown: '未知',
}

function formatHour(timestamp: string): string {
  const formattedHour = new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    hour12: false,
    timeZone: 'Asia/Shanghai',
  }).format(new Date(timestamp))

  return formattedHour.replace(/\D/g, '').padStart(2, '0')
}

function formatTimelineDateTime(timestamp: string): string {
  const date = new Date(timestamp)

  if (!Number.isFinite(date.getTime())) {
    return timestamp
  }

  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Shanghai',
  }).format(date)
}

function doesRiskPointOverlapWindow(riskPoint: RiskPoint, window: OperationWindow | null): boolean {
  if (!window) {
    return false
  }

  const riskStartMilliseconds = new Date(riskPoint.timestamp).getTime()
  const riskEndMilliseconds = new Date(riskPoint.validTo).getTime()
  const windowStartMilliseconds = new Date(window.protectedStart).getTime()
  const windowEndMilliseconds = new Date(window.protectedEnd).getTime()
  const intervalBounds = [
    riskStartMilliseconds,
    riskEndMilliseconds,
    windowStartMilliseconds,
    windowEndMilliseconds,
  ]
  const intervalsAreValid = intervalBounds.every(Number.isFinite)

  return intervalsAreValid
    && riskStartMilliseconds < riskEndMilliseconds
    && windowStartMilliseconds < windowEndMilliseconds
    && riskStartMilliseconds < windowEndMilliseconds
    && riskEndMilliseconds > windowStartMilliseconds
}

export function RiskTimeline({
  riskPoints,
  primaryWindow,
  alternativeWindows,
  selectedTimestamp,
  onSelectTimestamp,
  disabled = false,
}: RiskTimelineProps) {
  return (
    <section className="timeline-section" aria-labelledby="risk-timeline-title">
      <div className="section-heading-row">
        <div>
          <span className="eyebrow">OPERATION WINDOW</span>
          <h2 id="risk-timeline-title">未来 24 小时风险时间轴</h2>
        </div>
        <div className="timeline-legend" aria-label="风险图例">
          <span><i className="legend-dot safe" />推荐</span>
          <span><i className="legend-dot caution" />谨慎</span>
          <span><i className="legend-dot blocked" />禁止</span>
          <span><i className="legend-dot unknown" />未知</span>
        </div>
      </div>

      <div className="timeline-hours" role="group" aria-label="逐小时风险">
        {riskPoints.map((riskPoint, index) => {
          const isPrimary = doesRiskPointOverlapWindow(riskPoint, primaryWindow)
          const isAlternative = alternativeWindows.some((window) => doesRiskPointOverlapWindow(riskPoint, window))
          const isSelected = riskPoint.timestamp === selectedTimestamp
          const scoreLabel = riskPoint.score === null ? '未知' : String(riskPoint.score)
          const timelineButtonLabel = [
            `时间：${formatTimelineDateTime(riskPoint.timestamp)} 至 ${formatTimelineDateTime(riskPoint.validTo)}`,
            `状态：${riskStateLabels[riskPoint.state]}`,
            `风险分：${scoreLabel}`,
            `主窗口：${isPrimary ? '是' : '否'}`,
            `备选窗口：${isAlternative ? '是' : '否'}`,
          ].join('；')

          return (
            <button
              aria-label={timelineButtonLabel}
              aria-pressed={isSelected}
              className={`timeline-hour ${riskPoint.state} ${isPrimary ? 'primary-window' : ''} ${isAlternative ? 'alternative-window' : ''} ${isSelected ? 'selected' : ''}`}
              disabled={disabled}
              key={riskPoint.timestamp}
              onClick={() => onSelectTimestamp(riskPoint.timestamp)}
              title={timelineButtonLabel}
              type="button"
            >
              <span className="timeline-score">{riskPoint.score ?? '—'}</span>
              <span className="timeline-state-mark" aria-hidden="true" />
              <span className="timeline-hour-label">{index % 3 === 0 ? `${formatHour(riskPoint.timestamp)}时` : ''}</span>
            </button>
          )
        })}
      </div>

      <div className="window-annotation-row">
        <span className="window-annotation primary">主窗口保护区间</span>
        <span className="window-annotation alternative">备选区间</span>
        <span className="timeline-help">点击小时查看“预测值 - 阈值 - 判定”证据</span>
      </div>
    </section>
  )
}

interface MetricDefinition {
  id: 'windSpeed' | 'precipitation' | 'temperature'
  label: string
  unit: string
  colorClass: string
  getValue: (weatherPoint: WeatherPoint) => number | null
  getThresholds: () => readonly MetricThresholdDefinition[]
}

interface MetricThresholdDefinition {
  label: string
  value: number | null
}

interface WeatherTrendChartProps {
  weatherPoints: readonly WeatherPoint[]
  selectedTimestamp: string | null
  maxWind: number
  precipitationLimit: number
  temperatureMaximum: number
  temperatureMinimum?: number
}

function getMinimumValue(values: readonly number[]): number | null {
  let minimumValue: number | null = null

  values.forEach((value) => {
    if (minimumValue === null || value < minimumValue) {
      minimumValue = value
    }
  })

  return minimumValue
}

function getMaximumValue(values: readonly number[]): number | null {
  let maximumValue: number | null = null

  values.forEach((value) => {
    if (maximumValue === null || value > maximumValue) {
      maximumValue = value
    }
  })

  return maximumValue
}

function buildHorizontalPositions(timestamps: readonly string[], width: number): number[] {
  const indexBasedPositions = timestamps.map((_, index) => (
    (index / Math.max(timestamps.length - 1, 1)) * width
  ))
  const timestampMilliseconds = timestamps.map((timestamp) => new Date(timestamp).getTime())
  const allTimestampsAreValid = timestampMilliseconds.every(Number.isFinite)

  if (!allTimestampsAreValid) {
    return indexBasedPositions
  }

  const minimumTimestamp = getMinimumValue(timestampMilliseconds)
  const maximumTimestamp = getMaximumValue(timestampMilliseconds)

  if (minimumTimestamp === null || maximumTimestamp === null || maximumTimestamp <= minimumTimestamp) {
    return indexBasedPositions
  }

  return timestampMilliseconds.map((timestamp) => (
    ((timestamp - minimumTimestamp) / (maximumTimestamp - minimumTimestamp)) * width
  ))
}

function buildLinePath(
  values: readonly (number | null)[],
  timestamps: readonly string[],
  minimum: number,
  maximum: number,
): string {
  const width = 1000
  const height = 120
  const range = Math.max(maximum - minimum, 1)
  const horizontalPositions = buildHorizontalPositions(timestamps, width)
  const pathSegments: string[] = []
  let shouldStartNewSegment = true

  values.forEach((value, index) => {
    if (value === null || !Number.isFinite(value)) {
      shouldStartNewSegment = true
      return
    }

    const horizontalPosition = horizontalPositions[index]

    if (horizontalPosition === undefined) {
      shouldStartNewSegment = true
      return
    }

    const verticalPosition = height - ((value - minimum) / range) * height
    const command = shouldStartNewSegment ? 'M' : 'L'
    pathSegments.push(`${command}${horizontalPosition.toFixed(1)},${verticalPosition.toFixed(1)}`)
    shouldStartNewSegment = false
  })

  return pathSegments.join(' ')
}

function formatThresholdSummary(
  thresholdDefinitions: readonly MetricThresholdDefinition[],
  unit: string,
): string {
  const activeThresholds = thresholdDefinitions.filter(
    (thresholdDefinition): thresholdDefinition is MetricThresholdDefinition & { value: number } => (
      thresholdDefinition.value !== null && Number.isFinite(thresholdDefinition.value)
    ),
  )

  if (activeThresholds.length === 0) {
    return '阈值未启用'
  }

  const thresholdValues = activeThresholds
    .map((thresholdDefinition) => `${thresholdDefinition.label} ${thresholdDefinition.value}`)
    .join(' / ')

  return `阈值 ${thresholdValues} ${unit}`
}

export function WeatherTrendChart({
  weatherPoints,
  selectedTimestamp,
  maxWind,
  precipitationLimit,
  temperatureMaximum,
  temperatureMinimum,
}: WeatherTrendChartProps) {
  const metricDefinitions: readonly MetricDefinition[] = [
    {
      id: 'windSpeed',
      label: '持续风速',
      unit: 'm/s',
      colorClass: 'wind',
      getValue: (weatherPoint) => weatherPoint.windSpeed,
      getThresholds: () => [{ label: '上限', value: maxWind }],
    },
    {
      id: 'precipitation',
      label: '小时降水',
      unit: 'mm/h',
      colorClass: 'rain',
      getValue: (weatherPoint) => weatherPoint.precipitation,
      getThresholds: () => [{ label: '上限', value: precipitationLimit }],
    },
    {
      id: 'temperature',
      label: '气温',
      unit: '°C',
      colorClass: 'temperature',
      getValue: (weatherPoint) => weatherPoint.temperature,
      getThresholds: () => [
        { label: '下限', value: temperatureMinimum ?? null },
        { label: '上限', value: temperatureMaximum },
      ],
    },
  ]

  const weatherTimestamps = weatherPoints.map((weatherPoint) => weatherPoint.timestamp)
  const horizontalPositions = buildHorizontalPositions(weatherTimestamps, 1000)
  const selectedIndex = weatherPoints.findIndex((weatherPoint) => weatherPoint.timestamp === selectedTimestamp)
  const selectedHorizontalPosition = selectedIndex < 0 ? null : horizontalPositions[selectedIndex] ?? null

  return (
    <section className="trend-section" aria-labelledby="weather-trends-title">
      <div className="section-heading-row compact">
        <div>
          <span className="eyebrow">SYNCHRONIZED FORECAST</span>
          <h2 id="weather-trends-title">气象趋势与设备阈值</h2>
        </div>
        <span className="trend-caption">逐小时数据 · 当地时间 UTC+8</span>
      </div>

      <div className="trend-lanes">
        {metricDefinitions.map((metricDefinition) => {
          const values = weatherPoints.map(metricDefinition.getValue)
          const availableValues = values.filter((value): value is number => value !== null && Number.isFinite(value))
          const availableMaximum = getMaximumValue(availableValues)
          const thresholdDefinitions = metricDefinition.getThresholds()
          const activeThresholds = thresholdDefinitions.filter(
            (thresholdDefinition): thresholdDefinition is MetricThresholdDefinition & { value: number } => (
              thresholdDefinition.value !== null && Number.isFinite(thresholdDefinition.value)
            ),
          )
          const activeThresholdValues = activeThresholds.map((thresholdDefinition) => thresholdDefinition.value)
          const domainValues = [...availableValues, ...activeThresholdValues]
          const domainMinimum = getMinimumValue(domainValues)
          const domainMaximum = getMaximumValue(domainValues)
          const chartMinimum = metricDefinition.id === 'temperature'
            ? Math.min(domainMinimum ?? 0, 0) - 2
            : 0
          const chartMaximum = Math.max(domainMaximum ?? 0, 1) * 1.12
          const thresholdSummary = formatThresholdSummary(thresholdDefinitions, metricDefinition.unit)

          return (
            <div className="trend-lane" key={metricDefinition.id}>
              <div className="trend-lane-label">
                <span>{metricDefinition.label}</span>
                <strong>{availableMaximum !== null ? `${availableMaximum.toFixed(1)} ${metricDefinition.unit}` : '数据缺失'}</strong>
                <small>{thresholdSummary}</small>
              </div>
              <svg
                aria-label={`${metricDefinition.label}趋势图，单位${metricDefinition.unit}，${thresholdSummary}`}
                className={`trend-svg ${metricDefinition.colorClass}`}
                preserveAspectRatio="none"
                role="img"
                viewBox="0 0 1000 120"
              >
                <line className="grid-line" x1="0" x2="1000" y1="30" y2="30" />
                <line className="grid-line" x1="0" x2="1000" y1="60" y2="60" />
                <line className="grid-line" x1="0" x2="1000" y1="90" y2="90" />
                {activeThresholds.map((thresholdDefinition) => {
                  const thresholdPosition = 120 - (
                    (thresholdDefinition.value - chartMinimum) / Math.max(chartMaximum - chartMinimum, 1)
                  ) * 120

                  return thresholdPosition >= 0 && thresholdPosition <= 120 ? (
                    <line
                      className="threshold-line"
                      key={thresholdDefinition.label}
                      x1="0"
                      x2="1000"
                      y1={thresholdPosition}
                      y2={thresholdPosition}
                    />
                  ) : null
                })}
                <path className="metric-line" d={buildLinePath(values, weatherTimestamps, chartMinimum, chartMaximum)} />
                {selectedHorizontalPosition !== null ? (
                  <line className="selected-time-line" x1={selectedHorizontalPosition} x2={selectedHorizontalPosition} y1="0" y2="120" />
                ) : null}
              </svg>
            </div>
          )
        })}
      </div>
    </section>
  )
}
