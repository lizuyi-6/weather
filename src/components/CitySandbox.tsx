import { OrbitControls, PerspectiveCamera, Sky } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { DemoScenarioId } from '../adapters/demoWeather'
import type {
  Mission,
  OperationWindow,
  RiskPoint,
  RiskState,
  WeatherPoint,
} from '../domain/model'
import type { SandboxQuality } from '../hooks/useSandboxCapability'
import { CinematicCityWorld } from './CinematicCityWorld'
import SandboxFallback from './SandboxFallback'
import {
  CITY_DISTRICTS,
  SYNTHETIC_CITY_DISCLAIMER,
  SYNTHETIC_CITY_NAME,
  getCityCameraDefinition,
  getCityDistrict,
} from './cityWorldModel'
import type { CityCameraDefinition, CityViewLevel } from './cityWorldModel'
import './CitySandbox.css'

interface CitySandboxProps {
  mission: Mission
  weatherPoint: WeatherPoint | null
  riskPoint: RiskPoint | null
  primaryWindow: OperationWindow | null
  alternativeWindows: readonly OperationWindow[]
  scenarioId: DemoScenarioId
  isAnalysisCurrent: boolean
  isSelectedTimeVerified: boolean
  onRenderingFailure: () => void
  onSelectDistrict: (scenarioId: DemoScenarioId) => void
  onViewLevelChange: (viewLevel: CityViewLevel) => void
  selectedTimeLabel: string
  quality: Exclude<SandboxQuality, 'static'>
  viewLevel: CityViewLevel
}

interface RoutePresentation {
  semanticLabel: string
  primaryLabel: string
  description: string
}

const CITY_VIEW_OPTIONS: readonly {
  id: CityViewLevel
  index: string
  label: string
}[] = [
  { id: 'city', index: '01', label: '全城总览' },
  { id: 'district', index: '02', label: '片区定位' },
  { id: 'site', index: '03', label: '场地精查' },
  { id: 'corridor', index: '04', label: '航路追踪' },
  { id: 'weather', index: '05', label: '气象场' },
]

const SCENARIO_BACKGROUNDS: Record<DemoScenarioId, string> = {
  recommended: '#8aa0aa',
  reschedule: '#7f8f99',
  'no-window': '#687c89',
}

const SCENARIO_GROUND_FOG: Record<DemoScenarioId, string> = {
  recommended: '#9aabb0',
  reschedule: '#909da3',
  'no-window': '#7e919b',
}

function createSeededRandom(seed: number): () => number {
  let currentSeed = seed >>> 0

  return () => {
    currentSeed = (currentSeed * 1664525 + 1013904223) >>> 0
    return currentSeed / 4294967296
  }
}

function CameraRig({ cameraDefinition }: { cameraDefinition: CityCameraDefinition }) {
  const { camera } = useThree()
  const transitionIsActive = useRef(true)
  const targetPosition = useMemo(
    () => new THREE.Vector3(...cameraDefinition.position),
    [cameraDefinition],
  )
  const cameraTarget = useMemo(
    () => new THREE.Vector3(...cameraDefinition.target),
    [cameraDefinition],
  )

  useEffect(() => {
    transitionIsActive.current = true
  }, [cameraDefinition])

  useFrame((_, frameDelta) => {
    if (!transitionIsActive.current) return

    const interpolationAmount = 1 - Math.exp(-frameDelta * 3.8)
    camera.position.lerp(targetPosition, interpolationAmount)
    camera.lookAt(cameraTarget)
    if (camera.position.distanceTo(targetPosition) < 0.22) {
      camera.position.copy(targetPosition)
      transitionIsActive.current = false
    }
  })

  return null
}

function WebGLContextMonitor({ onContextLost }: { onContextLost: () => void }) {
  const { gl } = useThree()

  useEffect(() => {
    const canvasElement = gl.domElement
    const handleContextLoss = (contextEvent: Event) => {
      contextEvent.preventDefault()
      onContextLost()
    }

    canvasElement.addEventListener('webglcontextlost', handleContextLoss)
    return () => canvasElement.removeEventListener('webglcontextlost', handleContextLoss)
  }, [gl, onContextLost])

  return null
}

