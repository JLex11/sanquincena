import { describe, expect, test } from 'bun:test'
import {
  DEBT_CARD_PEEK,
  DEBT_CARD_SWIPE_PROGRESS_THRESHOLD,
  DEBT_CARD_SWIPE_VELOCITY_THRESHOLD,
  debtCardNextSettleIndex,
  debtCardStackTransform,
  debtCardTargetIndex,
  rubberBandDebtCardOffset,
  shouldBeginDebtCardSwipe,
} from '../debtPagerGesture'

describe('constants', () => {
  test('exposes the frozen pager thresholds', () => {
    expect(DEBT_CARD_PEEK).toBe(80)
    expect(DEBT_CARD_SWIPE_PROGRESS_THRESHOLD).toBe(0.35)
    expect(DEBT_CARD_SWIPE_VELOCITY_THRESHOLD).toBe(400)
  })
})

describe('shouldBeginDebtCardSwipe', () => {
  test('claims a clearly vertical swipe in both directions', () => {
    expect(shouldBeginDebtCardSwipe(0, -40, 0, 0)).toBe(true)
    expect(shouldBeginDebtCardSwipe(4, 40, 0, 0)).toBe(true)
    // Slightly diagonal arcs still claim (finger arcs while swiping).
    expect(shouldBeginDebtCardSwipe(7, -12, 0, 0)).toBe(true)
  })

  test('claims vertical motion as soon as touchSlop is crossed', () => {
    // Android asks once at ~8dp; the bar mirrors perfilTabs (>= 4).
    expect(shouldBeginDebtCardSwipe(0, -8, 0, 0)).toBe(true)
    expect(shouldBeginDebtCardSwipe(2, 8, 0, 0)).toBe(true)
    // Velocity-dominant path at slop, agreeing direction (distance alone
    // would fail: 8 is not > 7 * 1.25).
    expect(shouldBeginDebtCardSwipe(7, -8, 100, -600)).toBe(true)
    expect(shouldBeginDebtCardSwipe(-7, 8, -100, 600)).toBe(true)
  })

  test('does not claim horizontal motion', () => {
    expect(shouldBeginDebtCardSwipe(40, 4, 0, 0)).toBe(false)
    expect(shouldBeginDebtCardSwipe(-40, -4, 0, 0)).toBe(false)
    expect(shouldBeginDebtCardSwipe(40, 0, 600, 0)).toBe(false)
  })

  test('leaves ambiguous diagonals alone', () => {
    expect(shouldBeginDebtCardSwipe(8, -8, 0, 0)).toBe(false)
    expect(shouldBeginDebtCardSwipe(-8, 8, 0, 0)).toBe(false)
    expect(shouldBeginDebtCardSwipe(20, -20, 0, 0)).toBe(false)
    expect(shouldBeginDebtCardSwipe(12, 12, 0, 0)).toBe(false)
  })

  test('does not claim without vertical translation, however fast', () => {
    expect(shouldBeginDebtCardSwipe(0, 0, 0, 0)).toBe(false)
    // Below the minimum real vertical movement (< 4), velocity alone
    // never claims — mirroring shouldBeginTabSwipe.
    expect(shouldBeginDebtCardSwipe(0, 0, 0, -600)).toBe(false)
    expect(shouldBeginDebtCardSwipe(5, 3, 0, -600)).toBe(false)
    expect(shouldBeginDebtCardSwipe(0, -3, 0, 600)).toBe(false)
  })

  test('a strong horizontal velocity vetoes an otherwise vertical lean', () => {
    expect(shouldBeginDebtCardSwipe(2, -10, 600, 0)).toBe(false)
    expect(shouldBeginDebtCardSwipe(0, -10, -600, 10)).toBe(false)
    expect(shouldBeginDebtCardSwipe(5, -40, -900, 10)).toBe(false)
  })

  test('velocity against the translation direction does not claim', () => {
    expect(shouldBeginDebtCardSwipe(7, -8, 0, 600)).toBe(false)
    expect(shouldBeginDebtCardSwipe(-7, 8, 0, -600)).toBe(false)
  })
})

