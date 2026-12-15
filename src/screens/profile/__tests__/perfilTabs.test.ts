import { describe, expect, test } from 'bun:test'
import { resolvePayCycle } from '../../../domain/payCycle'
import type { MovementRule } from '../../../domain/types'
import {
  daysForPaydayChoice,
  decideSwipeTab,
  isInsidePagerGestureZone,
  pagerIndexForOffset,
  paydayChoiceForDays,
  paydaySetting,
  perfilTabIndex,
  profilePanels,
  resolvePagerTarget,
  rubberBandOffset,
  shouldBeginTabSwipe,
  tabFromRouteParam,
} from '../perfilTabs'

describe('paydaySetting', () => {
  const today = '2026-12-14'
  const salary: MovementRule = {
    id: 'income',
    kind: 'income',
    title: 'Salario',
    amount: 1_500_000,
    category: 'Ingresos',
    frequency: 'semimonthly',
    semimonthlyDays: [15, 30],
    startDateISO: '2026-01-01',
    pocketId: 'operating',
    active: true,
  }

  test('edits the same income that determines the cycle despite different manual days', () => {
    const rules = [salary]
    expect(paydaySetting(resolvePayCycle({ rules }, [5], today), rules)).toEqual({
      title: 'Salario',
      subtitle: '$1.500.000 · Días 15 y 30',
      ruleId: 'income',
    })
  })

  test('falls back to manual days after the salary has ended', () => {
    const rules = [{ ...salary, endDateISO: '2026-12-01' }]
    expect(paydaySetting(resolvePayCycle({ rules }, [5], today), rules)).toEqual({
      title: 'Días de pago',
      subtitle: 'Mensual · Día 5',
      ruleId: undefined,
    })
  })

  test('does not present estimated days as configured', () => {
    expect(paydaySetting(resolvePayCycle({ rules: [] }, undefined, today), []).subtitle).toBe(
      'Por configurar',
    )
  })
})

describe('profilePanels', () => {
  test('reserves only the menu and symmetric gutters before calculating the pager width', () => {
    expect(profilePanels(360, false)).toEqual({ panelWidth: 360, menuWidth: 0, gutter: 0 })
    expect(profilePanels(800, true)).toEqual({ panelWidth: 480, menuWidth: 320, gutter: 0 })
    expect(profilePanels(1280, true)).toEqual({ panelWidth: 760, menuWidth: 360, gutter: 80 })
  })
  test('keeps the same selected page after rotating or collapsing the side panel', () => {
    for (const [width, split] of [
      [800, true],
      [360, false],
      [1280, true],
      [740, false],
    ] as const) {
      const { panelWidth } = profilePanels(width, split)
      expect(pagerIndexForOffset(-2 * panelWidth, panelWidth, 3)).toBe(2)
    }
  })
})

describe('tabFromRouteParam', () => {
  test('opens General for missing or unknown params', () => {
    expect(tabFromRouteParam(undefined)).toBe('preferencias')
    expect(tabFromRouteParam('otra')).toBe('preferencias')
    expect(tabFromRouteParam(42)).toBe('preferencias')
  })

  test('accepts the known tabs', () => {
    expect(tabFromRouteParam('perfil')).toBe('perfil')
    expect(tabFromRouteParam('preferencias')).toBe('preferencias')
    expect(tabFromRouteParam('captura')).toBe('captura')
  })
})

describe('decideSwipeTab', () => {
  const at = (translationX: number, velocityX: number, currentIndex: number) =>
    decideSwipeTab({ translationX, velocityX, currentIndex, tabCount: 3 })

  test('swipe left advances, swipe right goes back', () => {
    expect(at(-120, 0, 0)).toBe(1)
    expect(at(-120, 0, 1)).toBe(2)
    expect(at(120, 0, 2)).toBe(1)
    expect(at(120, 0, 1)).toBe(0)
  })

  test('clamps at both ends', () => {
    expect(at(-120, 0, 2)).toBe(2)
    expect(at(120, 0, 0)).toBe(0)
  })

  test('short slow drags do not switch', () => {
    expect(at(-40, 0, 1)).toBe(1)
    expect(at(71, 100, 1)).toBe(1)
    expect(at(0, 900, 1)).toBe(1)
  })

  test('fast short flicks switch when velocity agrees with direction', () => {
    expect(at(-24, -600, 0)).toBe(1)
    expect(at(24, 600, 2)).toBe(1)
    expect(at(-24, 600, 0)).toBe(0)
  })
})