function CinematicFrameScheduler() {
  const { gl, invalidate } = useThree()

  useEffect(() => {
    const targetFrameDurationMilliseconds = 1_000 / 30
    let animationFrameIdentifier = 0
    let previousFrameTimestamp = 0
    let canvasIsVisible = true

    const intersectionObserver = typeof IntersectionObserver === 'undefined'
      ? null
      : new IntersectionObserver(([intersectionEntry]) => {
        canvasIsVisible = intersectionEntry?.isIntersecting ?? true
      }, { rootMargin: '120px' })

    intersectionObserver?.observe(gl.domElement)

    const scheduleFrame = (frameTimestamp: number) => {
      const pageIsVisible = document.visibilityState !== 'hidden'
      const frameIsDue = frameTimestamp - previousFrameTimestamp >= targetFrameDurationMilliseconds

      if (pageIsVisible && canvasIsVisible && frameIsDue) {
        previousFrameTimestamp = frameTimestamp
        invalidate()
      }

      animationFrameIdentifier = window.requestAnimationFrame(scheduleFrame)
    }

    animationFrameIdentifier = window.requestAnimationFrame(scheduleFrame)

    return () => {
      window.cancelAnimationFrame(animationFrameIdentifier)
      intersectionObserver?.disconnect()
    }
  }, [gl, invalidate])

  return null
}

function StaticShadowMapController({ enabled }: { enabled: boolean }) {
  const { gl } = useThree()

  useEffect(() => {
    if (!enabled) return

    const previousAutoUpdate = gl.shadowMap.autoUpdate
    gl.shadowMap.autoUpdate = false
    gl.shadowMap.needsUpdate = true

    return () => {
      gl.shadowMap.autoUpdate = previousAutoUpdate
    }
  }, [enabled, gl])

  return null
}

function CinematicColorManagement({ scenarioId }: { scenarioId: DemoScenarioId }) {
  const { gl, scene } = useThree()

  useEffect(() => {
    const previousToneMapping = gl.toneMapping
    const previousToneMappingExposure = gl.toneMappingExposure
    const previousOutputColorSpace = gl.outputColorSpace
    const previousEnvironmentIntensity = scene.environmentIntensity

    gl.toneMapping = THREE.ACESFilmicToneMapping
    gl.toneMappingExposure = scenarioId === 'no-window' ? 1.02 : 1.14
    gl.outputColorSpace = THREE.SRGBColorSpace
    scene.environmentIntensity = 0.7

    return () => {
      gl.toneMapping = previousToneMapping
      gl.toneMappingExposure = previousToneMappingExposure
      gl.outputColorSpace = previousOutputColorSpace
      scene.environmentIntensity = previousEnvironmentIntensity
    }
  }, [gl, scenarioId, scene])

  return null
}

function RainField({ intensity, densityScale }: { intensity: number; densityScale: number }) {
  const rainMeshReference = useRef<THREE.InstancedMesh>(null)
  const rainDropTransformation = useMemo(() => new THREE.Object3D(), [])
  const rainDropCount = Math.min(220, Math.max(0, Math.round(intensity * 110 * densityScale)))
  const rainDropPositions = useMemo(() => {
    const randomValue = createSeededRandom(62291)
    return Array.from({ length: rainDropCount }, () => new THREE.Vector3(
      (randomValue() - 0.5) * 72,
      4 + randomValue() * 31,
      (randomValue() - 0.5) * 62,
    ))
  }, [rainDropCount])

  useLayoutEffect(() => {
    rainMeshReference.current?.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  }, [rainDropCount])

  useFrame((_, frameDelta) => {
    const rainMesh = rainMeshReference.current
    if (!rainMesh) return

    rainDropPositions.forEach((rainDropPosition, rainDropIndex) => {
      rainDropPosition.y -= frameDelta * (17 + intensity * 4)
      rainDropPosition.x += frameDelta * 2.1
      if (rainDropPosition.y < 0.4) rainDropPosition.y = 31
      rainDropTransformation.position.copy(rainDropPosition)
      rainDropTransformation.rotation.set(0, 0, -0.14)
      rainDropTransformation.updateMatrix()
      rainMesh.setMatrixAt(rainDropIndex, rainDropTransformation.matrix)
    })
    rainMesh.instanceMatrix.needsUpdate = true
  })

  if (rainDropCount === 0) return null

  return (
    <instancedMesh
      args={[undefined, undefined, rainDropCount]}
      count={rainDropCount}
      frustumCulled={false}
      ref={rainMeshReference}
    >
      <cylinderGeometry args={[0.015, 0.015, 0.9, 4]} />
      <meshBasicMaterial color="#8ba9ad" transparent opacity={0.44} />
    </instancedMesh>
  )
}