describe('rubberBandDebtCardOffset', () => {
  test('passes offsets inside the range through untouched', () => {
    expect(rubberBandDebtCardOffset(0, 100)).toBe(0)
    expect(rubberBandDebtCardOffset(50, 100)).toBe(50)
    expect(rubberBandDebtCardOffset(-50, 100)).toBe(-50)
    // boundaries are inside
    expect(rubberBandDebtCardOffset(100, 100)).toBe(100)
    expect(rubberBandDebtCardOffset(-100, 100)).toBe(-100)
  })

  test('damps overshoot past either end (perfilTabs factor 0.35)', () => {
    // 100 + 50 * 0.35
    expect(rubberBandDebtCardOffset(150, 100)).toBeCloseTo(117.5)
    expect(rubberBandDebtCardOffset(150, 100)).toBeLessThan(150)
    expect(rubberBandDebtCardOffset(150, 100)).toBeGreaterThan(0)
    // sign preserved, magnitude attenuated
    expect(rubberBandDebtCardOffset(-150, 100)).toBeCloseTo(-117.5)
    expect(rubberBandDebtCardOffset(-150, 100)).toBeGreaterThan(-150)
  })

  test('without maxOffset every nonzero drag damps (at-an-end bound 0)', () => {
    expect(rubberBandDebtCardOffset(0)).toBe(0)
    expect(rubberBandDebtCardOffset(100)).toBeCloseTo(35)
    expect(rubberBandDebtCardOffset(-100)).toBeCloseTo(-35)
  })
})

describe('debtCardTargetIndex', () => {
  test('stays put without a committing gesture', () => {
    expect(debtCardTargetIndex(1, 3, 0, 0)).toBe(1)
    // small progress with small velocity changes nothing
    expect(debtCardTargetIndex(1, 3, 0.2, -100)).toBe(1)
    expect(debtCardTargetIndex(1, 3, -0.2, 100)).toBe(1)
    // exactly at the thresholds does not commit
    expect(debtCardTargetIndex(1, 3, 0.35, 0)).toBe(1)
    expect(debtCardTargetIndex(1, 3, -0.35, 0)).toBe(1)
    expect(debtCardTargetIndex(1, 3, 0, -400)).toBe(1)
    expect(debtCardTargetIndex(1, 3, 0, 400)).toBe(1)
  })

  test('progress past the threshold moves one card', () => {
    expect(debtCardTargetIndex(1, 3, 0.5, 0)).toBe(2)
    expect(debtCardTargetIndex(1, 3, -0.5, 0)).toBe(0)
  })

  test('a strong flick moves one card even without progress', () => {
    expect(debtCardTargetIndex(1, 3, 0, -500)).toBe(2)
    expect(debtCardTargetIndex(1, 3, 0, 500)).toBe(0)
  })

  test('clamps at both ends, no wrap-around', () => {
    expect(debtCardTargetIndex(0, 3, -0.5, 0)).toBe(0)
    expect(debtCardTargetIndex(0, 3, 0, 500)).toBe(0)
    expect(debtCardTargetIndex(2, 3, 0.5, 0)).toBe(2)
    expect(debtCardTargetIndex(2, 3, 0, -500)).toBe(2)
  })

  test('degenerate counts always settle on 0', () => {
    expect(debtCardTargetIndex(0, 1, 0.9, -900)).toBe(0)
    expect(debtCardTargetIndex(0, 1, -0.9, 900)).toBe(0)
    expect(debtCardTargetIndex(0, 0, 0.9, -900)).toBe(0)
  })

  test('an out-of-range activeIndex is clamped before moving', () => {
    expect(debtCardTargetIndex(5, 3, 0, 0)).toBe(2)
    expect(debtCardTargetIndex(-2, 3, 0, 0)).toBe(0)
    expect(debtCardTargetIndex(5, 3, -0.5, 0)).toBe(1)
    expect(debtCardTargetIndex(-2, 3, 0.5, 0)).toBe(1)
  })
})

