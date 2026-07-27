import { useId } from 'react'
import type { DemoScenarioId } from '../adapters/demoWeather'
import type {
  Mission,
  OperationWindow,
  RiskPoint,
  RiskState,
  WeatherPoint,
} from '../domain/model'
import type { SandboxQuality } from '../hooks/useSandboxCapability'
import {
  CITY_DISTRICTS,
  SYNTHETIC_CITY_DISCLAIMER,
  SYNTHETIC_CITY_NAME,
  getCityDistrict,
  getStaticCityViewBox,
} from './cityWorldModel'
import type { CityViewLevel } from './cityWorldModel'
import './SandboxFallback.css'

export interface SandboxFallbackProps {
  mission: Mission
  weatherPoint: WeatherPoint | null
  riskPoint: RiskPoint | null
  primaryWindow: OperationWindow | null
  alternativeWindows: readonly OperationWindow[]
  scenarioId: DemoScenarioId
  isAnalysisCurrent: boolean
  isSelectedTimeVerified: boolean
  onSelectDistrict: (scenarioId: DemoScenarioId) => void
  onViewLevelChange: (viewLevel: CityViewLevel) => void
  selectedTimeLabel: string
  viewLevel: CityViewLevel
  quality?: SandboxQuality
  snapshotId?: string
  className?: string
}

interface ScenarioVisualDefinition {
  code: string
  label: string
  districtLabel: string
  focus: 'solar' | 'wind' | 'wetland'
  snapshotPosition: readonly [number, number]
}

interface IsometricBuildingProps {
  originX: number
  originY: number
  width: number
  depth: number
  height: number
  highlighted?: boolean
}

const SCENARIO_VISUALS: Record<DemoScenarioId, ScenarioVisualDefinition> = {
  recommended: {
    code: 'REC-01',
    label: '光伏巡检场景',
    districtLabel: 'SOLAR SERVICE DISTRICT',
    focus: 'solar',
    snapshotPosition: [330, 334],
  },
  reschedule: {
    code: 'RSC-02',
    label: '风机改期场景',
    districtLabel: 'WIND CORRIDOR DISTRICT',
    focus: 'wind',
    snapshotPosition: [680, 220],
  },
  'no-window': {
    code: 'BLK-03',
    label: '湿地禁飞场景',
    districtLabel: 'WETLAND PROTECTION DISTRICT',
    focus: 'wetland',
    snapshotPosition: [700, 374],
  },
}

const RISK_LABELS: Record<RiskState, string> = {
  safe: '航路开放',
  caution: '航路谨慎',
  blocked: '航路封闭',
  unknown: '航路待定',
}

const RISK_DESCRIPTIONS: Record<RiskState, string> = {
  safe: '气象切片与保护区间校核通过',
  caution: '保持低速并复核阵风与能见度',
  blocked: '风险阈值触发，禁止生成执行航路',
  unknown: '等待完整气象切片与风险证据',
}

const BUILDING_DEFINITIONS: readonly IsometricBuildingProps[] = [
  { originX: 254, originY: 249, width: 38, depth: 21, height: 54 },
  { originX: 310, originY: 219, width: 44, depth: 24, height: 86, highlighted: true },
  { originX: 376, originY: 245, width: 34, depth: 18, height: 48 },
  { originX: 430, originY: 213, width: 48, depth: 26, height: 96, highlighted: true },
  { originX: 502, originY: 246, width: 35, depth: 19, height: 60 },
  { originX: 550, originY: 218, width: 43, depth: 23, height: 76 },
  { originX: 369, originY: 323, width: 41, depth: 22, height: 64 },
  { originX: 438, originY: 352, width: 48, depth: 25, height: 108, highlighted: true },
  { originX: 520, originY: 326, width: 37, depth: 20, height: 51 },
]

function IsometricBuilding({
  originX,
  originY,
  width,
  depth,
  height,
  highlighted = false,
}: IsometricBuildingProps) {
  const roofPoints = [
    `${originX},${originY - height}`,
    `${originX + width},${originY - height + depth}`,
    `${originX},${originY - height + depth * 2}`,
    `${originX - width},${originY - height + depth}`,
  ].join(' ')
  const leftWallPoints = [
    `${originX - width},${originY - height + depth}`,
    `${originX},${originY - height + depth * 2}`,
    `${originX},${originY + depth * 2}`,
    `${originX - width},${originY + depth}`,
  ].join(' ')
  const rightWallPoints = [
    `${originX},${originY - height + depth * 2}`,
    `${originX + width},${originY - height + depth}`,
    `${originX + width},${originY + depth}`,
    `${originX},${originY + depth * 2}`,
  ].join(' ')

  return (
    <g className={highlighted ? 'fallback-building highlighted' : 'fallback-building'}>
      <polygon className="fallback-building-left" points={leftWallPoints} />
      <polygon className="fallback-building-right" points={rightWallPoints} />
      <polygon className="fallback-building-roof" points={roofPoints} />
      {highlighted ? (
        <line
          className="fallback-building-beacon"
          x1={originX}
          x2={originX}
          y1={originY - height - 16}
          y2={originY - height + 2}
        />
      ) : null}
    </g>
  )
}