function InstancedWindField({ windSpeed }: { windSpeed: number }) {
  const windGroupReference = useRef<THREE.Group>(null)
  const windMeshReference = useRef<THREE.InstancedMesh>(null)
  const windStreakDefinitions = useMemo(() => {
    const randomValue = createSeededRandom(18473)
    return Array.from({ length: 38 }, () => ({
      position: new THREE.Vector3(
        (randomValue() - 0.5) * 72,
        4 + randomValue() * 19,
        (randomValue() - 0.5) * 60,
      ),
      length: 1.8 + randomValue() * 4.2,
    }))
  }, [])

  useLayoutEffect(() => {
    const windMesh = windMeshReference.current
    if (!windMesh) return

    const transformationObject = new THREE.Object3D()
    windStreakDefinitions.forEach((windStreakDefinition, windStreakIndex) => {
      transformationObject.position.copy(windStreakDefinition.position)
      transformationObject.scale.set(windStreakDefinition.length, 1, 1)
      transformationObject.updateMatrix()
      windMesh.setMatrixAt(windStreakIndex, transformationObject.matrix)
    })
    windMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage)
    windMesh.instanceMatrix.needsUpdate = true
    windMesh.computeBoundingBox()
    windMesh.computeBoundingSphere()
  }, [windStreakDefinitions])

  useFrame(({ clock }) => {
    const windGroup = windGroupReference.current
    if (!windGroup) return
    windGroup.position.x = ((clock.elapsedTime * Math.max(windSpeed, 1) * 0.32) % 18) - 9
  })

  return (
    <group ref={windGroupReference} rotation={[0, -0.33, -0.05]}>
      <instancedMesh
        args={[undefined, undefined, windStreakDefinitions.length]}
        count={windStreakDefinitions.length}
        ref={windMeshReference}
      >
        <boxGeometry args={[1, 0.025, 0.035]} />
        <meshBasicMaterial
          color="#93aaa8"
          transparent
          opacity={Math.min(0.42, 0.1 + windSpeed * 0.022)}
        />
      </instancedMesh>
    </group>
  )
}

