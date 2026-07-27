import { useEffect, useState } from 'react'

export type SandboxQuality = 'high' | 'medium' | 'low' | 'static'
export type SandboxWebGLVersion = 'webgl2' | 'webgl' | 'unavailable' | 'unknown'

export interface SandboxQualitySignals {
  webglVersion: SandboxWebGLVersion
  prefersReducedMotion: boolean
  deviceMemoryGigabytes: number | null
  logicalProcessorCount: number | null
  devicePixelRatio: number
}

export interface SandboxCapability extends SandboxQualitySignals {
  status: 'pending' | 'ready'
  quality: SandboxQuality
  qualityReasons: readonly string[]
}

interface NavigatorWithDeviceMemory extends Navigator {
  deviceMemory?: number
}

const SERVER_CAPABILITY: SandboxCapability = {
  status: 'pending',
  webglVersion: 'unknown',
  prefersReducedMotion: false,
  deviceMemoryGigabytes: null,
  logicalProcessorCount: null,
  devicePixelRatio: 1,
  quality: 'static',
  qualityReasons: ['等待浏览器能力检测'],
}

function normalizePositiveNumber(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : fallback
}

export function selectSandboxQuality(signals: SandboxQualitySignals): SandboxQuality {
  if (
    signals.prefersReducedMotion
    || signals.webglVersion === 'unavailable'
    || signals.webglVersion === 'unknown'
  ) {
    return 'static'
  }

  const devicePixelRatio = normalizePositiveNumber(signals.devicePixelRatio, 1)
  const hasSeverelyConstrainedMemory = signals.deviceMemoryGigabytes !== null
    && signals.deviceMemoryGigabytes <= 2
  const hasSeverelyConstrainedProcessors = signals.logicalProcessorCount !== null
    && signals.logicalProcessorCount <= 2

  if (
    signals.webglVersion === 'webgl'
    || hasSeverelyConstrainedMemory
    || hasSeverelyConstrainedProcessors
    || devicePixelRatio >= 3
  ) {
    return 'low'
  }

  const hasConstrainedMemory = signals.deviceMemoryGigabytes !== null
    && signals.deviceMemoryGigabytes <= 4
  const hasConstrainedProcessors = signals.logicalProcessorCount !== null
    && signals.logicalProcessorCount <= 4

  if (hasConstrainedMemory || hasConstrainedProcessors || devicePixelRatio > 1.75) {
    return 'medium'
  }

  const hasStrongHardwareHint = (
    signals.deviceMemoryGigabytes !== null && signals.deviceMemoryGigabytes >= 8
  ) || (
    signals.logicalProcessorCount !== null && signals.logicalProcessorCount >= 8
  )

  return hasStrongHardwareHint ? 'high' : 'medium'
}

function describeSandboxQuality(
  signals: SandboxQualitySignals,
  quality: SandboxQuality,
  staticProfileIsRequested = false,
): readonly string[] {
  if (staticProfileIsRequested) {
    return ['已按页面配置使用静态渲染档', '使用静态 SVG 沙盘']
  }

  if (signals.prefersReducedMotion) {
    return ['已尊重系统减少动态效果偏好', '使用静态 SVG 沙盘']
  }

  if (signals.webglVersion === 'unavailable' || signals.webglVersion === 'unknown') {
    return ['WebGL 不可用或尚未检测', '使用静态 SVG 沙盘']
  }

  const qualityReasons = [
    signals.webglVersion === 'webgl2' ? 'WebGL 2 可用' : '仅 WebGL 1 可用',
  ]

  if (signals.deviceMemoryGigabytes !== null) {
    qualityReasons.push(`设备内存提示 ${signals.deviceMemoryGigabytes} GB`)
  }

  if (signals.logicalProcessorCount !== null) {
    qualityReasons.push(`逻辑处理器 ${signals.logicalProcessorCount} 核`)
  }

  qualityReasons.push(`设备像素比 ${signals.devicePixelRatio.toFixed(2)}`)
  qualityReasons.push(`建议 ${quality.toUpperCase()} 质量档`)

  return qualityReasons
}

function detectWebGLVersion(browserDocument: Document): SandboxWebGLVersion {
  try {
    const capabilityCanvas = browserDocument.createElement('canvas')
    const releaseContext = (
      renderingContext: WebGLRenderingContext | WebGL2RenderingContext,
    ) => {
      renderingContext.getExtension('WEBGL_lose_context')?.loseContext()
    }
    const webGL2Context = capabilityCanvas.getContext('webgl2')

    if (webGL2Context) {
      releaseContext(webGL2Context)
      return 'webgl2'
    }

    const webGLContext = capabilityCanvas.getContext('webgl')
    if (webGLContext) {
      releaseContext(webGLContext)
      return 'webgl'
    }
  } catch {
    return 'unavailable'
  }

  return 'unavailable'
}

function readBrowserCapability(
  webglVersion: SandboxWebGLVersion,
  staticProfileIsRequested = false,
): SandboxCapability {
  const browserNavigator = navigator as NavigatorWithDeviceMemory
  const deviceMemoryGigabytes = browserNavigator.deviceMemory !== undefined
    && Number.isFinite(browserNavigator.deviceMemory)
    && browserNavigator.deviceMemory > 0
    ? browserNavigator.deviceMemory
    : null
  const logicalProcessorCount = Number.isFinite(browserNavigator.hardwareConcurrency)
    && browserNavigator.hardwareConcurrency > 0
    ? browserNavigator.hardwareConcurrency
    : null
  const devicePixelRatio = normalizePositiveNumber(window.devicePixelRatio, 1)
  const prefersReducedMotion = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false
  const qualitySignals: SandboxQualitySignals = {
    webglVersion,
    prefersReducedMotion,
    deviceMemoryGigabytes,
    logicalProcessorCount,
    devicePixelRatio,
  }
  const quality = staticProfileIsRequested ? 'static' : selectSandboxQuality(qualitySignals)

  return {
    status: 'ready',
    ...qualitySignals,
    quality,
    qualityReasons: describeSandboxQuality(qualitySignals, quality, staticProfileIsRequested),
  }
}

export function isStaticSandboxProfileRequested(searchParameters: string): boolean {
  return new URLSearchParams(searchParameters).get('sandbox') === 'static'
}

export function useSandboxCapability(): SandboxCapability {
  const [capability, setCapability] = useState<SandboxCapability>(SERVER_CAPABILITY)

  useEffect(() => {
    if (
      typeof window === 'undefined'
      || typeof document === 'undefined'
      || typeof navigator === 'undefined'
    ) {
      return
    }

    const reducedMotionQuery = typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null
    const staticProfileIsRequested = isStaticSandboxProfileRequested(window.location.search)
    let detectedWebGLVersion: SandboxWebGLVersion = 'unknown'
    const refreshCapability = () => {
      const reducedMotionIsRequested = reducedMotionQuery?.matches === true

      if (
        !staticProfileIsRequested
        && !reducedMotionIsRequested
        && detectedWebGLVersion === 'unknown'
      ) {
        detectedWebGLVersion = detectWebGLVersion(document)
      }

      setCapability(readBrowserCapability(detectedWebGLVersion, staticProfileIsRequested))
    }

    refreshCapability()
    reducedMotionQuery?.addEventListener('change', refreshCapability)
    window.addEventListener('resize', refreshCapability)

    return () => {
      reducedMotionQuery?.removeEventListener('change', refreshCapability)
      window.removeEventListener('resize', refreshCapability)
    }
  }, [])

  return capability
}
