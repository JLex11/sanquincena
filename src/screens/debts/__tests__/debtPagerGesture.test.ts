import { describe, expect, test } from 'bun:test'
import {
  DEBT_CARD_PEEK,
  DEBT_CARD_SWIPE_PROGRESS_THRESHOLD,
  DEBT_CARD_SWIPE_VELOCITY_THRESHOLD,
  debtCardDistance,
  debtCardNextSettleIndex,
  debtCardPaintOrder,
  debtCardSlots,
  debtCardStackTransform,
  debtCardTargetIndex,
  debtCardWindow,
  shouldBeginDebtCardSwipe,
} from '../debtPagerGesture'

describe('constants', () => {
  test('exposes the frozen pager thresholds', () => {
    expect(DEBT_CARD_PEEK).toBe(60)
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

describe('circular deck', () => {
  test('repeated swipes wrap in either direction, one step at a time', () => {
    for (const count of [2, 3, 4, 5, 8]) {
      for (const direction of [-1, 1]) {
        let active = 0
        for (let i = 0; i < count * 3; i++) {
          const next = debtCardTargetIndex(active, count, direction, 0)
          expect(next).toBe((active + direction + count) % count)
          expect(debtCardNextSettleIndex(active, next, count)).toBe(next)
          if (count > 2) expect(debtCardDistance(active, next, count)).toBe(direction)
          const window = debtCardWindow(active, count)
          expect(new Set(window).size).toBe(Math.min(5, count))
          for (const index of debtCardSlots(next, count)) expect(window).toContain(index)
          active = next
        }
        expect(active).toBe(0)
      }
    }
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

  test('wraps at both ends on a drag or flick', () => {
    expect(debtCardTargetIndex(0, 3, -0.5, 0)).toBe(2)
    expect(debtCardTargetIndex(0, 3, 0, 500)).toBe(2)
    expect(debtCardTargetIndex(2, 3, 0.5, 0)).toBe(0)
    expect(debtCardTargetIndex(2, 3, 0, -500)).toBe(0)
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
  const at = (index: number, activeIndex: number, targetIndex: number, progress01: number) =>
    debtCardStackTransform({ index, activeIndex, targetIndex, progress01, count: 5 })

  test('three debts: both tappable strips follow the visible order at every position', () => {
    expect(debtCardSlots(0, 0)).toEqual([])
    expect(debtCardSlots(0, 1)).toEqual([0])
    expect(debtCardSlots(0, 2)).toEqual([0, 1])
    expect(debtCardSlots(1, 2)).toEqual([1, 0])
    for (const slots of [
      [0, 2, 1],
      [1, 0, 2],
      [2, 1, 0],
    ]) {
      const activeIndex = slots[0]!
      expect(debtCardSlots(activeIndex, 3)).toEqual(slots)
      expect(debtCardPaintOrder(activeIndex, activeIndex, 3)).toEqual([...slots].reverse())
      expect(
        slots.map(
          (index) =>
            debtCardStackTransform({
              index,
              activeIndex,
              targetIndex: activeIndex,
              progress01: 0,
              count: 3,
            }).translateY,
        ),
      ).toEqual([0, 60, 120])
    }
  })

  test('preloaded cards stay behind the strips through forward and reverse transitions', () => {
    for (let active = 0; active < 5; active++) {
      for (const target of debtCardSlots(active, 5).slice(1)) {
        for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
          const front = progress > 0.5 ? target : active
          const order = debtCardPaintOrder(active, front, 5)
          expect(order.slice(-3).reverse()).toEqual(debtCardSlots(front, 5))
          expect(new Set(order).size).toBe(order.length)
          for (const index of order) {
            const y = at(index, active, target, progress).translateY
            expect(y).toBeGreaterThanOrEqual(0)
            expect(y).toBeLessThanOrEqual(120)
            expect(y).toBe(at(index, target, active, 1 - progress).translateY)
          }
        }
      }
    }
  })

  test('wrap transitions settle at the same geometry as the destination deck', () => {
    for (const [active, target] of [
      [0, 4],
      [4, 0],
    ] as const) {
      for (const index of debtCardWindow(active, 5)) {
        expect(at(index, active, target, 1).translateY).toBe(
          at(index, target, target, 0).translateY,
        )
      }
    }
  })

  test('resting deck: front flush top, prev below it, next below prev, far cards parked', () => {
    expect(at(2, 2, 2, 0).translateY).toBe(0)
    expect(at(1, 2, 2, 0).translateY).toBe(60)
    expect(at(3, 2, 2, 0).translateY).toBe(120)
    expect(at(0, 2, 2, 0).translateY).toBe(60)
    expect(at(4, 2, 2, 0).translateY).toBe(60)
    expect(at(1, 2, 2, 0).distance).toBe(-1)
  })

  test('first card: last card is the previous strip', () => {
    expect(at(0, 0, 0, 0).translateY).toBe(0)
    expect(at(4, 0, 0, 0).translateY).toBe(60)
    expect(at(1, 0, 0, 0).translateY).toBe(120)
  })

  test('swipe to next: front sinks to the below slot, next rises to front, prev hides', () => {
    expect(at(2, 2, 3, 1).translateY).toBe(60)
    expect(at(3, 2, 3, 1).translateY).toBe(0)
    expect(at(1, 2, 3, 1).translateY).toBe(60)
    expect(at(4, 2, 3, 1).translateY).toBe(120)
    expect(at(2, 2, 3, 0.5).translateY).toBe(30)
    expect(at(3, 2, 3, 0.5).translateY).toBe(60)
  })

  test('swipe to prev: prev rises to front, front sinks toward the next slot', () => {
    expect(at(1, 2, 1, 1).translateY).toBe(0)
    expect(at(2, 2, 1, 1).translateY).toBe(120)
    expect(at(3, 2, 1, 1).translateY).toBe(60)
    expect(at(0, 2, 1, 1).translateY).toBe(60)
  })

  test('scale shrinks with slot depth', () => {
    expect(at(2, 2, 2, 0).scale).toBeCloseTo(1)
    expect(at(1, 2, 2, 0).scale).toBeCloseTo(0.965)
    expect(at(3, 2, 2, 0).scale).toBeCloseTo(0.93)
  })
})

describe('debtCardNextSettleIndex', () => {
  test('steps one card toward the target in both directions', () => {
    expect(debtCardNextSettleIndex(0, 3, 5)).toBe(4)
    expect(debtCardNextSettleIndex(3, 0, 5)).toBe(4)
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
    expect(debtCardNextSettleIndex(0, 9, 5)).toBe(4)
    expect(debtCardNextSettleIndex(4, -9, 5)).toBe(0)
  })

  test('single-card and empty lists never move', () => {
    expect(debtCardNextSettleIndex(0, 0, 1)).toBe(0)
    expect(debtCardNextSettleIndex(3, 1, 0)).toBe(0)
  })
})