function IndustryScene({
  viewLevel,
  weatherPoint,
  riskPoint,
  scenarioId,
  quality,
  routeState,
}: {
  viewLevel: CityViewLevel
  weatherPoint: WeatherPoint | null
  riskPoint: RiskPoint | null
  scenarioId: DemoScenarioId
  quality: Exclude<SandboxQuality, 'static'>
  routeState: RiskState
}) {
  const cameraDefinition = useMemo(
    () => getCityCameraDefinition(viewLevel, scenarioId),
    [scenarioId, viewLevel],
  )
  const activeDistrict = getCityDistrict(scenarioId)
  const precipitationIntensity = Math.max(0, weatherPoint?.precipitation ?? 0)
  const windSpeed = Math.max(0, weatherPoint?.windSpeed ?? 0)
  const lowVisibility = weatherPoint?.visibility !== null
    && weatherPoint?.visibility !== undefined
    && weatherPoint.visibility < 3500
  const weatherEffectDensityScale = quality === 'high' ? 1 : quality === 'medium' ? 0.75 : 0.5
  const shadowMapSize = quality === 'high' ? 1024 : quality === 'medium' ? 512 : 256

  return (
    <>
      <color attach="background" args={[SCENARIO_BACKGROUNDS[scenarioId]]} />
      <fog attach="fog" args={[
        lowVisibility ? '#465356' : SCENARIO_GROUND_FOG[scenarioId],
        lowVisibility ? 105 : 360,
        lowVisibility ? 430 : 980,
      ]} />
      <Sky
        azimuth={0.2}
        distance={1_200}
        mieCoefficient={0.008}
        mieDirectionalG={0.82}
        rayleigh={scenarioId === 'no-window' ? 0.85 : 1.7}
        sunPosition={[-180, 95, 120]}
        turbidity={scenarioId === 'no-window' ? 13 : 8}
      />
      <PerspectiveCamera
        far={1_600}
        fov={44}
        makeDefault
        near={0.2}
        position={[346, 216, 354]}
      />
      <CinematicColorManagement scenarioId={scenarioId} />
      <CameraRig cameraDefinition={cameraDefinition} />
      <OrbitControls
        dampingFactor={0.08}
        enableDamping
        maxDistance={cameraDefinition.maximumDistance}
        maxPolarAngle={Math.PI / 2.03}
        minDistance={cameraDefinition.minimumDistance}
        target={cameraDefinition.target}
      />

      <ambientLight color="#d7e4e6" intensity={0.52} />
      <hemisphereLight color="#d9edf2" groundColor="#31433e" intensity={1.58} />
      <directionalLight
        castShadow={quality !== 'low'}
        color="#ffe3b0"
        intensity={3.15}
        position={[-230, 320, 180]}
        shadow-bias={-0.00025}
        shadow-camera-bottom={-230}
        shadow-camera-far={720}
        shadow-camera-left={-300}
        shadow-camera-right={300}
        shadow-camera-top={230}
        shadow-mapSize-height={shadowMapSize}
        shadow-mapSize-width={shadowMapSize}
      />
      <directionalLight color="#a9d7e7" intensity={0.82} position={[240, 120, -260]} />
      <pointLight color="#88e0d1" decay={1.7} distance={270} intensity={42} position={[-12, 74, -36]} />

      <CinematicCityWorld
        activeRiskPoint={riskPoint}
        activeRouteState={routeState}
        activeScenarioId={scenarioId}
        activeWindSpeed={windSpeed}
        quality={quality}
      />
      <group position={activeDistrict.position}>
        <InstancedWindField windSpeed={windSpeed} />
        {precipitationIntensity > 0 ? (
          <RainField densityScale={weatherEffectDensityScale} intensity={precipitationIntensity} />
        ) : null}
      </group>
    </>
  )
}

function SandboxLoadingState() {
  return (
    <div className="sandbox-loading" role="status">
      <span className="sandbox-loading-mark" />
      <div>
        <strong>正在构建行业三维沙盘</strong>
        <small>载入程序化设施、作业航路与气象场</small>
      </div>
    </div>
  )
}

function getRoutePresentation(
  routeState: RiskState,
  observedRiskState: RiskState,
  selectedTimeLabel: string,
  primaryWindow: OperationWindow | null,
  isAnalysisCurrent: boolean,
  isSelectedTimeVerified: boolean,
): RoutePresentation {
  if (
    isAnalysisCurrent
    && !isSelectedTimeVerified
    && (observedRiskState === 'safe' || observedRiskState === 'caution')
  ) {
    return {
      semanticLabel: `${observedRiskState.toUpperCase()} WEATHER / UNASSIGNED`,
      primaryLabel: selectedTimeLabel,
      description: '该小时未触发阻断，但不在已校核任务窗口内；灰色虚线不可执行',
    }
  }

  if (routeState === 'blocked') {
    return {
      semanticLabel: 'BLOCKED / ROUTE HIDDEN',
      primaryLabel: 'NO SAFE ROUTE',
      description: '安全航路已隐藏，红色三维停止标记指示阻断位置',
    }
  }

  if (routeState === 'caution') {
    return {
      semanticLabel: 'CAUTION / DASHED',
      primaryLabel: primaryWindow ? selectedTimeLabel : 'CAUTION',
      description: '谨慎航路以虚线表示，需结合风险证据复核',
    }
  }

  if (routeState === 'safe') {
    return {
      semanticLabel: 'SAFE / SOLID',
      primaryLabel: primaryWindow ? selectedTimeLabel : 'SAFE',
      description: '安全航路以实线表示，已联动作业窗口校核',
    }
  }

  return {
    semanticLabel: 'UNKNOWN / GRAY DASHED',
    primaryLabel: 'PENDING',
    description: '分析未完成，灰色虚线仅表示待核验走向',
  }
}