describe('shouldBeginTabSwipe', () => {
  test('claims clearly horizontal motion', () => {
    expect(shouldBeginTabSwipe(40, 4, 0, 0)).toBe(true)
    expect(shouldBeginTabSwipe(20, 0, 600, 50)).toBe(true)
    // sin traslación horizontal previa, la velocidad sola no reclama el gesto
    expect(shouldBeginTabSwipe(0, 0, 600, 100)).toBe(false)
  })

  test('claims horizontal motion as soon as touchSlop is crossed (~8-12 dp) in both directions', () => {
    // Android asks once at ~8 dp; requiring 16 dp would fail normal swipes.
    expect(shouldBeginTabSwipe(-8, 0, 0, 0)).toBe(true)
    expect(shouldBeginTabSwipe(8, 0, 0, 0)).toBe(true)
    expect(shouldBeginTabSwipe(-12, 2, -300, 0)).toBe(true)
    expect(shouldBeginTabSwipe(12, -2, 300, 0)).toBe(true)
    expect(shouldBeginTabSwipe(-10, 4, 0, 0)).toBe(true)
    expect(shouldBeginTabSwipe(10, -4, 0, 0)).toBe(true)
    // velocity-dominant path at touchSlop, agreeing direction
    // (distance alone would fail: 8 is not > 7 * 1.25)
    expect(shouldBeginTabSwipe(-8, 7, -600, 100)).toBe(true)
    expect(shouldBeginTabSwipe(8, -7, 600, -100)).toBe(true)
  })

  test('does not claim with zero horizontal translation even with velocity', () => {
    expect(shouldBeginTabSwipe(0, 0, -600, 0)).toBe(false)
    expect(shouldBeginTabSwipe(0, 0, 600, 100)).toBe(false)
    expect(shouldBeginTabSwipe(0, 5, -900, 10)).toBe(false)
    // below the minimum real horizontal movement
    expect(shouldBeginTabSwipe(3, 0, -600, 0)).toBe(false)
    expect(shouldBeginTabSwipe(-3, 0, 600, 0)).toBe(false)
  })

  test('leaves vertical scrolls and still touches alone', () => {
    expect(shouldBeginTabSwipe(4, 60, 0, 0)).toBe(false)
    expect(shouldBeginTabSwipe(20, 20, 0, 0)).toBe(false)
    expect(shouldBeginTabSwipe(0, 0, 0, 0)).toBe(false)
  })

  test('leaves diagonal and vertical-dominant motion alone', () => {
    expect(shouldBeginTabSwipe(8, 8, 0, 0)).toBe(false)
    expect(shouldBeginTabSwipe(-8, 8, 0, 0)).toBe(false)
    expect(shouldBeginTabSwipe(8, -8, 0, 0)).toBe(false)
    expect(shouldBeginTabSwipe(-12, 12, 0, 0)).toBe(false)
    expect(shouldBeginTabSwipe(4, -40, 100, -600)).toBe(false)
    expect(shouldBeginTabSwipe(-4, 40, -100, 600)).toBe(false)
    // velocity against translation direction does not claim by velocity,
    // and distance is not dominant enough here
    expect(shouldBeginTabSwipe(-8, 7, 600, 0)).toBe(false)
    expect(shouldBeginTabSwipe(8, -7, -600, 0)).toBe(false)
  })

  test('ignores near-diagonal motion with tiny velocities so vertical scroll is kept', () => {
    // almost diagonal with tiny speeds: velocity must never claim the pan
    expect(shouldBeginTabSwipe(4, 4, 6, 4)).toBe(false)
    expect(shouldBeginTabSwipe(-4, -4, -6, -4)).toBe(false)
    // a real horizontal flick past touchSlop still claims it
    expect(shouldBeginTabSwipe(6, 5, 180, 30)).toBe(true)
    expect(shouldBeginTabSwipe(-6, 5, -180, 30)).toBe(true)
  })
})

