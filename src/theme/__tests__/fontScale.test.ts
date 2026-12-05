import { describe, expect, test } from 'bun:test'

// The project's bun:test shim does not declare `mock`, so type the runtime export here.
type BunTestWithModuleMock = typeof import('bun:test') & {
  mock: { module: (specifier: string, factory: () => unknown) => void }
}

const { mock } = (await import('bun:test')) as unknown as BunTestWithModuleMock

// fontScale.ts imports the native module at load time; stub it before the dynamic import.
mock.module('app-accessibilitycontrol', () => ({
  AccessibilityControl: class {
    getFontScale() {
      return 1.15
    }
  },
}))

const { clampFontScale, getDeviceFontScale, scaleTypography } = await import('../fontScale')

describe('clampFontScale', () => {
  test('clamps below the minimum to 1', () => {
    expect(clampFontScale(0.8)).toBe(1)
    expect(clampFontScale(1)).toBe(1)
  })

  test('keeps values inside the supported range', () => {
    expect(clampFontScale(1.15)).toBe(1.15)
  })

  test('clamps above the maximum to 1.3', () => {
    expect(clampFontScale(2)).toBe(1.3)
  })

  test('falls back to 1 for non-finite values', () => {
    expect(clampFontScale(Number.NaN)).toBe(1)
    expect(clampFontScale(Number.POSITIVE_INFINITY)).toBe(1)
    expect(clampFontScale(Number.NEGATIVE_INFINITY)).toBe(1)
  })
})

describe('scaleTypography', () => {
  const base = {
    bodyMd: { fontSize: 14, lineHeight: 20, fontWeight: 'regular' as const },
    titleLg: { fontSize: 16, lineHeight: 22, fontWeight: 'semibold' as const },
  }

  test('scales and rounds font sizes and line heights', () => {
    expect(scaleTypography(base, 1.15)).toEqual({
      bodyMd: { fontSize: 16, lineHeight: 23, fontWeight: 'regular' },
      titleLg: { fontSize: 18, lineHeight: 25, fontWeight: 'semibold' },
    })
  })

  test('keeps font weights unchanged', () => {
    const scaled = scaleTypography(base, 1.3)
    expect(scaled.bodyMd.fontWeight).toBe('regular')
    expect(scaled.titleLg.fontWeight).toBe('semibold')
  })

  test('does not mutate the base typography', () => {
    scaleTypography(base, 1.3)
    expect(base).toEqual({
      bodyMd: { fontSize: 14, lineHeight: 20, fontWeight: 'regular' },
      titleLg: { fontSize: 16, lineHeight: 22, fontWeight: 'semibold' },
    })
    expect(base.bodyMd).not.toBe(scaleTypography(base, 1.3).bodyMd)
  })
})

describe('getDeviceFontScale', () => {
  test('returns the clamped native scale', () => {
    expect(getDeviceFontScale()).toBe(1.15)
  })
})