function SolarArray() {
  const panelPositions = [
    [158, 332],
    [201, 355],
    [244, 378],
  ] as const

  return (
    <g className="fallback-infrastructure fallback-solar-site">
      <path className="fallback-site-boundary" d="M120 326 L254 397 L318 364 L184 293 Z" />
      {panelPositions.map(([panelPositionX, panelPositionY]) => (
        <g key={`${panelPositionX}-${panelPositionY}`}>
          <polygon
            className="fallback-solar-panel"
            points={`${panelPositionX},${panelPositionY} ${panelPositionX + 54},${panelPositionY + 29} ${panelPositionX + 81},${panelPositionY + 15} ${panelPositionX + 27},${panelPositionY - 14}`}
          />
          <line
            className="fallback-panel-grid"
            x1={panelPositionX + 27}
            x2={panelPositionX + 81}
            y1={panelPositionY + 14}
            y2={panelPositionY + 43}
          />
        </g>
      ))}
      <text className="fallback-map-label" x="132" y="421">PV ARRAY / A-07</text>
    </g>
  )
}

function WindFarm() {
  const turbinePositions = [
    [666, 205, 48],
    [733, 241, 42],
    [794, 274, 37],
  ] as const

  return (
    <g className="fallback-infrastructure fallback-wind-site">
      {turbinePositions.map(([turbinePositionX, turbinePositionY, turbineHeight]) => {
        const turbineHubY = turbinePositionY - turbineHeight

        return (
          <g className="fallback-turbine" key={`${turbinePositionX}-${turbinePositionY}`}>
            <line
              className="fallback-turbine-mast"
              x1={turbinePositionX}
              x2={turbinePositionX}
              y1={turbineHubY}
              y2={turbinePositionY}
            />
            <circle className="fallback-turbine-hub" cx={turbinePositionX} cy={turbineHubY} r="4" />
            <path
              className="fallback-turbine-blades"
              d={`M${turbinePositionX} ${turbineHubY} l-5 -27 M${turbinePositionX} ${turbineHubY} l26 10 M${turbinePositionX} ${turbineHubY} l-20 18`}
            />
          </g>
        )
      })}
      <text className="fallback-map-label" x="671" y="308">WIND FIELD / W-12</text>
    </g>
  )
}

function WetlandReserve() {
  return (
    <g className="fallback-infrastructure fallback-wetland-site">
      <path
        className="fallback-wetland-water"
        d="M622 354 C661 330 694 350 722 347 C756 342 786 363 826 361 L862 382 L751 442 L610 369 Z"
      />
      <path className="fallback-wetland-channel" d="M634 365 C678 356 701 378 744 371 C782 365 812 381 841 383" />
      <path className="fallback-reeds" d="M684 371 l-4 -22 m8 23 l5 -26 m64 54 l-3 -25 m8 22 l7 -25 m37 11 l-1 -23" />
      <circle className="fallback-wetland-island" cx="735" cy="393" r="17" />
      <text className="fallback-map-label" x="693" y="459">WETLAND / R-04</text>
    </g>
  )
}

function RouteOverlay({ riskState }: { riskState: RiskState }) {
  const routeNodePositions = [
    [194, 301],
    [353, 263],
    [528, 271],
    [704, 323],
    [827, 302],
  ] as const

  return (
    <g className={`fallback-route fallback-route-${riskState}`}>
      <path className="fallback-route-shadow" d="M194 301 C282 213 389 245 466 248 S627 296 704 323 S782 316 827 302" />
      <path className="fallback-route-line" d="M194 294 C282 206 389 238 466 241 S627 289 704 316 S782 309 827 295" />
      {routeNodePositions.map(([routeNodeX, routeNodeY], routeNodeIndex) => (
        <g key={`${routeNodeX}-${routeNodeY}`}>
          <circle className="fallback-route-node" cx={routeNodeX} cy={routeNodeY - 7} r="5" />
          {riskState === 'blocked' && routeNodeIndex === 2 ? (
            <path className="fallback-route-block" d={`M${routeNodeX - 12} ${routeNodeY - 19} l24 24 m0 -24 l-24 24`} />
          ) : null}
        </g>
      ))}
    </g>
  )
}