describe('isInsidePagerGestureZone', () => {
  const width = 300

  test('accepts touches that started inside the pager area', () => {
    // no movement yet: location is the start
    expect(isInsidePagerGestureZone(150, 0, width)).toBe(true)
    // moved right: start was 100 (110 - 10)
    expect(isInsidePagerGestureZone(110, 10, width)).toBe(true)
    // moved left: start was 200 (190 - -10)
    expect(isInsidePagerGestureZone(190, -10, width)).toBe(true)
  })

  test('accepts touches started inside even if the finger moved toward an edge', () => {
    // started at 20, finger now at 10 near the left edge (location is current)
    expect(isInsidePagerGestureZone(10, -10, width)).toBe(true)
    // started at 280, finger now at 290 near the right edge
    expect(isInsidePagerGestureZone(290, 10, width)).toBe(true)
    // started at 280, finger moved further right past the inset boundary
    expect(isInsidePagerGestureZone(295, 15, width)).toBe(true)
  })

  test('rejects touches that started on the left edge', () => {
    expect(isInsidePagerGestureZone(0, 0, width)).toBe(false)
    expect(isInsidePagerGestureZone(8, 0, width)).toBe(false)
    expect(isInsidePagerGestureZone(15, 0, width)).toBe(false)
    // boundary is inclusive
    expect(isInsidePagerGestureZone(16, 0, width)).toBe(true)
    // started at 8 but moved right into the zone: still an edge start
    expect(isInsidePagerGestureZone(18, 10, width)).toBe(false)
  })

  test('rejects touches that started on the right edge', () => {
    expect(isInsidePagerGestureZone(285, 0, width)).toBe(false)
    expect(isInsidePagerGestureZone(292, 0, width)).toBe(false)
    expect(isInsidePagerGestureZone(300, 0, width)).toBe(false)
    // boundary is inclusive: pageWidth - edgeInset = 284
    expect(isInsidePagerGestureZone(284, 0, width)).toBe(true)
    // started at 292 but moved left into the zone: still an edge start
    expect(isInsidePagerGestureZone(282, -10, width)).toBe(false)
  })

  test('honours a custom edge inset', () => {
    expect(isInsidePagerGestureZone(20, 0, width, 24)).toBe(false)
    expect(isInsidePagerGestureZone(24, 0, width, 24)).toBe(true)
    expect(isInsidePagerGestureZone(276, 0, width, 24)).toBe(true)
    expect(isInsidePagerGestureZone(277, 0, width, 24)).toBe(false)
  })

  test('rejects degenerate widths', () => {
    expect(isInsidePagerGestureZone(16, 0, 32)).toBe(false)
    expect(isInsidePagerGestureZone(16, 0, 20)).toBe(false)
    expect(isInsidePagerGestureZone(0, 0, 0)).toBe(false)
    expect(isInsidePagerGestureZone(10, 0, 32, 16)).toBe(false)
    // just above the degenerate threshold leaves a valid strip
    expect(isInsidePagerGestureZone(16, 0, 33)).toBe(true)
  })
})

describe('perfilTabIndex', () => {
  test('matches the segmented order', () => {
    expect(perfilTabIndex('preferencias')).toBe(0)
    expect(perfilTabIndex('captura')).toBe(1)
    expect(perfilTabIndex('perfil')).toBe(2)
  })
})

describe('paydayChoiceForDays', () => {
  test('maps saved days to choices', () => {
    expect(paydayChoiceForDays([])).toBe('15/30')
    expect(paydayChoiceForDays([15, 30])).toBe('15/30')
    expect(paydayChoiceForDays([30])).toBe('30')
    expect(paydayChoiceForDays([15])).toBe('15')
    expect(paydayChoiceForDays([5, 20])).toBe('custom')
    expect(paydayChoiceForDays([7])).toBe('custom')
  })

  test('round-trips the preset choices', () => {
    expect(daysForPaydayChoice('15/30')).toEqual([15, 30])
    expect(daysForPaydayChoice('30')).toEqual([30])
    expect(daysForPaydayChoice('15')).toEqual([15])
    expect(paydayChoiceForDays(daysForPaydayChoice('15/30'))).toBe('15/30')
  })
})
describe('rubberBandOffset', () => {
  test('passes through offsets inside the range', () => {
    expect(rubberBandOffset(-100, -600, 0)).toBe(-100)
    expect(rubberBandOffset(0, -600, 0)).toBe(0)
    expect(rubberBandOffset(-600, -600, 0)).toBe(-600)
  })

  test('damps overshoot past both edges', () => {
    expect(rubberBandOffset(100, -600, 0)).toBeCloseTo(35)
    expect(rubberBandOffset(-700, -600, 0)).toBeCloseTo(-635)
    expect(rubberBandOffset(100, -600, 0, 0.5)).toBeCloseTo(50)
  })
})