export default function CitySandbox({
  mission,
  weatherPoint,
  riskPoint,
  primaryWindow,
  alternativeWindows,
  scenarioId,
  isAnalysisCurrent,
  isSelectedTimeVerified,
  onRenderingFailure,
  onSelectDistrict,
  onViewLevelChange,
  selectedTimeLabel,
  quality,
  viewLevel,
}: CitySandboxProps) {
  const activeDistrict = getCityDistrict(scenarioId)
  const riskState = riskPoint?.state ?? 'unknown'
  const selectedRiskCanUseVerifiedRoute = riskState === 'blocked'
    || riskState === 'unknown'
    || isSelectedTimeVerified
  const routeState: RiskState = isAnalysisCurrent && selectedRiskCanUseVerifiedRoute
    ? riskState
    : 'unknown'
  const routePresentation = getRoutePresentation(
    routeState,
    riskState,
    selectedTimeLabel,
    primaryWindow,
    isAnalysisCurrent,
    isSelectedTimeVerified,
  )
  const windSpeed = weatherPoint?.windSpeed
  const windGust = weatherPoint?.windGust
  const precipitation = weatherPoint?.precipitation
  const visibilityKilometers = weatherPoint?.visibility !== null
    && weatherPoint?.visibility !== undefined
    ? weatherPoint.visibility / 1000
    : null
  const canvasPixelRatio: [number, number] = quality === 'high'
    ? [1, 1.75]
    : quality === 'medium'
      ? [1, 1.35]
      : [1, 1]

  return (
    <section
      aria-label="行业三维示意沙盘"
      className={`city-sandbox city-sandbox-${routeState}`}
      data-observed-risk-state={riskState}
      data-quality={quality}
      data-route-state={routeState}
      data-scenario-id={scenarioId}
      data-view-level={viewLevel}
    >
      <div className="sandbox-canvas-layer">
        <Suspense fallback={<SandboxLoadingState />}>
          <Canvas
            dpr={canvasPixelRatio}
            fallback={(
              <SandboxFallback
                alternativeWindows={alternativeWindows}
                className="sandbox-runtime-fallback"
                isAnalysisCurrent={isAnalysisCurrent}
                isSelectedTimeVerified={isSelectedTimeVerified}
                mission={mission}
                onSelectDistrict={onSelectDistrict}
                onViewLevelChange={onViewLevelChange}
                primaryWindow={primaryWindow}
                quality="static"
                riskPoint={riskPoint}
                scenarioId={scenarioId}
                selectedTimeLabel={selectedTimeLabel}
                viewLevel={viewLevel}
                weatherPoint={weatherPoint}
              />
            )}
            gl={{ antialias: quality !== 'low', powerPreference: 'high-performance' }}
            frameloop="demand"
            performance={{ min: 0.55 }}
            shadows={quality === 'low' ? false : 'basic'}
          >
            <CinematicFrameScheduler />
            <StaticShadowMapController enabled={quality !== 'low'} />
            <WebGLContextMonitor onContextLost={onRenderingFailure} />
            <IndustryScene
              riskPoint={riskPoint}
              quality={quality}
              routeState={routeState}
              scenarioId={scenarioId}
              viewLevel={viewLevel}
              weatherPoint={weatherPoint}
            />
          </Canvas>
        </Suspense>
      </div>

      <div className="sandbox-vignette" aria-hidden="true" />
      <div className="sandbox-scanlines" aria-hidden="true" />

      <header className="sandbox-header">
        <div className="sandbox-title">
          <span>SEAMLESS SYNTHETIC CITY TWIN / METRO-01</span>
          <h2>{SYNTHETIC_CITY_NAME}</h2>
          <p>当前聚焦：{activeDistrict.districtName} / {mission.location} · {SYNTHETIC_CITY_DISCLAIMER}</p>
        </div>
        <div className={`sandbox-live-status ${isAnalysisCurrent ? 'current' : 'pending'}`}>
          <span />
          <div>
            <strong>{isAnalysisCurrent ? 'SIMULATION LINKED' : 'AWAITING ANALYSIS'}</strong>
            <small>{isAnalysisCurrent ? `${selectedTimeLabel} 气象切片已联动 · ${quality.toUpperCase()}` : `固定种子基础场景 · ${quality.toUpperCase()}`}</small>
          </div>
        </div>
      </header>

      <div className="sandbox-metrics">
        <div><span>持续风</span><strong>{windSpeed !== null && windSpeed !== undefined ? windSpeed.toFixed(1) : '—'}</strong><small>m/s</small></div>
        <div><span>阵风</span><strong>{windGust !== null && windGust !== undefined ? windGust.toFixed(1) : '—'}</strong><small>m/s</small></div>
        <div><span>降水</span><strong>{precipitation !== null && precipitation !== undefined ? precipitation.toFixed(1) : '—'}</strong><small>mm/h</small></div>
        <div><span>能见度</span><strong>{visibilityKilometers !== null ? visibilityKilometers.toFixed(1) : '—'}</strong><small>km</small></div>
      </div>

      <div className="sandbox-route-card">
        <span>{routePresentation.semanticLabel}</span>
        <div className="route-card-primary">
          <strong>{routePresentation.primaryLabel}</strong>
          <small>{routePresentation.description}</small>
        </div>
        <div className="route-card-stats">
          <span><strong>{primaryWindow ? 1 : 0}</strong> 主窗口</span>
          <span><strong>{alternativeWindows.length}</strong> 备选</span>
          <span><strong>{riskPoint?.score ?? '—'}</strong> 风险分</span>
        </div>
      </div>

      <nav aria-label="城市沙盘导航" className="sandbox-city-navigation">
        <div className="sandbox-navigation-breadcrumb" aria-live="polite">
          <span>CITY / {activeDistrict.districtCode}</span>
          <strong>
            {SYNTHETIC_CITY_NAME} / {activeDistrict.districtName} / {activeDistrict.siteLabel}
          </strong>
        </div>

        <div aria-label="空间层级" className="sandbox-view-controls" role="group">
          {CITY_VIEW_OPTIONS.map((viewOption) => (
            <button
              aria-pressed={viewLevel === viewOption.id}
              className={viewLevel === viewOption.id ? 'active' : ''}
              key={viewOption.id}
              onClick={() => onViewLevelChange(viewOption.id)}
              type="button"
            >
              <span>{viewOption.index}</span>
              {viewOption.label}
            </button>
          ))}
        </div>

        <div aria-label="城市片区" className="sandbox-district-controls" role="group">
          {CITY_DISTRICTS.map((district) => (
          <button
            aria-pressed={scenarioId === district.scenarioId}
            className={scenarioId === district.scenarioId ? 'active' : ''}
            key={district.scenarioId}
            onClick={() => onSelectDistrict(district.scenarioId)}
            type="button"
          >
            <span>{district.districtCode.split('/')[1]}</span>
            {district.districtName}
          </button>
          ))}
        </div>
      </nav>

      <div className="sandbox-scale" aria-hidden="true"><span /> CITY 6.0 KM / SYNTHETIC</div>
      <div className="sandbox-compass" aria-hidden="true"><span>N</span><i /></div>
    </section>
  )
}
