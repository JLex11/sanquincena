import { describe, expect, test } from 'bun:test'
import {
  SIDEBAR_DESTINATIONS,
  SIDEBAR_GESTURE_ROUTES,
  SIDEBAR_GROUPS,
  SIDEBAR_PAGE_DESTINATIONS,
  SIDEBAR_PROFILE,
  SIDEBAR_TAB_DESTINATIONS,
  tabForRoute,
} from '../../navigation/sidebarDestinations'

describe('sidebar destinations', () => {
  test('ids are unique across tabs and pages', () => {
    const ids = SIDEBAR_DESTINATIONS.map((destination) => destination.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  test('tab destinations cover the four tabs exactly once in bar order', () => {
    const tabs = SIDEBAR_TAB_DESTINATIONS.map((destination) =>
      destination.target.kind === 'tab' ? destination.target.tab : null,
    )
    expect(tabs).toEqual(['HoyTab', 'PlanTab', 'PlataTab', 'AsistenteTab'])
  })

  test('page destinations point at real screens', () => {
    const planScreens = ['LineaTemporalHome', 'DeudasHome', 'MetasHome', 'MiMotoHome']
    const rootRoutes = ['Prestaciones', 'Comprobantes', 'BandejaSheet']
    for (const destination of SIDEBAR_PAGE_DESTINATIONS) {
      if (destination.target.kind === 'nested') {
        expect(destination.target.tab).toBe('PlanTab')
        expect(planScreens).toContain(destination.target.screen)
      } else if (destination.target.kind === 'root') {
        expect(rootRoutes).toContain(destination.target.route)
      } else {
        throw new Error(`unexpected page target: ${destination.id}`)
      }
    }
  })

  test('groups shortcuts without repeating tab roots', () => {
    expect(SIDEBAR_PROFILE.target).toEqual({ kind: 'root', route: 'PerfilConfig' })
    expect(SIDEBAR_GROUPS.map((group) => group.destinations.map((row) => row.id))).toEqual([
      ['timeline', 'debts', 'goals'],
      ['inbox', 'receipts', 'moto', 'payroll'],
    ])
  })

  test('every destination declares the route that highlights it', () => {
    for (const destination of SIDEBAR_DESTINATIONS) {
      expect(destination.activeRoute.length).toBeGreaterThan(0)
      expect(destination.label.length).toBeGreaterThan(0)
    }
  })
})

describe('tabForRoute', () => {
  test('maps tab roots and their sub-pages to their tab', () => {
    expect(tabForRoute('HoyHome')).toBe('HoyTab')
    expect(tabForRoute('PlanHome')).toBe('PlanTab')
    expect(tabForRoute('LineaTemporalHome')).toBe('PlanTab')
    expect(tabForRoute('DeudasHome')).toBe('PlanTab')
    expect(tabForRoute('MetasHome')).toBe('PlanTab')
    expect(tabForRoute('MiMotoHome')).toBe('PlanTab')
    expect(tabForRoute('MovimientosHome')).toBe('PlataTab')
    expect(tabForRoute('Asistente')).toBe('AsistenteTab')
    expect(tabForRoute('Comprobantes')).toBe('PlataTab')
  })

  test('unknown or missing routes have no tab', () => {
    expect(tabForRoute('MovimientoDetalle')).toBeUndefined()
    expect(tabForRoute(null)).toBeUndefined()
    expect(tabForRoute(undefined)).toBeUndefined()
  })
})

describe('SIDEBAR_GESTURE_ROUTES', () => {
  test('arms the gesture only on the four root screens', () => {
    expect(SIDEBAR_GESTURE_ROUTES).toEqual(['HoyHome', 'PlanHome', 'MovimientosHome', 'Asistente'])
    // Root-stack pages render without the sidebar button: no gesture there.
    expect(SIDEBAR_GESTURE_ROUTES).not.toContain('Prestaciones')
    expect(SIDEBAR_GESTURE_ROUTES).not.toContain('Comprobantes')
  })

  test('every gesture route is a declared active route', () => {
    const activeRoutes = SIDEBAR_DESTINATIONS.map((destination) => destination.activeRoute)
    for (const route of SIDEBAR_GESTURE_ROUTES) expect(activeRoutes).toContain(route)
  })
})
