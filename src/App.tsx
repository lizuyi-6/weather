import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import './App.css'
import { demoScenarios, demoWeatherAdapter, getDemoScenario } from './adapters/demoWeather'
import type { DemoScenarioId } from './adapters/demoWeather'
import {
  isLiveWeatherModeRequested,
  tianjiWeatherAdapter,
} from './adapters/tianjiWeather'
import type { ForecastSourceMetadata } from './adapters/weatherAdapter'
import { requestForecastWithPolicy } from './adapters/weatherAdapter'
import {
  buildMissionPlan,
  WEATHEROPS_RULESET_VERSION,
} from './application/missionPlan'
import { parseMissionPrompt } from './application/missionParser'
import SandboxFallback from './components/SandboxFallback'
import { SandboxErrorBoundary } from './components/SandboxErrorBoundary'
import { TimeDirector } from './components/TimeDirector'
import { WeatherTrendChart } from './components/WeatherVisuals'
import type { CityViewLevel } from './components/cityWorldModel'
import { evaluateRiskPoints } from './domain/riskEngine'
import type {
  Mission,
  OperationWindow,
  RiskEvidence,
  RiskPoint,
  WeatherPoint,
  WindowSelection,
} from './domain/model'
import { searchOperationWindows } from './domain/windowSearch'
import { useSandboxCapability } from './hooks/useSandboxCapability'

const CitySandbox = lazy(() => import('./components/CitySandbox'))

type WorkspaceState = 'ready' | 'awaiting-confirmation' | 'evaluating' | 'no-window' | 'error'

const RULESET_VERSION = WEATHEROPS_RULESET_VERSION

interface AnalysisSnapshot {
  mission: Mission
  weatherPoints: readonly WeatherPoint[]
  forecastSource: ForecastSourceMetadata
  riskPoints: readonly RiskPoint[]
  windowSelection: WindowSelection
  generatedAt: string
  requestId: number
}

const EMPTY_WINDOW_SELECTION: WindowSelection = {
  primary: null,
  alternatives: [],
  blockedSummary: [],
  nextSearchSuggestion: null,
}
const EMPTY_RISK_POINTS: readonly RiskPoint[] = []

const riskStateLabels: Record<RiskPoint['state'], string> = {
  safe: '推荐',
  caution: '谨慎',
  blocked: '禁止',
  unknown: '未知',
}

function formatTime(timestamp: string): string {
  const date = new Date(timestamp)
  if (!Number.isFinite(date.getTime())) return '--:--'

  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Shanghai',
  }).format(date)
}

function formatDateTime(timestamp: string): string {
  const date = new Date(timestamp)
  if (!Number.isFinite(date.getTime())) return '未填写'

  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Shanghai',
  }).format(date)
}

function formatWindow(window: OperationWindow): string {
  return `${formatTime(window.operationStart)} - ${formatTime(window.operationEnd)}`
}

function toDateTimeLocalValue(timestamp: string): string {
  return timestamp.slice(0, 16)
}

function fromDateTimeLocalValue(value: string): string {
  return value ? `${value}:00+08:00` : ''
}

function cloneMission(mission: Mission): Mission {
  return {
    ...mission,
    deviceProfile: { ...mission.deviceProfile },
  }
}

function createUpcomingLiveDesiredStart(currentTimestamp = Date.now()): string {
  const planningLeadTimeMilliseconds = 60 * 60 * 1_000
  const quarterHourMilliseconds = 15 * 60 * 1_000
  const candidateTimestamp = Math.ceil(
    (currentTimestamp + planningLeadTimeMilliseconds) / quarterHourMilliseconds,
  ) * quarterHourMilliseconds
  const chinaStandardTime = new Date(candidateTimestamp + 8 * 60 * 60 * 1_000)

  return `${chinaStandardTime.toISOString().slice(0, 19)}+08:00`
}

function prepareMissionForWeatherMode(mission: Mission, liveWeatherIsEnabled: boolean): Mission {
  const missionCopy = cloneMission(mission)

  if (liveWeatherIsEnabled) {
    missionCopy.desiredStart = createUpcomingLiveDesiredStart()
  }

  return missionCopy
}

function doesRiskPointOverlapProtectedWindow(
  riskPoint: RiskPoint,
  operationWindow: OperationWindow,
): boolean {
  const riskStartMilliseconds = Date.parse(riskPoint.timestamp)
  const riskEndMilliseconds = Date.parse(riskPoint.validTo)
  const protectedStartMilliseconds = Date.parse(operationWindow.protectedStart)
  const protectedEndMilliseconds = Date.parse(operationWindow.protectedEnd)
  const intervalBounds = [
    riskStartMilliseconds,
    riskEndMilliseconds,
    protectedStartMilliseconds,
    protectedEndMilliseconds,
  ]

  return intervalBounds.every(Number.isFinite)
    && riskStartMilliseconds < protectedEndMilliseconds
    && riskEndMilliseconds > protectedStartMilliseconds
}

function validateMissionDraft(mission: Mission): readonly string[] {
  const validationMessages: string[] = []
  const numericRules: readonly [number, string, (value: number) => boolean][] = [
    [mission.operationDurationMinutes, '任务时长必须为有限正数。', (value) => value > 0],
    [mission.bufferBeforeMinutes, '起飞前缓冲必须为有限非负数。', (value) => value >= 0],
    [mission.bufferAfterMinutes, '返航缓冲必须为有限非负数。', (value) => value >= 0],
    [mission.deviceProfile.maxWind, '最大持续风速必须为有限正数。', (value) => value > 0],
    [mission.deviceProfile.maxGust, '最大阵风必须为有限正数。', (value) => value > 0],
    [mission.deviceProfile.precipitationLimit, '降水限制必须为有限非负数。', (value) => value >= 0],
    [mission.deviceProfile.visibilityMin, '最低能见度必须为有限正数。', (value) => value > 0],
    [mission.deviceProfile.thresholdMargin, '阈值余量必须在 0 到 0.5 之间。', (value) => value > 0 && value <= 0.5],
  ]

  if (!mission.location.trim()) validationMessages.push('任务地点不能为空。')
  if (!Number.isFinite(Date.parse(mission.desiredStart))) validationMessages.push('期望开始时间无效。')

  for (const [numericValue, validationMessage, isValid] of numericRules) {
    if (!Number.isFinite(numericValue) || !isValid(numericValue)) {
      validationMessages.push(validationMessage)
    }
  }

  if (
    !Number.isFinite(mission.deviceProfile.temperatureMin)
    || !Number.isFinite(mission.deviceProfile.temperatureMax)
    || mission.deviceProfile.temperatureMin >= mission.deviceProfile.temperatureMax
  ) {
    validationMessages.push('设备最低温度必须小于最高温度。')
  }

  return validationMessages
}