describe('pagerIndexForOffset', () => {
  test('rounds to the nearest page and clamps', () => {
    expect(pagerIndexForOffset(0, 300, 3)).toBe(0)
    expect(pagerIndexForOffset(-149, 300, 3)).toBe(0)
    expect(pagerIndexForOffset(-151, 300, 3)).toBe(1)
    expect(pagerIndexForOffset(-450, 300, 3)).toBe(2)
    expect(pagerIndexForOffset(120, 300, 3)).toBe(0)
    expect(pagerIndexForOffset(-900, 300, 3)).toBe(2)
  })

  test('degenerate geometry stays on the first page', () => {
    expect(pagerIndexForOffset(-100, 0, 3)).toBe(0)
    expect(pagerIndexForOffset(-100, 300, 0)).toBe(0)
  })
})

describe('resolvePagerTarget', () => {
  const resolve = (offsetX: number, velocityX: number) =>
    resolvePagerTarget({ offsetX, velocityX, width: 300, count: 3 })

  test('settles on the nearest page without velocity', () => {
    expect(resolve(-80, 0)).toBe(0)
    expect(resolve(-170, 0)).toBe(1)
    expect(resolve(-430, 0)).toBe(1)
    expect(resolve(-470, 0)).toBe(2)
  })

  test('a fast flick advances even from a short drag', () => {
    expect(resolve(-40, -900)).toBe(1)
    expect(resolve(-560, 900)).toBe(1)
  })

  test('a flick against the drag direction returns to the origin page', () => {
    expect(resolve(-170, 1200)).toBe(0)
  })

  test('clamps at both ends', () => {
    expect(resolve(60, 2000)).toBe(0)
    expect(resolve(-640, -2000)).toBe(2)
  })

  test('without originIndex a very fast flick can project two pages away', () => {
    expect(resolvePagerTarget({ offsetX: 0, velocityX: -3500, width: 300, count: 3 })).toBe(2)
    expect(resolvePagerTarget({ offsetX: -600, velocityX: 3500, width: 300, count: 3 })).toBe(0)
  })

  test('with originIndex a very fast flick advances at most one page', () => {
    const from = (originIndex: number, offsetX: number, velocityX: number) =>
      resolvePagerTarget({ offsetX, velocityX, width: 300, count: 3, originIndex })

    // flick left from page 0: never jumps 0 -> 2
    expect(from(0, 0, -3500)).toBe(1)
    expect(from(0, -40, -3500)).toBe(1)
    // flick right from page 2: never jumps 2 -> 0
    expect(from(2, -600, 3500)).toBe(1)
    expect(from(2, -560, 3500)).toBe(1)
    // from the middle page, extreme flicks go at most one page either way
    expect(from(1, -300, -3500)).toBe(2)
    expect(from(1, -300, 3500)).toBe(0)
    // extreme flicks against the drag still stay within +-1 of the origin
    expect(from(0, 0, 3500)).toBe(0)
    expect(from(2, -600, -3500)).toBe(2)
  })

  test('with originIndex a long drag advances at most one page (ViewPager style)', () => {
    const from = (originIndex: number, offsetX: number, velocityX: number) =>
      resolvePagerTarget({ offsetX, velocityX, width: 300, count: 3, originIndex })

    // dragging two full pages left from page 0 still lands on page 1 only
    expect(from(0, -600, 0)).toBe(1)
    expect(from(0, -600, -2000)).toBe(1)
    // dragging two full pages right from page 2 still lands on page 1 only
    expect(from(2, 0, 0)).toBe(1)
    expect(from(2, 0, 2000)).toBe(1)
    // even an over-drag past the edges never leaves the +-1 window
    expect(from(0, -1200, -3000)).toBe(1)
    expect(from(2, 1200, 3000)).toBe(1)
  })

  test('with originIndex normal settles are unchanged', () => {
    const from = (originIndex: number, offsetX: number, velocityX: number) =>
      resolvePagerTarget({ offsetX, velocityX, width: 300, count: 3, originIndex })

    expect(from(0, -80, 0)).toBe(0)
    expect(from(0, -170, 0)).toBe(1)
    expect(from(1, -300, 0)).toBe(1)
    expect(from(2, -560, 900)).toBe(1)
    expect(from(1, -40 - 300, -900)).toBe(2)
  })
})