describe('debtCardStackTransform', () => {
  const cardHeight = 252

  test('settled front card rests one peek from the top, unscaled', () => {
    const front = debtCardStackTransform({ index: 1, activeIndex: 1, progress: 0, cardHeight })
    expect(front.distance).toBe(0)
    expect(front.translateY).toBeCloseTo(80)
    expect(front.scale).toBeCloseTo(1)
  })

  test('previous card peeks above, shrunk 4%', () => {
    const prev = debtCardStackTransform({ index: 0, activeIndex: 1, progress: 0, cardHeight })
    expect(prev.distance).toBe(-1)
    // front (80) - peek (80)
    expect(prev.translateY).toBeCloseTo(0)
    expect(prev.scale).toBeCloseTo(0.96)
  })

  test('next card peeks below, shrunk 4%', () => {
    const next = debtCardStackTransform({ index: 2, activeIndex: 1, progress: 0, cardHeight })
    expect(next.distance).toBe(1)
    // 80 + 80
    expect(next.translateY).toBeCloseTo(160)
    expect(next.scale).toBeCloseTo(0.96)
  })

  test('halfway to the next card, both cards sit mid-travel', () => {
    const next = debtCardStackTransform({ index: 2, activeIndex: 1, progress: 0.5, cardHeight })
    expect(next.distance).toBeCloseTo(0.5)
    // 80 + 0.5 * 80, between the next (160) and front (80) anchors
    expect(next.translateY).toBeCloseTo(120)
    expect(next.scale).toBeCloseTo(0.98)

    const front = debtCardStackTransform({ index: 1, activeIndex: 1, progress: 0.5, cardHeight })
    expect(front.distance).toBeCloseTo(-0.5)
    // 80 - 0.5 * 80
    expect(front.translateY).toBeCloseTo(40)
    expect(front.scale).toBeCloseTo(0.98)
  })

  test('at progress 1 the next card IS the front card', () => {
    const next = debtCardStackTransform({ index: 2, activeIndex: 1, progress: 1, cardHeight })
    expect(next.distance).toBeCloseTo(0)
    expect(next.translateY).toBeCloseTo(80)
    expect(next.scale).toBeCloseTo(1)
  })

  test('at progress -1 the previous card becomes the front card', () => {
    const prev = debtCardStackTransform({ index: 0, activeIndex: 1, progress: -1, cardHeight })
    expect(prev.distance).toBeCloseTo(0)
    expect(prev.translateY).toBeCloseTo(80)
    expect(prev.scale).toBeCloseTo(1)
  })

  test('far cards clamp their distance to the neighbour slots', () => {
    const farNext = debtCardStackTransform({ index: 5, activeIndex: 1, progress: 0, cardHeight })
    expect(farNext.distance).toBe(1)
    expect(farNext.translateY).toBeCloseTo(160)
    expect(farNext.scale).toBeCloseTo(0.96)

    const farPrev = debtCardStackTransform({ index: 0, activeIndex: 2, progress: 0, cardHeight })
    expect(farPrev.distance).toBe(-1)
    expect(farPrev.translateY).toBeCloseTo(0)
    expect(farPrev.scale).toBeCloseTo(0.96)
  })
})

describe('debtCardNextSettleIndex', () => {
  test('steps one card toward the target in both directions', () => {
    expect(debtCardNextSettleIndex(0, 3, 5)).toBe(1)
    expect(debtCardNextSettleIndex(3, 0, 5)).toBe(2)
    expect(debtCardNextSettleIndex(2, 4, 5)).toBe(3)
    expect(debtCardNextSettleIndex(2, 1, 5)).toBe(1)
  })

  test('stays when already at the target', () => {
    expect(debtCardNextSettleIndex(2, 2, 5)).toBe(2)
    expect(debtCardNextSettleIndex(0, 0, 1)).toBe(0)
  })

  test('clamps out-of-range inputs to the list', () => {
    expect(debtCardNextSettleIndex(9, 12, 5)).toBe(4)
    expect(debtCardNextSettleIndex(-3, -9, 5)).toBe(0)
    expect(debtCardNextSettleIndex(0, 9, 5)).toBe(1)
    expect(debtCardNextSettleIndex(4, -9, 5)).toBe(3)
  })

  test('single-card and empty lists never move', () => {
    expect(debtCardNextSettleIndex(0, 0, 1)).toBe(0)
    expect(debtCardNextSettleIndex(3, 1, 0)).toBe(0)
  })
})