function SnapshotMarker({ position }: { position: readonly [number, number] }) {
  const [markerPositionX, markerPositionY] = position

  return (
    <g
      className="fallback-snapshot-marker"
      transform={`translate(${markerPositionX} ${markerPositionY})`}
    >
      <path d="M-24 -14 v-10 h10 M14 -24 h10 v10 M24 14 v10 h-10 M-14 24 h-10 v-10" />
      <circle cx="0" cy="0" r="4" />
      <line x1="-11" x2="11" y1="0" y2="0" />
      <line x1="0" x2="0" y1="-11" y2="11" />
      <text x="31" y="4">SNAPSHOT</text>
    </g>
  )
}

function formatMetric(value: number | null | undefined, digits = 1): string {
  return value !== null && value !== undefined && Number.isFinite(value)
    ? value.toFixed(digits)
    : '—'
}

function createSnapshotIdentifier(
  scenarioCode: string,
  selectedTimeLabel: string,
  providedSnapshotId: string | undefined,
): string {
  if (providedSnapshotId?.trim()) {
    return providedSnapshotId.trim()
  }

  const normalizedTimeLabel = selectedTimeLabel.trim().replace(/\s+/g, ' ') || 'PENDING'
  return `${scenarioCode} / ${normalizedTimeLabel}`
}

