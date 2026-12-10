import { describe, expect, test } from 'bun:test'
import {
  shouldBeginSidebarClose,
  shouldBeginSidebarOpen,
  sidebarClosePreviewTranslationX,
  sidebarCloseProgress,
  sidebarOpenProgress,
} from '../sidebarGesture'

describe('shouldBeginSidebarOpen', () => {
  test('claims a plain horizontal swipe as soon as touchSlop is crossed', () => {
    // Android asks once at ~8dp; a bar above that fails normal swipes.
    expect(shouldBeginSidebarOpen(8, 0, 0, 0)).toBe(true)
    expect(shouldBeginSidebarOpen(4, 0, 0, 0)).toBe(true)
    // Slightly diagonal arcs still open (finger arcs upward while swiping).
    expect(shouldBeginSidebarOpen(9, 6, 0, 0)).toBe(true)
  })

  test('claims velocity-dominant flicks with a little translation', () => {
    expect(shouldBeginSidebarOpen(3, 1, 400, 50)).toBe(true)
    expect(shouldBeginSidebarOpen(2, 0, 150, 0)).toBe(true)
  })

  test('does not claim vertical scrolls or leftward motion', () => {
    expect(shouldBeginSidebarOpen(1, 9, 0, 300)).toBe(false)
    expect(shouldBeginSidebarOpen(3, 8, 0, 0)).toBe(false)
    expect(shouldBeginSidebarOpen(-12, 0, -400, 0)).toBe(false)
    // Velocity alone, without agreeing translation, never claims.
    expect(shouldBeginSidebarOpen(0, 0, 600, 0)).toBe(false)
    expect(shouldBeginSidebarOpen(3, 0, -400, 0)).toBe(false)
  })
})

describe('shouldBeginSidebarClose', () => {
  test('mirrors the open thresholds to the left', () => {
    expect(shouldBeginSidebarClose(-8, 0, 0, 0)).toBe(true)
    expect(shouldBeginSidebarClose(-9, -6, 0, 0)).toBe(true)
    expect(shouldBeginSidebarClose(-3, 1, -400, 50)).toBe(true)
  })

  test('does not claim rightward motion or vertical scrolls', () => {
    expect(shouldBeginSidebarClose(12, 0, 400, 0)).toBe(false)
    expect(shouldBeginSidebarClose(-2, 9, 0, 300)).toBe(false)
  })
})

describe('sidebarOpenProgress', () => {
  test('panel leads the finger (gain) from an edge start', () => {
    // width 400, start 20: denominator 380, gain 1.35.
    expect(sidebarOpenProgress(0, 20, 400)).toBe(0)
    expect(sidebarOpenProgress(100, 20, 400)).toBeCloseTo((100 * 1.35) / 380)
    expect(sidebarOpenProgress(400, 20, 400)).toBe(1)
  })

  test('clamps the start so mid-screen swipes stay bounded', () => {
    // Start past 70% of the width clamps to 280; denominator 120.
    expect(sidebarOpenProgress(60, 350, 400)).toBeCloseTo((60 * 1.35) / 120)
  })

  test('negative travel reads zero', () => {
    expect(sidebarOpenProgress(-50, 20, 400)).toBe(0)
  })
})

describe('sidebarCloseProgress', () => {
  test('mirrors the gain against the grab distance', () => {
    // width 400, grab at 300: denominator 300, gain 1.35.
    expect(sidebarCloseProgress(0, 300, 400)).toBe(0)
    expect(sidebarCloseProgress(-100, 300, 400)).toBeCloseTo((100 * 1.35) / 300)
    expect(sidebarCloseProgress(-400, 300, 400)).toBe(1)
  })

  test('clamps a near-edge grab to 30% of the width', () => {
    expect(sidebarCloseProgress(-60, 40, 400)).toBeCloseTo((60 * 1.35) / 120)
  })
})

describe('sidebarClosePreviewTranslationX', () => {
  test('peeks at most 25% of the width, eased like the back transitions', () => {
    expect(sidebarClosePreviewTranslationX(0, 400)).toBe(0)
    // eased(0.5) = 0.75 -> -0.25 * 400 * 0.75
    expect(sidebarClosePreviewTranslationX(0.5, 400)).toBeCloseTo(-75)
    expect(sidebarClosePreviewTranslationX(1, 400)).toBeCloseTo(-100)
  })

  test('clamps out-of-range progress', () => {
    expect(sidebarClosePreviewTranslationX(2, 400)).toBeCloseTo(-100)
    expect(sidebarClosePreviewTranslationX(-1, 400)).toBe(0)
  })
})
