import { describe, expect, test } from 'bun:test'
import {
  consumeExplicitSubPageNavigation,
  isPeerPageRoute,
  markExplicitSubPageNavigation,
  shouldResetTabToHome,
  TAB_HOME_ROUTES,
} from '../tabReset'

describe('TAB_HOME_ROUTES', () => {
  test('maps every tab to its home route', () => {
    expect(TAB_HOME_ROUTES).toEqual({
      HoyTab: 'HoyHome',
      PlanTab: 'PlanHome',
      PlataTab: 'MovimientosHome',
    })
  })
})

describe('isPeerPageRoute', () => {
  test('flags the Plan sub-pages, not homes or details', () => {
    expect(isPeerPageRoute('LineaTemporalHome')).toBe(true)
    expect(isPeerPageRoute('DeudasHome')).toBe(true)
    expect(isPeerPageRoute('MetasHome')).toBe(true)
    expect(isPeerPageRoute('PlanHome')).toBe(false)
    expect(isPeerPageRoute('MovimientoDetalle')).toBe(false)
    expect(isPeerPageRoute(null)).toBe(false)
  })
})

describe('shouldResetTabToHome', () => {
  test('resets when a peer sub-page gains focus from another tab', () => {
    expect(shouldResetTabToHome('HoyHome', 'LineaTemporalHome', false)).toBe(true)
    expect(shouldResetTabToHome('MovimientosHome', 'DeudasHome', false)).toBe(true)
  })

  test('keeps explicit sub-page navigations', () => {
    expect(shouldResetTabToHome('HoyHome', 'LineaTemporalHome', true)).toBe(false)
  })

  test('does not reset within the same tab (in-stack navigation, back from detail)', () => {
    expect(shouldResetTabToHome('PlanHome', 'LineaTemporalHome', false)).toBe(false)
    expect(shouldResetTabToHome('LineaTemporalHome', 'LineaTemporalHome', false)).toBe(false)
  })

  test('does not reset without a previous route or across unknown routes', () => {
    expect(shouldResetTabToHome(null, 'LineaTemporalHome', false)).toBe(false)
    expect(shouldResetTabToHome('MovimientoDetalle', 'LineaTemporalHome', false)).toBe(false)
  })

  test('does not reset when the focused route is a tab home', () => {
    expect(shouldResetTabToHome('LineaTemporalHome', 'HoyHome', false)).toBe(false)
    expect(shouldResetTabToHome('HoyHome', 'PlanHome', false)).toBe(false)
  })
})

describe('explicit sub-page mark', () => {
  test('is one-shot and expires', () => {
    markExplicitSubPageNavigation(1000)
    expect(consumeExplicitSubPageNavigation(1200)).toBe(true)
    expect(consumeExplicitSubPageNavigation(1200)).toBe(false)
    markExplicitSubPageNavigation(1000)
    expect(consumeExplicitSubPageNavigation(10000)).toBe(false)
  })
})
