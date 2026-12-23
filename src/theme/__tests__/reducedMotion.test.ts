import { describe, expect, test } from 'bun:test'

type BunTestWithModuleMock = typeof import('bun:test') & {
  mock: { module: (specifier: string, factory: () => unknown) => void }
}

const { mock } = (await import('bun:test')) as unknown as BunTestWithModuleMock

let nativeReduceMotion = true

mock.module('app-accessibilitycontrol', () => ({
  AccessibilityControl: class {
    isReduceMotionEnabled() {
      return nativeReduceMotion
    }
  },
}))

const { getDeviceReducedMotion, resolveMotion } = await import('../reducedMotion')

describe('resolveMotion', () => {
  const base = {
    stateChange: 0.12,
    selectionSlide: 0.3,
    surfaceEnter: 0.24,
    surfaceExit: 0.16,
    sharedElement: 0.36,
    sharedElementCurve: 'easeInOut' as const,
    curve: 'easeOut' as const,
  }

  test('returns the original object when reduced motion is disabled', () => {
    expect(resolveMotion(base, false)).toBe(base)
  })

  test('zeroes all durations while preserving curves when reduced motion is enabled', () => {
    const resolved = resolveMotion(base, true)
    expect(resolved).toEqual({
      stateChange: 0,
      selectionSlide: 0,
      surfaceEnter: 0,
      surfaceExit: 0,
      sharedElement: 0,
      sharedElementCurve: 'easeInOut',
      curve: 'easeOut',
    })
    expect(base.surfaceEnter).toBe(0.24)
  })
})

describe('getDeviceReducedMotion', () => {
  test('reads and caches the native reduce-motion flag', () => {
    expect(getDeviceReducedMotion()).toBe(true)
    nativeReduceMotion = false
    expect(getDeviceReducedMotion()).toBe(true)
  })
})
