import { describe, expect, test } from 'bun:test'
import {
  daysForPaydayChoice,
  decideSwipeTab,
  paydayChoiceForDays,
  perfilTabIndex,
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