export default function SandboxFallback({
  mission,
  weatherPoint,
  riskPoint,
  primaryWindow,
  alternativeWindows,
  scenarioId,
  isAnalysisCurrent,
  isSelectedTimeVerified,
  onSelectDistrict,
  onViewLevelChange,
  selectedTimeLabel,
  viewLevel,
  quality = 'static',
  snapshotId,
  className = '',
}: SandboxFallbackProps) {
  const titleId = useId()
  const descriptionId = useId()
  const scenarioVisual = SCENARIO_VISUALS[scenarioId]
  const activeDistrict = getCityDistrict(scenarioId)
  const staticViewBox = getStaticCityViewBox(viewLevel, scenarioId)
  const riskState = isAnalysisCurrent ? riskPoint?.state ?? 'unknown' : 'unknown'
  const selectedRiskCanUseVerifiedRoute = riskState === 'blocked'
    || riskState === 'unknown'
    || isSelectedTimeVerified
  const routeState: RiskState = isAnalysisCurrent && selectedRiskCanUseVerifiedRoute
    ? riskState
    : 'unknown'
  const snapshotIdentifier = createSnapshotIdentifier(
    scenarioVisual.code,
    selectedTimeLabel,
    snapshotId,
  )
  const visibilityKilometers = weatherPoint?.visibility !== null
    && weatherPoint?.visibility !== undefined
    ? weatherPoint.visibility / 1000
    : null
  const routeDescription = isAnalysisCurrent && !isSelectedTimeVerified
    && (riskState === 'safe' || riskState === 'caution')
    ? '该小时未触发阻断，但不在已校核任务窗口内；灰色虚线不可执行'
    : isAnalysisCurrent
      ? RISK_DESCRIPTIONS[routeState]
    : '确认任务参数后生成航路状态'
  const componentClassName = [
    'sandbox-fallback',
    `sandbox-fallback-${routeState}`,
    `sandbox-fallback-scenario-${scenarioId}`,
    className,
  ].filter(Boolean).join(' ')

  return (
    <section
      aria-label="低空城市静态等轴测沙盘"
      className={componentClassName}
      data-quality={quality}
      data-risk-state={routeState}
      data-scenario-id={scenarioId}
      data-view-level={viewLevel}
    >
      <svg
        aria-describedby={descriptionId}
        aria-labelledby={titleId}
        className={`sandbox-fallback-map focus-${scenarioVisual.focus}`}
        preserveAspectRatio="xMidYMid slice"
        role="img"
        viewBox={staticViewBox}
      >
        <title id={titleId}>{SYNTHETIC_CITY_NAME}静态等轴测城市沙盘</title>
        <desc id={descriptionId}>
          连续合成城市全域，包含光伏阵列、风机、湿地保护区和{RISK_LABELS[routeState]}状态的低空航路。
        </desc>

        <rect className="fallback-map-background" width="960" height="540" />
        <path className="fallback-contour fallback-contour-one" d="M-20 145 C167 65 269 111 408 81 S703 73 988 143" />
        <path className="fallback-contour fallback-contour-two" d="M-10 415 C180 346 279 426 454 385 S732 342 984 409" />
        <polygon className="fallback-city-base" points="480,55 907,276 480,497 53,276" />
        <polygon className="fallback-city-grid" points="480,76 868,276 480,476 92,276" />
        <path className="fallback-road fallback-road-primary" d="M128 302 L479 120 L836 305" />
        <path className="fallback-road" d="M205 354 L560 169 L764 274 L408 459" />
        <path className="fallback-road" d="M260 170 L637 366" />
        <path className="fallback-road-center" d="M142 302 L479 127 L822 305" />

        <SolarArray />
        <WindFarm />
        <WetlandReserve />

        <g className="fallback-buildings">
          {BUILDING_DEFINITIONS.map((buildingDefinition) => (
            <IsometricBuilding
              depth={buildingDefinition.depth}
              height={buildingDefinition.height}
              highlighted={buildingDefinition.highlighted}
              key={`${buildingDefinition.originX}-${buildingDefinition.originY}`}
              originX={buildingDefinition.originX}
              originY={buildingDefinition.originY}
              width={buildingDefinition.width}
            />
          ))}
        </g>

        <RouteOverlay riskState={routeState} />
        <SnapshotMarker position={scenarioVisual.snapshotPosition} />

        <g className="fallback-map-north" aria-hidden="true">
          <circle cx="887" cy="72" r="23" />
          <path d="M887 55 L893 76 L887 72 L881 76 Z" />
          <text x="887" y="49">N</text>
        </g>
        <g className="fallback-map-scale" aria-hidden="true">
          <path d="M70 480 v8 h86 v-8" />
          <text x="70" y="504">2.5 KM</text>
        </g>
      </svg>

      <div className="sandbox-fallback-shade" aria-hidden="true" />

      <header className="sandbox-fallback-header">
        <div className="sandbox-fallback-title">
          <span>STATIC SEAMLESS CITY TWIN / {scenarioVisual.code}</span>
          <h2>{SYNTHETIC_CITY_NAME}</h2>
          <p>当前聚焦：{activeDistrict.districtName} / {mission.location} · {SYNTHETIC_CITY_DISCLAIMER}</p>
        </div>
        <div className="sandbox-fallback-snapshot">
          <span>NON-LIVE SNAPSHOT</span>
          <strong>{snapshotIdentifier}</strong>
          <small>SVG / CSS · {quality.toUpperCase()} PROFILE</small>
        </div>
      </header>

      <div className="sandbox-fallback-metrics" aria-label="气象快照">
        <div><span>持续风</span><strong>{formatMetric(weatherPoint?.windSpeed)}</strong><small>m/s</small></div>
        <div><span>阵风</span><strong>{formatMetric(weatherPoint?.windGust)}</strong><small>m/s</small></div>
        <div><span>降水</span><strong>{formatMetric(weatherPoint?.precipitation)}</strong><small>mm/h</small></div>
        <div><span>能见度</span><strong>{formatMetric(visibilityKilometers)}</strong><small>km</small></div>
      </div>

      <nav aria-label="静态城市沙盘导航" className="sandbox-fallback-navigation">
        <div className="sandbox-fallback-view-controls" role="group" aria-label="空间层级">
          {([
            ['city', '全城'],
            ['district', '片区'],
            ['site', '场地'],
            ['corridor', '航路'],
            ['weather', '气象'],
          ] as const).map(([viewOptionId, viewOptionLabel]) => (
            <button
              aria-pressed={viewLevel === viewOptionId}
              className={viewLevel === viewOptionId ? 'active' : ''}
              key={viewOptionId}
              onClick={() => onViewLevelChange(viewOptionId)}
              type="button"
            >
              {viewOptionLabel}
            </button>
          ))}
        </div>
        <div className="sandbox-fallback-district-controls" role="group" aria-label="城市片区">
          {CITY_DISTRICTS.map((district) => (
            <button
              aria-pressed={district.scenarioId === scenarioId}
              className={district.scenarioId === scenarioId ? 'active' : ''}
              key={district.scenarioId}
              onClick={() => onSelectDistrict(district.scenarioId)}
              type="button"
            >
              {district.districtName}
            </button>
          ))}
        </div>
      </nav>

      <aside className="sandbox-fallback-route-card" aria-live="polite">
        <div className="sandbox-fallback-route-heading">
          <span>ROUTE STATE</span>
          <i aria-hidden="true" />
        </div>
        <strong>{isAnalysisCurrent ? RISK_LABELS[routeState] : '等待分析'}</strong>
        <p>{routeDescription}</p>
        <div className="sandbox-fallback-route-stats">
          <span><b>{primaryWindow ? 1 : 0}</b> 主窗口</span>
          <span><b>{alternativeWindows.length}</b> 备选</span>
          <span><b>{riskPoint?.score ?? '—'}</b> 风险分</span>
        </div>
      </aside>
    </section>
  )
}