function formatEvidenceActual(evidence: RiskEvidence): string {
  if (evidence.actual === null) {
    return '缺失'
  }

  if (typeof evidence.actual === 'number') {
    return `${evidence.actual.toFixed(1)}${evidence.unit ? ` ${evidence.unit}` : ''}`
  }

  return String(evidence.actual)
}

function formatEvidenceThreshold(evidence: RiskEvidence): string {
  if (evidence.threshold === null || evidence.threshold === undefined) {
    return '完整性检查'
  }

  return `${String(evidence.threshold)}${evidence.unit ? ` ${evidence.unit}` : ''}`
}

function calculateDecisionLabel(
  workspaceState: WorkspaceState,
  primaryWindow: OperationWindow | null,
  mission: Mission,
): string {
  if (workspaceState === 'awaiting-confirmation') return '等待参数确认'
  if (workspaceState === 'evaluating') return '正在计算窗口'
  if (workspaceState === 'error') return '分析暂不可用'
  if (!primaryWindow) return '不建议执行'

  const desiredStartMilliseconds = new Date(mission.desiredStart).getTime()
  const recommendedStartMilliseconds = new Date(primaryWindow.operationStart).getTime()
  const startDifferenceMinutes = Math.abs(recommendedStartMilliseconds - desiredStartMilliseconds) / 60_000

  if (startDifferenceMinutes >= 60) return '建议改期执行'
  return primaryWindow.state === 'caution' ? '谨慎执行' : '推荐执行'
}

