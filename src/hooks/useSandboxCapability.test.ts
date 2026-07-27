import { describe, expect, it } from 'vitest'
import type { SandboxQualitySignals } from './useSandboxCapability'
import {
  isStaticSandboxProfileRequested,
  selectSandboxQuality,
} from './useSandboxCapability'

const DESKTOP_WEBGL2_SIGNALS: SandboxQualitySignals = {
  webglVersion: 'webgl2',
  prefersReducedMotion: false,
  deviceMemoryGigabytes: 8,
  logicalProcessorCount: 8,
  devicePixelRatio: 1.5,
}

describe('selectSandboxQuality', () => {
  it('uses the static fallback before WebGL can be confirmed', () => {
    expect(selectSandboxQuality({
      ...DESKTOP_WEBGL2_SIGNALS,
      webglVersion: 'unknown',
    })).toBe('static')

    expect(selectSandboxQuality({
      ...DESKTOP_WEBGL2_SIGNALS,
      webglVersion: 'unavailable',
    })).toBe('static')
  })

  it('respects the reduced-motion preference even when WebGL2 is available', () => {
    expect(selectSandboxQuality({
      ...DESKTOP_WEBGL2_SIGNALS,
      prefersReducedMotion: true,
    })).toBe('static')
  })

  it('selects high quality for WebGL2 with strong hardware hints', () => {
    expect(selectSandboxQuality(DESKTOP_WEBGL2_SIGNALS)).toBe('high')
  })

  it('selects medium quality for moderate memory, processors, or pixel density', () => {
    expect(selectSandboxQuality({
      ...DESKTOP_WEBGL2_SIGNALS,
      deviceMemoryGigabytes: 4,
    })).toBe('medium')

    expect(selectSandboxQuality({
      ...DESKTOP_WEBGL2_SIGNALS,
      logicalProcessorCount: 4,
    })).toBe('medium')

    expect(selectSandboxQuality({
      ...DESKTOP_WEBGL2_SIGNALS,
      devicePixelRatio: 2,
    })).toBe('medium')
  })

  it('selects low quality for WebGL1 or severely constrained device hints', () => {
    expect(selectSandboxQuality({
      ...DESKTOP_WEBGL2_SIGNALS,
      webglVersion: 'webgl',
    })).toBe('low')

    expect(selectSandboxQuality({
      ...DESKTOP_WEBGL2_SIGNALS,
      deviceMemoryGigabytes: 2,
    })).toBe('low')

    expect(selectSandboxQuality({
      ...DESKTOP_WEBGL2_SIGNALS,
      logicalProcessorCount: 2,
    })).toBe('low')

    expect(selectSandboxQuality({
      ...DESKTOP_WEBGL2_SIGNALS,
      devicePixelRatio: 3,
    })).toBe('low')
  })

  it('keeps WebGL2 at medium quality when hardware hints are unavailable', () => {
    expect(selectSandboxQuality({
      ...DESKTOP_WEBGL2_SIGNALS,
      deviceMemoryGigabytes: null,
      logicalProcessorCount: null,
    })).toBe('medium')
  })
})

describe('isStaticSandboxProfileRequested', () => {
  it('only enables the deterministic static profile for an explicit query value', () => {
    expect(isStaticSandboxProfileRequested('?sandbox=static')).toBe(true)
    expect(isStaticSandboxProfileRequested('?sandbox=webgl')).toBe(false)
    expect(isStaticSandboxProfileRequested('?view=city')).toBe(false)
  })
})
