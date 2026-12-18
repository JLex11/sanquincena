import { describe, expect, test } from 'bun:test'
import {
  consumeExplicitSubPageNavigation,
  isPeerPageRoute,
  markExplicitSubPageNavigation,
  PRIMARY_TAB,
  shouldResetTabToHome,
  shouldReturnToPrimaryTabOnBack,
  TAB_HOME_ROUTES,
  tabHomeTarget,
} from '../tabReset'

describe('TAB_HOME_ROUTES', () => {
  test('tab presses pop to the existing home instead of pushing another copy', () => {
    expect(tabHomeTarget('PlanTab')).toEqual({
      screen: 'PlanTab',
      params: { screen: 'PlanHome', pop: true },
    })
  })
  test('maps every tab to its home route', () => {
    expect(TAB_HOME_ROUTES).toEqual({
      HoyTab: 'HoyHome',
      PlanTab: 'PlanHome',
      PlataTab: 'MovimientosHome',
      AsistenteTab: 'Asistente',
    })
  })
})

describe('isPeerPageRoute', () => {
  test('flags the Plan sub-pages, not homes or details', () => {
    expect(isPeerPageRoute('LineaTemporalHome')).toBe(true)
    expect(isPeerPageRoute('DeudasHome')).toBe(true)
    expect(isPeerPageRoute('MetasHome')).toBe(true)
    expect(isPeerPageRoute('MiMotoHome')).toBe(true)
    expect(isPeerPageRoute('PlanHome')).toBe(false)
    expect(isPeerPageRoute('MovimientoDetalle')).toBe(false)
    expect(isPeerPageRoute(null)).toBe(false)
  })
})

describe('shouldResetTabToHome', () => {
  test('assistant preserves explicit timeline links and resets incidental arrivals', () => {
    expect(shouldResetTabToHome('Asistente', 'LineaTemporalHome', true)).toBe(false)
    expect(shouldResetTabToHome('Asistente', 'LineaTemporalHome', false)).toBe(true)
    expect(shouldResetTabToHome('LineaTemporalHome', 'Asistente', false)).toBe(false)
  })

  test('resets when a peer sub-page gains focus from another tab', () => {
    expect(shouldResetTabToHome('HoyHome', 'LineaTemporalHome', false)).toBe(true)
    expect(shouldResetTabToHome('MovimientosHome', 'DeudasHome', false)).toBe(true)
  })

  test('keeps explicit sub-page navigations', () => {
    expect(shouldResetTabToHome('HoyHome', 'LineaTemporalHome', true)).toBe(false)
    expect(shouldResetTabToHome('HoyHome', 'MiMotoHome', true)).toBe(false)
    expect(shouldResetTabToHome('HoyHome', 'MiMotoHome', false)).toBe(true)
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

describe('shouldReturnToPrimaryTabOnBack', () => {
  test('returns to HoyTab from any secondary main tab, and exits on HoyTab', () => {
    expect(PRIMARY_TAB).toBe('HoyTab')
    expect(shouldReturnToPrimaryTabOnBack('HoyTab')).toBe(false)
    expect(shouldReturnToPrimaryTabOnBack('PlanTab')).toBe(true)
    expect(shouldReturnToPrimaryTabOnBack('PlataTab')).toBe(true)
    expect(shouldReturnToPrimaryTabOnBack('AsistenteTab')).toBe(true)
    expect(shouldReturnToPrimaryTabOnBack(undefined)).toBe(false)
    expect(shouldReturnToPrimaryTabOnBack(null)).toBe(false)
  })
})