function App() {
  const initialScenario = getDemoScenario('recommended')
  const liveWeatherIsEnabled = typeof window !== 'undefined'
    && isLiveWeatherModeRequested(window.location.search)
  const sandboxCapability = useSandboxCapability()
  const [activeScenarioId, setActiveScenarioId] = useState<DemoScenarioId>(initialScenario.id)
  const [missionPrompt, setMissionPrompt] = useState(initialScenario.prompt)
  const [mission, setMission] = useState<Mission>(() => (
    prepareMissionForWeatherMode(initialScenario.mission, liveWeatherIsEnabled)
  ))
  const [weatherPoints, setWeatherPoints] = useState<readonly WeatherPoint[]>(initialScenario.weatherPoints)
  const [forecastSource, setForecastSource] = useState<ForecastSourceMetadata>(initialScenario.source)
  const [workspaceState, setWorkspaceState] = useState<WorkspaceState>('awaiting-confirmation')
  const [analysisSnapshot, setAnalysisSnapshot] = useState<AnalysisSnapshot | null>(null)
  const [selectedTimestamp, setSelectedTimestamp] = useState<string | null>(null)
  const [operatorChecks, setOperatorChecks] = useState<readonly boolean[]>([false, false, false, false, false])
  const [notification, setNotification] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isCinemaMode, setIsCinemaMode] = useState(false)
  const [isMissionEditorOpen, setIsMissionEditorOpen] = useState(false)
  const [sandboxRuntimeFailed, setSandboxRuntimeFailed] = useState(false)
  const [cityViewLevel, setCityViewLevel] = useState<CityViewLevel>('city')
  const requestSequence = useRef(0)
  const activeRequestController = useRef<AbortController | null>(null)
  const missionEditorDialogReference = useRef<HTMLElement | null>(null)
  const missionEditorTriggerReference = useRef<HTMLButtonElement | null>(null)

  const riskPoints = analysisSnapshot?.riskPoints ?? EMPTY_RISK_POINTS
  const windowSelection = analysisSnapshot?.windowSelection ?? EMPTY_WINDOW_SELECTION
  const resultMission = analysisSnapshot?.mission ?? mission
  const resultWeatherPoints = analysisSnapshot?.weatherPoints ?? weatherPoints
  const resultForecastSource = analysisSnapshot?.forecastSource ?? forecastSource
  const sourceStatusTitle = liveWeatherIsEnabled
    ? '中科天机 / 15分钟预报'
    : '数字沙盘 / 演示快照'
  const sourceStatusDetail = liveWeatherIsEnabled && !analysisSnapshot
    ? `${mission.location} · 确认后请求实时预报`
    : `${resultForecastSource.locationName} · 数据时间 ${formatDateTime(resultForecastSource.issuedAt)}`
  const weatherResolutionLabel = liveWeatherIsEnabled ? '15MIN' : '1H'
  const weatherModeLabel = liveWeatherIsEnabled ? 'LIVE API / 能见度待核验' : 'SNAPSHOT / 非实时'

  const primaryWindow = windowSelection.primary
  const selectedRiskPoint = riskPoints.find((riskPoint) => riskPoint.timestamp === selectedTimestamp)
    ?? riskPoints.find((riskPoint) => primaryWindow
      && new Date(riskPoint.timestamp).getTime() <= new Date(primaryWindow.operationStart).getTime()
      && new Date(riskPoint.validTo).getTime() > new Date(primaryWindow.operationStart).getTime())
    ?? riskPoints[0]
  const selectedWeatherPoint = resultWeatherPoints.find((weatherPoint) => weatherPoint.timestamp === selectedRiskPoint?.timestamp)
  const sandboxWeatherPoint = selectedWeatherPoint
    ?? resultWeatherPoints.find((weatherPoint) => {
      const weatherStartMilliseconds = Date.parse(weatherPoint.timestamp)
      const weatherEndMilliseconds = weatherStartMilliseconds + 60 * 60 * 1_000
      const desiredStartMilliseconds = Date.parse(mission.desiredStart)
      return weatherStartMilliseconds <= desiredStartMilliseconds
        && weatherEndMilliseconds > desiredStartMilliseconds
    })
    ?? resultWeatherPoints[0]
    ?? null
  const decisionLabel = calculateDecisionLabel(workspaceState, primaryWindow, resultMission)
  const isResultCurrent = analysisSnapshot !== null
    && (workspaceState === 'ready' || workspaceState === 'no-window')
  const selectedTimeHasVerifiedWindow = isResultCurrent
    && selectedRiskPoint !== undefined
    && [primaryWindow, ...windowSelection.alternatives].some((operationWindow) => (
      operationWindow !== null
      && doesRiskPointOverlapProtectedWindow(selectedRiskPoint, operationWindow)
    ))
  const handleSandboxRenderingFailure = useCallback(() => {
    setSandboxRuntimeFailed(true)
    setNotification('WebGL 运行中断，已切换到静态等轴测沙盘')
  }, [])

  const riskCounts = useMemo(() => {
    return riskPoints.reduce(
      (counts, riskPoint) => ({ ...counts, [riskPoint.state]: counts[riskPoint.state] + 1 }),
      { safe: 0, caution: 0, blocked: 0, unknown: 0 },
    )
  }, [riskPoints])

  useEffect(() => {
    if (!selectedTimestamp && selectedRiskPoint) setSelectedTimestamp(selectedRiskPoint.timestamp)
  }, [selectedRiskPoint, selectedTimestamp])

  useEffect(() => {
    if (!notification) return
    const timeoutId = window.setTimeout(() => setNotification(null), 2600)
    return () => window.clearTimeout(timeoutId)
  }, [notification])

  useEffect(() => {
    setSandboxRuntimeFailed(false)
  }, [activeScenarioId, sandboxCapability.quality])

  useEffect(() => {
    if (!isMissionEditorOpen) return

    missionEditorDialogReference.current
      ?.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled)')
      ?.focus()

    const handleEscapeKey = (keyboardEvent: KeyboardEvent) => {
      if (keyboardEvent.key === 'Escape') closeMissionEditor()
    }
    window.addEventListener('keydown', handleEscapeKey)
    return () => window.removeEventListener('keydown', handleEscapeKey)
  }, [isMissionEditorOpen])

  function closeMissionEditor(): void {
    setIsMissionEditorOpen(false)
    window.setTimeout(() => missionEditorTriggerReference.current?.focus(), 0)
  }

  function handleMissionEditorKeyboardNavigation(
    keyboardEvent: ReactKeyboardEvent<HTMLElement>,
  ): void {
    if (keyboardEvent.key !== 'Tab') return

    const dialogElement = missionEditorDialogReference.current
    if (!dialogElement) return

    const focusableElements = Array.from(dialogElement.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
    ))
    const firstFocusableElement = focusableElements[0]
    const lastFocusableElement = focusableElements.at(-1)
    if (!firstFocusableElement || !lastFocusableElement) return

    if (keyboardEvent.shiftKey && document.activeElement === firstFocusableElement) {
      keyboardEvent.preventDefault()
      lastFocusableElement.focus()
    } else if (!keyboardEvent.shiftKey && document.activeElement === lastFocusableElement) {
      keyboardEvent.preventDefault()
      firstFocusableElement.focus()
    }
  }

  function markResultsOutdated(): void {
    requestSequence.current += 1
    activeRequestController.current?.abort()
    activeRequestController.current = null
    setAnalysisSnapshot(null)
    setWorkspaceState('awaiting-confirmation')
    setSelectedTimestamp(null)
    setOperatorChecks([false, false, false, false, false])
    setErrorMessage(null)
  }

  function updateMission(nextMission: Mission): void {
    setMission(nextMission)
    markResultsOutdated()
  }

  function handleScenarioSelection(
    scenarioId: DemoScenarioId,
    nextViewLevel: CityViewLevel = 'site',
  ): void {
    requestSequence.current += 1
    activeRequestController.current?.abort()
    activeRequestController.current = null
    const scenario = getDemoScenario(scenarioId)
    setActiveScenarioId(scenarioId)
    setCityViewLevel(nextViewLevel)
    setMissionPrompt(scenario.prompt)
    setMission(prepareMissionForWeatherMode(scenario.mission, liveWeatherIsEnabled))
    setWeatherPoints(scenario.weatherPoints)
    setForecastSource(scenario.source)
    setAnalysisSnapshot(null)
    setSelectedTimestamp(null)
    setOperatorChecks([false, false, false, false, false])
    setWorkspaceState('awaiting-confirmation')
    setErrorMessage(null)
    setNotification(`已载入“${scenario.name}”场景，请确认参数后运行分析`)
  }

  function handleParseMission(): void {
    const parseResult = parseMissionPrompt(missionPrompt, mission)
    setMission(parseResult.mission)
    markResultsOutdated()
    setNotification(parseResult.unresolvedFields.length > 0
      ? `已提取 ${parseResult.parsedFields.length} 项参数，其余字段沿用表单值，请逐项确认`
      : '已提取全部任务参数，请核对后确认')
  }

  async function handleAnalyzeMission(): Promise<void> {
    const validationMessages = validateMissionDraft(mission)
    if (validationMessages.length > 0) {
      setAnalysisSnapshot(null)
      setWorkspaceState('error')
      setErrorMessage(validationMessages.join(' '))
      return
    }

    activeRequestController.current?.abort()
    const requestController = new AbortController()
    activeRequestController.current = requestController
    requestSequence.current += 1
    const currentRequestId = requestSequence.current
    const missionSnapshot = cloneMission(mission)

    setAnalysisSnapshot(null)
    setWorkspaceState('evaluating')
    setErrorMessage(null)

    try {
      const forecastDataset = await requestForecastWithPolicy(
        liveWeatherIsEnabled ? tianjiWeatherAdapter : demoWeatherAdapter,
        { mission: missionSnapshot, scenarioId: activeScenarioId },
        requestController.signal,
        {
          timeoutMilliseconds: liveWeatherIsEnabled ? 15_000 : 4_000,
          maximumAttempts: 2,
        },
      )

      if (currentRequestId !== requestSequence.current || requestController.signal.aborted) {
        return
      }

      if (forecastDataset.source.freshness !== 'valid') {
        throw new Error(
          `气象数据已过期或不可用（起报时间 ${formatDateTime(forecastDataset.source.issuedAt)}），`
            + '系统不会生成执行建议。请稍后重试，等待供应商下一次滚动更新。',
        )
      }

      const latestRiskPoints = evaluateRiskPoints(
        forecastDataset.weatherPoints,
        missionSnapshot.deviceProfile,
      )
      const latestSelection = searchOperationWindows(
        forecastDataset.weatherPoints,
        missionSnapshot,
      )
      const selectionValidationErrors = 'validationErrors' in latestSelection
        && Array.isArray(latestSelection.validationErrors)
        ? latestSelection.validationErrors
        : []

      if (selectionValidationErrors.length > 0) {
        throw new Error(selectionValidationErrors.map((validationError) => {
          return typeof validationError === 'string'
            ? validationError
            : String((validationError as { message?: unknown }).message ?? '任务参数无效。')
        }).join(' '))
      }

      const generatedAt = new Date().toISOString()
      setWeatherPoints(forecastDataset.weatherPoints)
      setForecastSource(forecastDataset.source)
      setAnalysisSnapshot({
        mission: missionSnapshot,
        weatherPoints: forecastDataset.weatherPoints,
        forecastSource: forecastDataset.source,
        riskPoints: latestRiskPoints,
        windowSelection: latestSelection,
        generatedAt,
        requestId: currentRequestId,
      })
      setWorkspaceState(latestSelection.primary ? 'ready' : 'no-window')
      const recommendedStartMilliseconds = latestSelection.primary
        ? Date.parse(latestSelection.primary.operationStart)
        : Number.NaN
      const selectedPoint = latestSelection.primary
        ? latestRiskPoints.find((riskPoint) => {
            return Date.parse(riskPoint.timestamp) <= recommendedStartMilliseconds
              && Date.parse(riskPoint.validTo) > recommendedStartMilliseconds
          })
        : latestRiskPoints.find((riskPoint) => {
            return riskPoint.state === 'blocked' || riskPoint.state === 'unknown'
          })
      setSelectedTimestamp(selectedPoint?.timestamp ?? latestRiskPoints[0]?.timestamp ?? null)
      setNotification(latestSelection.primary
        ? '风险计算完成，已生成主窗口与备选方案'
        : liveWeatherIsEnabled
          ? '实时计算完成：能见度未由供应商提供，当前无法生成已校核窗口'
          : '计算完成：未来 24 小时无可用连续窗口')
    } catch (error) {
      if (currentRequestId !== requestSequence.current || requestController.signal.aborted) {
        return
      }

      setAnalysisSnapshot(null)
      setWorkspaceState('error')
      setErrorMessage(error instanceof Error ? error.message : '气象分析失败，请重试')
    } finally {
      if (activeRequestController.current === requestController) {
        activeRequestController.current = null
      }
    }
  }

  async function handleCopySummary(): Promise<void> {
    if (!isResultCurrent || !analysisSnapshot) {
      setErrorMessage('当前结果尚未确认，不能复制正式决策摘要。')
      return
    }

    const summary = primaryWindow
      ? `${formatDateTime(primaryWindow.operationStart)}，${resultMission.location} ${resultMission.taskType}：${decisionLabel}，主窗口 ${formatWindow(primaryWindow)}。${primaryWindow.reasons.join('；')}。数据时间 ${formatDateTime(resultForecastSource.issuedAt)}。气象决策辅助，不构成飞行许可或安全保证。`
      : `${resultMission.location} ${resultMission.taskType}：未来 24 小时不建议执行。${windowSelection.blockedSummary.join('；')}。数据时间 ${formatDateTime(resultForecastSource.issuedAt)}。气象决策辅助，不构成飞行许可或安全保证。`

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summary)
      } else {
        const fallbackTextarea = document.createElement('textarea')
        fallbackTextarea.value = summary
        fallbackTextarea.style.position = 'fixed'
        fallbackTextarea.style.opacity = '0'
        document.body.appendChild(fallbackTextarea)
        fallbackTextarea.select()
        const copySucceeded = document.execCommand('copy')
        fallbackTextarea.remove()
        if (!copySucceeded) throw new Error('浏览器未授权剪贴板写入。')
      }
      setNotification('决策摘要已复制')
    } catch (error) {
      setErrorMessage(error instanceof Error ? `复制失败：${error.message}` : '复制失败，请手动记录摘要。')
    }
  }

  function handleDownloadJson(): void {
    if (!isResultCurrent || !analysisSnapshot) {
      setErrorMessage('当前结果尚未确认，不能导出正式任务方案。')
      return
    }

    const exportPayload = buildMissionPlan({
      decision: primaryWindow ? decisionLabel : '不建议执行',
      resultGeneratedAt: analysisSnapshot.generatedAt,
      exportedAt: new Date().toISOString(),
      mission: resultMission,
      source: resultForecastSource,
      weatherPoints: resultWeatherPoints,
      riskPoints,
      windowSelection,
      checklist: checklistItems.map((label, index) => ({
        label,
        checked: operatorChecks[index] ?? false,
      })),
    })

    try {
      const fileBlob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' })
      const downloadUrl = URL.createObjectURL(fileBlob)
      const downloadAnchor = document.createElement('a')
      downloadAnchor.href = downloadUrl
      downloadAnchor.download = `weatherops-${activeScenarioId}-${Date.now()}.json`
      downloadAnchor.click()
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 0)
      setNotification('结构化任务方案已导出')
    } catch (error) {
      setErrorMessage(error instanceof Error ? `导出失败：${error.message}` : '导出失败，请复制决策摘要。')
    }
  }

  const availableEvidence = selectedRiskPoint?.evidence ?? primaryWindow?.evidence ?? []
  const evidenceForDecision = availableEvidence
    .filter((evidence) => evidence.outcome !== 'safe')
    .concat(availableEvidence.filter((evidence) => evidence.outcome === 'safe'))
    .slice(0, 5)
  const missionCardEvidenceSource = primaryWindow?.evidence ?? selectedRiskPoint?.evidence ?? []
  const missionCardEvidence = missionCardEvidenceSource
    .filter((evidence) => evidence.outcome !== 'safe')
    .concat(missionCardEvidenceSource.filter((evidence) => evidence.outcome === 'safe'))
    .slice(0, 5)

  const checklistItems = [
    '已复核任务地点与现场空域要求',
    '已核对现场风况与预报趋势',
    '已确认电池及返航安全余量',
    '已设置气象中止阈值',
    '已指定现场观察与联络人员',
  ]
  const decisionStatusCode = workspaceState === 'awaiting-confirmation'
    ? 'PENDING'
    : workspaceState === 'evaluating'
      ? 'CALCULATING'
      : workspaceState === 'error'
        ? 'UNAVAILABLE'
        : workspaceState === 'no-window'
          ? 'NO-GO'
          : primaryWindow?.state === 'caution'
            ? 'CAUTION'
            : 'GO WINDOW'
  const selectedSandboxTimeLabel = selectedRiskPoint
    ? formatTime(selectedRiskPoint.timestamp)
    : '待分析'
  const staticSandbox = (
    <SandboxFallback
      alternativeWindows={windowSelection.alternatives}
      isAnalysisCurrent={isResultCurrent}
      isSelectedTimeVerified={selectedTimeHasVerifiedWindow}
      mission={mission}
      onSelectDistrict={(scenarioId) => handleScenarioSelection(scenarioId, 'district')}
      onViewLevelChange={setCityViewLevel}
      primaryWindow={primaryWindow}
      quality="static"
      riskPoint={isResultCurrent ? selectedRiskPoint ?? null : null}
      scenarioId={activeScenarioId}
      selectedTimeLabel={selectedSandboxTimeLabel}
      viewLevel={cityViewLevel}
      weatherPoint={sandboxWeatherPoint}
    />
  )

  return (
    <div className={`app-shell ${isCinemaMode ? 'cinema-mode' : ''}`}>
      <header className="command-bar">
        <div className="brand-block">
          <div className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32"><path d="M5 20.5 16 5l11 15.5-5.2-1.6L16 27l-5.8-8.1L5 20.5Z" /><path d="m10.2 18.9 5.8-2.1 5.8 2.1" /></svg>
          </div>
          <div><strong>WEATHEROPS</strong><span>城市低空数字孪生平台</span></div>
        </div>

        <div className="mission-context">
          <span className="context-kicker">AIRSPACE SIMULATION</span>
          <strong>{mission.location}</strong>
          <span>{mission.taskType} · UTC+8</span>
        </div>

        <div className="source-status">
          <span className={`status-pulse ${liveWeatherIsEnabled ? 'live' : 'snapshot'}`} />
          <div><strong>{sourceStatusTitle}</strong><span>{sourceStatusDetail}</span></div>
          <button
            aria-pressed={isCinemaMode}
            className="header-action cinema-action"
            onClick={() => setIsCinemaMode((currentMode) => !currentMode)}
            type="button"
          >
            {isCinemaMode ? '退出沉浸' : '沉浸推演'}
          </button>
          <button className="header-action" onClick={() => void handleAnalyzeMission()} type="button">重新计算</button>
        </div>
      </header>

      <main className="workspace-grid">
        <aside className="mission-rail">
          <div className="rail-header">
            <span className="rail-index">01</span>
            <div><span className="eyebrow">MISSION INPUT</span><h1>任务与约束</h1></div>
          </div>

          <section className="rail-section scenario-section">
            <div className="rail-section-title"><span>演示任务</span><small>一键载入</small></div>
            <div className="scenario-list">
              {demoScenarios.map((scenario) => (
                <button
                  className={`scenario-row ${activeScenarioId === scenario.id ? 'active' : ''}`}
                  key={scenario.id}
                  aria-pressed={activeScenarioId === scenario.id}
                  onClick={() => handleScenarioSelection(scenario.id)}
                  type="button"
                >
                  <span className="scenario-number">{scenario.label.split('/')[0]}</span>
                  <span className="scenario-copy"><strong>{scenario.name}</strong><small>{scenario.description}</small></span>
                  <span className={`scenario-outcome ${scenario.id}`}>{scenario.expectedResult}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="rail-section mission-brief-section">
            <div className="rail-section-title">
              <span>当前任务简报</span>
              <small className={workspaceState === 'awaiting-confirmation' ? 'pending-text' : ''}>{workspaceState === 'awaiting-confirmation' ? '待确认' : '已同步'}</small>
            </div>
            <div className="mission-brief">
              <div className="mission-brief-location"><span>地点</span><strong>{mission.location}</strong></div>
              <div className="mission-brief-row"><span>任务</span><strong>{mission.taskType}</strong></div>
              <div className="mission-brief-row"><span>期望</span><strong>{formatDateTime(mission.desiredStart)}</strong></div>
              <div className="mission-brief-row"><span>设备</span><strong>{mission.deviceProfile.name}</strong></div>
            </div>
          </section>

          <section className="rail-section constraint-summary-section">
            <div className="rail-section-title"><span>关键气象约束</span><small>硬限制</small></div>
            <div className="constraint-summary-grid">
              <div><span>持续风</span><strong>{mission.deviceProfile.maxWind}</strong><small>m/s</small></div>
              <div><span>阵风</span><strong>{mission.deviceProfile.maxGust}</strong><small>m/s</small></div>
              <div><span>降水</span><strong>{mission.deviceProfile.precipitationLimit}</strong><small>mm/h</small></div>
              <div><span>能见度</span><strong>{(mission.deviceProfile.visibilityMin / 1000).toFixed(1)}</strong><small>km</small></div>
            </div>
            <button className="secondary-button full-width edit-mission-button" onClick={() => setIsMissionEditorOpen(true)} ref={missionEditorTriggerReference} type="button">编辑完整任务参数</button>
          </section>

          <div className="rail-action-zone">
            <div className={`confirmation-status ${workspaceState}`}>
              <span className="confirmation-indicator" />
              <div><strong>{workspaceState === 'awaiting-confirmation' ? '参数变更待确认' : workspaceState === 'evaluating' ? '正在执行确定性计算' : '参数与结果已同步'}</strong><small>默认值必须确认后才参与安全判断</small></div>
            </div>
            <button className="primary-button full-width" disabled={workspaceState === 'evaluating'} onClick={() => void handleAnalyzeMission()} type="button">{workspaceState === 'evaluating' ? '分析进行中...' : '确认参数并分析'}</button>
          </div>
        </aside>

        <section className="analysis-stage">
          <div className="analysis-context-strip">
            <span><strong>24H</strong> 预报范围</span>
            <span><strong>{weatherResolutionLabel}</strong> 数据分辨率</span>
            <span><strong>{mission.operationDurationMinutes + mission.bufferBeforeMinutes + mission.bufferAfterMinutes}MIN</strong> 保护时长</span>
            <span><strong>{RULESET_VERSION}</strong> 规则版本</span>
            <span><strong>{sandboxCapability.status === 'ready' ? sandboxCapability.quality.toUpperCase() : 'AUTO'}</strong> 图形质量</span>
            <span className={`snapshot-flag ${liveWeatherIsEnabled ? 'live' : ''}`}>
              {weatherModeLabel}
            </span>
          </div>

          {workspaceState === 'evaluating' ? (
            <div className="analysis-progress" role="status">
              <div className="analysis-progress-heading"><span className="eyebrow">DETERMINISTIC PIPELINE</span><h2>正在生成可追溯任务方案</h2><small>所有阶段使用同一任务快照，旧请求无法覆盖当前结论。</small></div>
              <div className="progress-track"><span /></div>
              <div className="progress-steps"><span className="done">01 获取气象数据</span><span className="active">02 逐时风险计算</span><span>03 连续窗口搜索</span><span>04 生成执行建议</span></div>
            </div>
          ) : null}

          {workspaceState === 'error' ? <div className="error-banner" role="alert"><strong>分析未完成</strong><span>{errorMessage}</span><button onClick={() => void handleAnalyzeMission()} type="button">重试分析</button></div> : null}
          {workspaceState === 'awaiting-confirmation' ? <div className="outdated-banner" role="status"><span>暂无正式分析结果</span><strong>{liveWeatherIsEnabled ? '确认参数后将请求中科天机双订阅预报；缺失能见度时系统保持未核验。' : '演示快照绑定地点和日期，确认参数后才会运行安全判断。'}</strong></div> : null}

          {sandboxCapability.status === 'pending' ? (
            <div className="sandbox-module-loading" role="status">正在检测图形能力...</div>
          ) : sandboxCapability.quality === 'static' || sandboxRuntimeFailed ? (
            staticSandbox
          ) : (
            <SandboxErrorBoundary
              fallback={staticSandbox}
              onError={handleSandboxRenderingFailure}
            >
              <Suspense fallback={<div className="sandbox-module-loading" role="status">正在载入城市数字沙盘...</div>}>
                <CitySandbox
                  alternativeWindows={windowSelection.alternatives}
                  isAnalysisCurrent={isResultCurrent}
                  isSelectedTimeVerified={selectedTimeHasVerifiedWindow}
                  mission={mission}
                  onRenderingFailure={handleSandboxRenderingFailure}
                  onSelectDistrict={(scenarioId) => handleScenarioSelection(scenarioId, 'district')}
                  onViewLevelChange={setCityViewLevel}
                  primaryWindow={primaryWindow}
                  quality={sandboxCapability.quality}
                  riskPoint={isResultCurrent ? selectedRiskPoint ?? null : null}
                  scenarioId={activeScenarioId}
                  selectedTimeLabel={selectedSandboxTimeLabel}
                  viewLevel={cityViewLevel}
                  weatherPoint={sandboxWeatherPoint}
                />
              </Suspense>
            </SandboxErrorBoundary>
          )}

          <div aria-busy={workspaceState === 'evaluating'} className={isResultCurrent ? 'analysis-content intelligence-dock' : 'analysis-content intelligence-dock muted'}>
            <div className="analysis-summary-row">
              <div className="summary-intro"><span className="eyebrow">RISK DISTRIBUTION</span><h2>{formatDateTime(resultWeatherPoints[0]?.timestamp ?? mission.desiredStart)} 起 · 未来 24 小时</h2></div>
              <div className="risk-stat safe"><strong>{riskCounts.safe}</strong><span>推荐小时</span></div>
              <div className="risk-stat caution"><strong>{riskCounts.caution}</strong><span>谨慎小时</span></div>
              <div className="risk-stat blocked"><strong>{riskCounts.blocked}</strong><span>禁止小时</span></div>
              <div className="risk-stat unknown"><strong>{riskCounts.unknown}</strong><span>未知小时</span></div>
            </div>

            <TimeDirector
              alternativeWindows={windowSelection.alternatives}
              disabled={!isResultCurrent}
              onSelectTimestamp={setSelectedTimestamp}
              primaryWindow={primaryWindow}
              riskPoints={riskPoints}
              selectedTimestamp={selectedRiskPoint?.timestamp ?? null}
              weatherPoints={resultWeatherPoints}
            />
            <WeatherTrendChart maxWind={resultMission.deviceProfile.maxWind} precipitationLimit={resultMission.deviceProfile.precipitationLimit} selectedTimestamp={selectedRiskPoint?.timestamp ?? null} temperatureMaximum={resultMission.deviceProfile.temperatureMax} temperatureMinimum={resultMission.deviceProfile.temperatureMin} weatherPoints={resultWeatherPoints} />

            {selectedRiskPoint && selectedWeatherPoint ? (
              <section className="hour-inspector">
                <div className="hour-inspector-time"><span className={`risk-state-chip ${selectedRiskPoint.state}`}>{riskStateLabels[selectedRiskPoint.state]}</span><strong>{formatTime(selectedRiskPoint.timestamp)}</strong><small>风险分 {selectedRiskPoint.score ?? '不可计算'}</small></div>
                <div className="hour-metrics">
                  <span><small>持续 / 阵风</small><strong>{selectedWeatherPoint.windSpeed ?? '—'} / {selectedWeatherPoint.windGust ?? '—'} m/s</strong></span>
                  <span><small>小时降水</small><strong>{selectedWeatherPoint.precipitation ?? '—'} mm/h</strong></span>
                  <span><small>气温</small><strong>{selectedWeatherPoint.temperature ?? '—'} °C</strong></span>
                  <span><small>能见度</small><strong>{selectedWeatherPoint.visibility !== null ? `${(selectedWeatherPoint.visibility / 1000).toFixed(1)} km` : '—'}</strong></span>
                </div>
                <div className="hour-reason"><small>主要判定</small><strong>{selectedRiskPoint.hardBlocks[0] ?? selectedRiskPoint.warnings[0] ?? '全部关键指标留有安全余量'}</strong></div>
              </section>
            ) : null}
          </div>
        </section>

        <aside className="decision-rail">
          <div className="rail-header decision-rail-header">
            <span className="rail-index">03</span>
            <div><span className="eyebrow">MISSION DECISION</span><h1>决策与执行</h1></div>
            <span className="data-validity">{resultForecastSource.mode === 'snapshot' ? '演示数据' : '实时数据'}</span>
          </div>

          <section className={`decision-hero ${primaryWindow ? primaryWindow.state : 'blocked'} ${workspaceState}`}>
            <div className="decision-status-line"><span className="decision-symbol" aria-hidden="true" /><span>{decisionStatusCode}</span></div>
            <h2>{decisionLabel}</h2>
            {!isResultCurrent ? (
              <><strong className="primary-window-time no-window">待分析</strong><span className="primary-window-date">确认参数并完成计算后，才会生成正式气象决策。</span></>
            ) : primaryWindow ? (
              <>
                <strong className="primary-window-time">{formatWindow(primaryWindow)}</strong>
                <span className="primary-window-date">{formatDateTime(primaryWindow.operationStart).split(' ')[0]} · 当地时间 UTC+8</span>
                <div className="window-duration-line"><span>作业 {resultMission.operationDurationMinutes} 分钟</span><span>前后缓冲 {resultMission.bufferBeforeMinutes + resultMission.bufferAfterMinutes} 分钟</span><span>峰值风险 {primaryWindow.maximumScore}</span></div>
              </>
            ) : (
              <><strong className="primary-window-time no-window">未来 24h</strong><span className="primary-window-date">未发现满足任务时长与安全冗余的连续时段</span></>
            )}
          </section>

          <section className="decision-section alternatives-section">
            <div className="decision-section-heading"><span>窗口方案</span><small>{!isResultCurrent ? '待分析' : primaryWindow ? `1 主 + ${windowSelection.alternatives.length} 备选` : '0 个可用窗口'}</small></div>
            {!isResultCurrent ? (
              <div className="decision-placeholder">确认任务参数后，系统才会生成正式主窗口和备选窗口。</div>
            ) : primaryWindow ? (
              <div className="window-list">
                <div className="window-row primary"><span className="window-rank">A</span><div><strong>{formatWindow(primaryWindow)}</strong><small>{primaryWindow.reasons[0] ?? '综合风险最低且趋势稳定'}</small></div><span className={`window-state ${primaryWindow.state}`}>{primaryWindow.state === 'safe' ? '推荐' : '谨慎'}</span></div>
                {windowSelection.alternatives.map((alternativeWindow, index) => (
                  <div className="window-row" key={alternativeWindow.id}><span className="window-rank">{String.fromCharCode(66 + index)}</span><div><strong>{formatWindow(alternativeWindow)}</strong><small>峰值风险 {alternativeWindow.maximumScore} · 趋势 {alternativeWindow.trendDelta > 0 ? '上升' : alternativeWindow.trendDelta < 0 ? '下降' : '稳定'}</small></div><span className={`window-state ${alternativeWindow.state}`}>备选</span></div>
                ))}
              </div>
            ) : (
              <div className="blocked-summary">{windowSelection.blockedSummary.slice(0, 3).map((reason) => <span key={reason}>{reason}</span>)}<small>{windowSelection.nextSearchSuggestion ?? '建议扩大搜索范围并在执行前重新获取预报。'}</small></div>
            )}
          </section>

          <section className="decision-section evidence-section">
            <div className="decision-section-heading"><span>阈值证据</span><small>预测值 - 限制 - 结果</small></div>
            <div aria-label="风险阈值证据" className="evidence-table" role="list">
              {evidenceForDecision.length === 0 ? <div className="decision-placeholder">暂无正式阈值证据。</div> : null}
              {evidenceForDecision.map((evidence) => (
                <div className="evidence-row" key={`${evidence.metric}-${evidence.message}`} role="listitem">
                  <span><small>{evidence.label}</small><strong>{formatEvidenceActual(evidence)}</strong></span>
                  <span><small>设备限制</small><strong>{formatEvidenceThreshold(evidence)}</strong></span>
                  <span className={`evidence-outcome ${evidence.outcome}`}>{evidence.outcome === 'safe' ? '通过' : evidence.outcome === 'caution' ? '临界' : evidence.outcome === 'blocked' ? '阻断' : '缺失'}</span>
                </div>
              ))}
            </div>
            <div className="evidence-source"><span>{resultForecastSource.provider}</span><span>{resultForecastSource.locationName}</span><span>更新 {formatDateTime(resultForecastSource.issuedAt)}</span><span>{RULESET_VERSION}</span></div>
          </section>

          <section className="decision-section checklist-section">
            <div className="decision-section-heading"><span>起飞前复核</span><small>{operatorChecks.filter(Boolean).length}/{operatorChecks.length}</small></div>
            <div className="checklist">
              {checklistItems.map((checklistItem, index) => (
                <label key={checklistItem}><input checked={operatorChecks[index] ?? false} disabled={!isResultCurrent} onChange={(event) => setOperatorChecks(operatorChecks.map((isChecked, checkIndex) => checkIndex === index ? event.target.checked : isChecked))} type="checkbox" /><span>{checklistItem}</span></label>
              ))}
            </div>
          </section>

          <section className="abort-section">
            <span className="abort-heading">立即中止并返航</span>
            <ul><li>现场持续风速达到或超过 {resultMission.deviceProfile.maxWind} m/s，或阵风达到或超过 {resultMission.deviceProfile.maxGust} m/s</li><li>检测到小时降水超过 {resultMission.deviceProfile.precipitationLimit} mm/h</li><li>能见度下降至 {(resultMission.deviceProfile.visibilityMin / 1000).toFixed(1)} km 以下</li><li>气象数据中断且现场条件无法完成复核</li></ul>
          </section>

          <div className="decision-actions">
            <button className="secondary-button" disabled={!isResultCurrent} onClick={() => void handleCopySummary()} type="button">复制摘要</button>
            <button className="secondary-button" disabled={!isResultCurrent} onClick={handleDownloadJson} type="button">导出 JSON</button>
            <button className="primary-button" disabled={!isResultCurrent} onClick={() => window.print()} type="button">打印任务卡</button>
          </div>
        </aside>
      </main>

      {isMissionEditorOpen ? (
        <div className="mission-editor-backdrop" role="presentation">
          <button aria-label="关闭任务参数抽屉" className="mission-editor-dismiss" onClick={closeMissionEditor} tabIndex={-1} type="button" />
          <section aria-labelledby="mission-editor-title" aria-modal="true" className="mission-editor-drawer" onKeyDown={handleMissionEditorKeyboardNavigation} ref={missionEditorDialogReference} role="dialog" tabIndex={-1}>
            <header className="mission-editor-header">
              <div><span className="eyebrow">MISSION CONFIGURATION</span><h2 id="mission-editor-title">完整任务参数</h2><p>修改任何字段都会使现有分析失效，必须重新确认。</p></div>
              <button aria-label="关闭" onClick={closeMissionEditor} type="button">×</button>
            </header>

            <div className="mission-editor-content">
              <section className="mission-editor-section prompt-section">
                <label className="rail-section-title" htmlFor="mission-prompt"><span>自然语言任务</span><small>解析辅助</small></label>
                <textarea
                  id="mission-prompt"
                  onChange={(event) => {
                    setMissionPrompt(event.target.value)
                    markResultsOutdated()
                  }}
                  value={missionPrompt}
                />
                <button className="secondary-button full-width" onClick={handleParseMission} type="button">解析并填充参数</button>
              </section>

              <section className="mission-editor-section parameter-section">
                <div className="rail-section-title"><span>任务结构</span><small>时间与保护区间</small></div>
                <div className="field-group">
                  <label><span>任务地点</span><input onChange={(event) => updateMission({ ...mission, location: event.target.value })} value={mission.location} /></label>
                  <label><span>期望开始</span><input onChange={(event) => updateMission({ ...mission, desiredStart: fromDateTimeLocalValue(event.target.value) })} type="datetime-local" value={toDateTimeLocalValue(mission.desiredStart)} /></label>
                  <div className="field-row three-columns">
                    <label><span>作业 min</span><input min="10" onChange={(event) => updateMission({ ...mission, operationDurationMinutes: Number(event.target.value) })} type="number" value={mission.operationDurationMinutes} /></label>
                    <label><span>前缓冲</span><input min="0" onChange={(event) => updateMission({ ...mission, bufferBeforeMinutes: Number(event.target.value) })} type="number" value={mission.bufferBeforeMinutes} /></label>
                    <label><span>后缓冲</span><input min="0" onChange={(event) => updateMission({ ...mission, bufferAfterMinutes: Number(event.target.value) })} type="number" value={mission.bufferAfterMinutes} /></label>
                  </div>
                </div>
              </section>

              <section className="mission-editor-section constraint-band">
                <div className="constraint-band-heading"><span>设备气象硬限制</span><small>{mission.deviceProfile.name}</small></div>
                <div className="constraint-grid">
                  <label><span>持续风速</span><input min="1" onChange={(event) => updateMission({ ...mission, deviceProfile: { ...mission.deviceProfile, maxWind: Number(event.target.value) } })} type="number" value={mission.deviceProfile.maxWind} /><em>m/s</em></label>
                  <label><span>阵风上限</span><input min="1" onChange={(event) => updateMission({ ...mission, deviceProfile: { ...mission.deviceProfile, maxGust: Number(event.target.value) } })} type="number" value={mission.deviceProfile.maxGust} /><em>m/s</em></label>
                  <label><span>小时降水</span><input min="0" onChange={(event) => updateMission({ ...mission, deviceProfile: { ...mission.deviceProfile, precipitationLimit: Number(event.target.value) } })} step="0.1" type="number" value={mission.deviceProfile.precipitationLimit} /><em>mm/h</em></label>
                  <label><span>最低能见度</span><input min="100" onChange={(event) => updateMission({ ...mission, deviceProfile: { ...mission.deviceProfile, visibilityMin: Number(event.target.value) } })} step="100" type="number" value={mission.deviceProfile.visibilityMin} /><em>m</em></label>
                </div>
              </section>
            </div>

            <footer className="mission-editor-actions">
              <button className="secondary-button" onClick={closeMissionEditor} type="button">返回沙盘</button>
              <button className="primary-button" disabled={workspaceState === 'evaluating'} onClick={() => { closeMissionEditor(); void handleAnalyzeMission() }} type="button">确认参数并分析</button>
            </footer>
          </section>
        </div>
      ) : null}

      {isResultCurrent && analysisSnapshot ? (
        <section className="print-task-card" id="task-card-print-root">
          {resultForecastSource.mode === 'snapshot' ? <div className="print-watermark">演示快照 · 非实时数据</div> : null}
          <header><div><strong>WEATHEROPS</strong><span>无人机气象作业任务卡</span></div><span>{RULESET_VERSION}</span></header>
          <div className="print-decision"><span>{decisionLabel}</span><strong>{primaryWindow ? `${formatDateTime(primaryWindow.operationStart)} - ${formatTime(primaryWindow.operationEnd)}` : '未来 24 小时无可用窗口'}</strong><small>{resultMission.location} · {resultMission.taskType}</small></div>
          <div className="print-grid">
            <section><h2>任务参数</h2><p>期望开始：{formatDateTime(resultMission.desiredStart)}</p><p>任务时长：{resultMission.operationDurationMinutes} 分钟</p><p>安全缓冲：前 {resultMission.bufferBeforeMinutes} / 后 {resultMission.bufferAfterMinutes} 分钟</p><p>设备：{resultMission.deviceProfile.name}</p></section>
            <section><h2>主/备选窗口与依据</h2>{primaryWindow ? <p>主窗口：{formatDateTime(primaryWindow.operationStart)} - {formatTime(primaryWindow.operationEnd)}</p> : null}{windowSelection.alternatives.map((alternativeWindow, index) => <p key={alternativeWindow.id}>备选 {index + 1}：{formatDateTime(alternativeWindow.operationStart)} - {formatTime(alternativeWindow.operationEnd)}</p>)}{missionCardEvidence.slice(0, 3).map((evidence) => <p key={evidence.metric}>{evidence.label}：{formatEvidenceActual(evidence)} / {formatEvidenceThreshold(evidence)}</p>)}</section>
            <section><h2>起飞前复核</h2>{checklistItems.map((checklistItem, index) => <p key={checklistItem}>{operatorChecks[index] ? '[已确认]' : '[待确认]'} {checklistItem}</p>)}</section>
            <section><h2>中止条件</h2><p>持续风速 ≥ {resultMission.deviceProfile.maxWind} m/s</p><p>阵风 ≥ {resultMission.deviceProfile.maxGust} m/s</p><p>小时降水 &gt; {resultMission.deviceProfile.precipitationLimit} mm/h</p><p>能见度 &lt; {resultMission.deviceProfile.visibilityMin} m</p></section>
            <section><h2>数据与追溯</h2><p>{resultForecastSource.provider}</p><p>绑定地点：{resultForecastSource.locationName}（{resultForecastSource.coordinates.latitude.toFixed(3)}, {resultForecastSource.coordinates.longitude.toFixed(3)}）</p><p>数据时间：{formatDateTime(resultForecastSource.issuedAt)}</p><p>覆盖范围：{formatDateTime(resultForecastSource.coverageStart)} - {formatDateTime(resultForecastSource.coverageEnd)}</p></section>
            <section><h2>任务卡信息</h2><p>任务卡 ID：WO-{analysisSnapshot.requestId}-{Date.parse(analysisSnapshot.generatedAt)}</p><p>结果生成：{formatDateTime(analysisSnapshot.generatedAt)}</p><p>数据状态：{resultForecastSource.mode === 'live' ? '中科天机数值预报 / 能见度待核验' : '演示快照 / 非实时'}</p><p>操作员签名：________________</p></section>
          </div>
          <footer>气象决策辅助，不构成飞行许可或安全保证。执行前必须完成现场复核，并遵守当地空域与飞行管理要求。</footer>
        </section>
      ) : (
        <section className="print-task-card print-invalid-card" id="task-card-print-root">
          <header><div><strong>WEATHEROPS</strong><span>任务卡不可用</span></div><span>{RULESET_VERSION}</span></header>
          <div className="print-invalid-message"><strong>参数尚未确认或分析未完成</strong><p>当前页面没有可用于执行的正式气象决策结果。请返回工作台确认参数并重新分析。</p></div>
        </section>
      )}

      {notification ? <div className="toast" role="status">{notification}</div> : null}
    </div>
  )
}

export default App
