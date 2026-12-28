import { describe, expect, test } from 'bun:test'
import {
  pocketCardHeight,
  SIDEBAR_COMMIT_PROGRESS,
  SIDEBAR_DRAG_GAIN,
  SIDEBAR_HAPTIC_RAMP_MIN_STEP,
  SIDEBAR_HAPTIC_RAMP_TRAVEL,
  shouldBeginSidebarClose,
  sidebarClosePreviewTranslationX,
  sidebarCloseProgress,
  sidebarCloseRampProgress,
  sidebarCloseRampTuning,
} from '../sidebarGesture'

describe('shouldBeginSidebarClose', () => {
  test('claims horizontal and velocity-dominant leftward swipes', () => {
    expect(shouldBeginSidebarClose(-8, 0, 0, 0)).toBe(true)
    expect(shouldBeginSidebarClose(-9, -6, 0, 0)).toBe(true)
    expect(shouldBeginSidebarClose(-3, 1, -400, 50)).toBe(true)
  })

  test('does not claim rightward motion or vertical scrolls', () => {
    expect(shouldBeginSidebarClose(12, 0, 400, 0)).toBe(false)
    expect(shouldBeginSidebarClose(-2, 9, 0, 300)).toBe(false)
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
describe('sidebar haptic ramp progress', () => {
  // Phone-class width in points: getFrame() reports dp, not device pixels.
  const width = 400
  const closeCommit = (start: number) =>
    (SIDEBAR_COMMIT_PROGRESS * Math.max(start, width * 0.3)) / SIDEBAR_DRAG_GAIN

  test('close maps the commit point and its tuning', () => {
    const start = 300
    const commit = closeCommit(start)
    expect(commit).toBeLessThan(SIDEBAR_HAPTIC_RAMP_TRAVEL)
    expect(sidebarCloseProgress(-commit, start, width)).toBeCloseTo(SIDEBAR_COMMIT_PROGRESS)
    expect(sidebarCloseRampProgress(0, start, width)).toBe(0)
    expect(sidebarCloseRampProgress(-commit / 2, start, width)).toBeCloseTo(0.5)
    expect(sidebarCloseRampProgress(-commit, start, width)).toBeCloseTo(1)
    expect(sidebarCloseRampProgress(-commit - 50, start, width)).toBe(1)

    const sample = -commit / 2
    expect(
      sidebarCloseRampProgress(sample, start, width) -
        sidebarCloseRampProgress(sample + SIDEBAR_HAPTIC_RAMP_MIN_STEP, start, width),
    ).toBeCloseTo(sidebarCloseRampTuning(start, width).minGap)
  })

  test('close from near the edge also fits the window to the available travel', () => {
    // A grab inside 30% of the width clamps to 0.3 × width, so the commit
    // sits only ~31 pt away.
    const start = 40
    const commit = closeCommit(start)
    expect(commit).toBeCloseTo((SIDEBAR_COMMIT_PROGRESS * width * 0.3) / SIDEBAR_DRAG_GAIN)
    expect(sidebarCloseRampProgress(0, start, width)).toBe(0)
    expect(sidebarCloseRampProgress(-commit, start, width)).toBeCloseTo(1)
    // The near-edge grab has a shorter window, so its normalized gap is wider.
    expect(sidebarCloseRampTuning(start, width).minGap).toBeGreaterThan(
      sidebarCloseRampTuning(300, width).minGap,
    )
  })
})

describe('pocketCardHeight', () => {
  const spacing = { xs: 4, sm: 8, md: 12, lg: 16 }
  const typography = (scale: number) => {
    const lh = (value: number) => ({ lineHeight: Math.round(value * scale) })
    return {
      displayXl: lh(52),
      labelLg: lh(20),
      titleMd: lh(20),
      bodySm: lh(16),
      headlineMd: lh(24),
    }
  }

  test('sizes cards using scaled typography and spacing', () => {
    expect(pocketCardHeight(typography(1), spacing)).toBe(112)
    expect(pocketCardHeight(typography(1.3), spacing)).toBe(136)
  })
})
