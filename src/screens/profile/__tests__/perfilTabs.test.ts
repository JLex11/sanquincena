import { describe, expect, test } from 'bun:test'
import {
  daysForPaydayChoice,
  decideSwipeTab,
  pagerIndexForOffset,
  paydayChoiceForDays,
  perfilTabIndex,
  resolvePagerTarget,
  rubberBandOffset,
  shouldBeginTabSwipe,
  tabFromRouteParam,
} from '../perfilTabs'

describe('tabFromRouteParam', () => {
  test('defaults to perfil for missing or unknown params', () => {
    expect(tabFromRouteParam(undefined)).toBe('perfil')
    expect(tabFromRouteParam('otra')).toBe('perfil')
    expect(tabFromRouteParam(42)).toBe('perfil')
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

  test('leaves vertical scrolls and still touches alone', () => {
    expect(shouldBeginTabSwipe(4, 60, 0, 0)).toBe(false)
    expect(shouldBeginTabSwipe(20, 20, 0, 0)).toBe(false)
    expect(shouldBeginTabSwipe(0, 0, 0, 0)).toBe(false)
  })
})

describe('perfilTabIndex', () => {
  test('matches the segmented order', () => {
    expect(perfilTabIndex('perfil')).toBe(0)
    expect(perfilTabIndex('preferencias')).toBe(1)
    expect(perfilTabIndex('captura')).toBe(2)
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
})
