import { describe, expect, test } from 'bun:test'
import {
  canStartPullToExpand,
  PULL_EXPAND_MIN_FLING_DISTANCE,
  PULL_EXPAND_THRESHOLD,
  PULL_EXPAND_VELOCITY_Y,
  PULL_MAX_HERO_OFFSET,
  PULL_MAX_SURFACE_OFFSET,
  PULL_TOP_TOLERANCE,
  pullToExpandOffset,
  pullToExpandProgress,
  pullToExpandRampTuning,
  shouldBeginPullToExpand,
  shouldCommitPullToExpand,
  shouldTriggerIOSOverscrollPull,
} from '../pullToExpandGesture'

describe('pullToExpandGesture', () => {
  test('canStartPullToExpand requires enabled, closed, and at the top', () => {
    expect(canStartPullToExpand({ enabled: true, scrollY: 0, open: false })).toBe(true)
    expect(canStartPullToExpand({ enabled: true, scrollY: PULL_TOP_TOLERANCE, open: false })).toBe(
      true,
    )
    expect(canStartPullToExpand({ enabled: true, scrollY: -4, open: false })).toBe(true)
    expect(
      canStartPullToExpand({ enabled: true, scrollY: PULL_TOP_TOLERANCE + 1, open: false }),
    ).toBe(false)
    expect(canStartPullToExpand({ enabled: true, scrollY: 0, open: true })).toBe(false)
    expect(canStartPullToExpand({ enabled: false, scrollY: 0, open: false })).toBe(false)
  })

  test('shouldBeginPullToExpand accepts downward pulls and leaves upward/sideways drags free', () => {
    expect(shouldBeginPullToExpand(0, 8, 0, 100)).toBe(true)
    expect(shouldBeginPullToExpand(4, 10, 20, 80)).toBe(true)
    expect(shouldBeginPullToExpand(0, 3, 0, 220)).toBe(true)
    // Upward scroll
    expect(shouldBeginPullToExpand(0, -10, 0, -200)).toBe(false)
    // Horizontal swipe should not expand the hero.
    expect(shouldBeginPullToExpand(10, 6, 300, 100)).toBe(false)
    expect(shouldBeginPullToExpand(-12, 8, -250, 80)).toBe(false)
    // Too small
    expect(shouldBeginPullToExpand(0, 2, 0, 50)).toBe(false)
  })

  test('pullToExpandProgress clamps to [0, 1]', () => {
    expect(pullToExpandProgress(-10)).toBe(0)
    expect(pullToExpandProgress(0)).toBe(0)
    expect(pullToExpandProgress(PULL_EXPAND_THRESHOLD / 2)).toBe(0.5)
    expect(pullToExpandProgress(PULL_EXPAND_THRESHOLD)).toBe(1)
    expect(pullToExpandProgress(PULL_EXPAND_THRESHOLD * 3)).toBe(1)
  })

  test('pullToExpandOffset is smooth, monotonic, and bounded by maxOffset', () => {
    expect(pullToExpandOffset(-20, PULL_MAX_SURFACE_OFFSET)).toBe(0)
    expect(pullToExpandOffset(0, PULL_MAX_SURFACE_OFFSET)).toBe(0)
    const small = pullToExpandOffset(20, PULL_MAX_SURFACE_OFFSET)
    const medium = pullToExpandOffset(64, PULL_MAX_SURFACE_OFFSET)
    const large = pullToExpandOffset(500, PULL_MAX_SURFACE_OFFSET)
    expect(small).toBeGreaterThan(0)
    expect(medium).toBeGreaterThan(small)
    expect(large).toBeGreaterThan(medium)
    expect(large).toBeLessThan(PULL_MAX_SURFACE_OFFSET)
    expect(pullToExpandOffset(64, PULL_MAX_HERO_OFFSET)).toBeLessThan(PULL_MAX_HERO_OFFSET)
  })

  test('pullToExpandRampTuning produces valid normalized values', () => {
    const tuning = pullToExpandRampTuning()
    expect(tuning.minGap).toBeGreaterThan(0)
    expect(tuning.minGap).toBeLessThan(0.5)
    expect(tuning.hysteresis).toBeGreaterThan(0)
    expect(tuning.hysteresis).toBeLessThan(tuning.minGap)
  })

  test('shouldCommitPullToExpand honors detent, threshold, and downward fling', () => {
    expect(shouldCommitPullToExpand(10, 0, true)).toBe(true)
    expect(shouldCommitPullToExpand(PULL_EXPAND_THRESHOLD, 0, false)).toBe(true)
    expect(
      shouldCommitPullToExpand(PULL_EXPAND_MIN_FLING_DISTANCE, PULL_EXPAND_VELOCITY_Y, false),
    ).toBe(true)
    // Short fling or slow drag below threshold
    expect(
      shouldCommitPullToExpand(PULL_EXPAND_MIN_FLING_DISTANCE - 1, PULL_EXPAND_VELOCITY_Y, false),
    ).toBe(false)
    expect(shouldCommitPullToExpand(PULL_EXPAND_THRESHOLD - 1, 100, false)).toBe(false)
    // Retracted upward after partial pull
    expect(shouldCommitPullToExpand(10, -300, false)).toBe(false)
  })

  test('shouldTriggerIOSOverscrollPull fires once when crossing negative threshold', () => {
    expect(shouldTriggerIOSOverscrollPull(-PULL_EXPAND_THRESHOLD, true, true, false)).toBe(true)
    expect(shouldTriggerIOSOverscrollPull(-PULL_EXPAND_THRESHOLD - 20, true, true, false)).toBe(
      true,
    )
    expect(shouldTriggerIOSOverscrollPull(-PULL_EXPAND_THRESHOLD + 1, true, true, false)).toBe(
      false,
    )
    expect(shouldTriggerIOSOverscrollPull(-PULL_EXPAND_THRESHOLD - 10, false, true, false)).toBe(
      false,
    )
    expect(shouldTriggerIOSOverscrollPull(-PULL_EXPAND_THRESHOLD - 10, true, false, false)).toBe(
      false,
    )
    expect(shouldTriggerIOSOverscrollPull(-PULL_EXPAND_THRESHOLD - 10, true, true, true)).toBe(
      false,
    )
  })
})
