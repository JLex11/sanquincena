import type { IconName } from '../assets/icons'
import type { RootTabParamList } from './types'

export type SidebarTabName = keyof RootTabParamList

/**
 * Where a sidebar row goes. `tab` and `nested` resolve through the
 * `MainTabs` screen of the root stack (nested screen names are plain strings
 * because they target another tab's stack); `root` is a screen of the root
 * stack itself.
 */
export type SidebarDestinationTarget =
  | { kind: 'tab'; tab: SidebarTabName }
  | { kind: 'nested'; tab: SidebarTabName; screen: string }
  | { kind: 'root'; route: 'Prestaciones' | 'Comprobantes' | 'Asistente' | 'BandejaSheet' }

export interface SidebarDestination {
  id: string
  label: string
  icon: IconName
  target: SidebarDestinationTarget
  /** Route name reported while this destination is the focused screen. */
  activeRoute: string
  /** Tab the destination belongs to; drives the selected-tab highlight. */
  activeTab: SidebarTabName
}

export const SIDEBAR_TAB_DESTINATIONS: readonly SidebarDestination[] = [
  {
    id: 'hoy',
    label: 'Hoy',
    icon: 'resumen',
    target: { kind: 'tab', tab: 'HoyTab' },
    activeRoute: 'HoyHome',
    activeTab: 'HoyTab',
  },
  {
    id: 'plan',
    label: 'Plan',
    icon: 'timeline',
    target: { kind: 'tab', tab: 'PlanTab' },
    activeRoute: 'PlanHome',
    activeTab: 'PlanTab',
  },
  {
    id: 'plata',
    label: 'Plata',
    icon: 'movements',
    target: { kind: 'tab', tab: 'PlataTab' },
    activeRoute: 'MovimientosHome',
    activeTab: 'PlataTab',
  },
]

/** Pages that used to hide behind cards inside the tabs. */
export const SIDEBAR_PAGE_DESTINATIONS: readonly SidebarDestination[] = [
  {
    id: 'timeline',
    label: 'Línea temporal',
    icon: 'timeline',
    target: { kind: 'nested', tab: 'PlanTab', screen: 'LineaTemporalHome' },
    activeRoute: 'LineaTemporalHome',
    activeTab: 'PlanTab',
  },
  {
    id: 'debts',
    label: 'Deudas y por cobrar',
    icon: 'debts',
    target: { kind: 'nested', tab: 'PlanTab', screen: 'DeudasHome' },
    activeRoute: 'DeudasHome',
    activeTab: 'PlanTab',
  },
  {
    id: 'goals',
    label: 'Metas',
    icon: 'target',
    target: { kind: 'nested', tab: 'PlanTab', screen: 'MetasHome' },
    activeRoute: 'MetasHome',
    activeTab: 'PlanTab',
  },
  {
    id: 'payroll',
    label: 'Prestaciones',
    icon: 'calendar',
    target: { kind: 'root', route: 'Prestaciones' },
    activeRoute: 'Prestaciones',
    activeTab: 'PlanTab',
  },
  {
    id: 'receipts',
    label: 'Comprobantes',
    icon: 'receipt',
    target: { kind: 'root', route: 'Comprobantes' },
    activeRoute: 'Comprobantes',
    activeTab: 'PlataTab',
  },
  {
    id: 'assistant',
    label: 'Asistente',
    icon: 'sparkle',
    target: { kind: 'root', route: 'Asistente' },
    activeRoute: 'Asistente',
    activeTab: 'HoyTab',
  },
]

export const SIDEBAR_DESTINATIONS: readonly SidebarDestination[] = [
  ...SIDEBAR_TAB_DESTINATIONS,
  ...SIDEBAR_PAGE_DESTINATIONS,
]

/**
 * Screens that render `FloatingHeader` with the sidebar button enabled: the
 * only ones where the swipe-right-to-open gesture is armed.
 */
export const SIDEBAR_GESTURE_ROUTES: readonly string[] = [
  'HoyHome',
  'PlanHome',
  'MovimientosHome',
  'LineaTemporalHome',
  'DeudasHome',
  'MetasHome',
]

/** Tab that owns a focused route, or undefined for routes outside the tabs. */
export function tabForRoute(routeName: string | null | undefined): SidebarTabName | undefined {
  if (!routeName) return undefined
  return SIDEBAR_DESTINATIONS.find((destination) => destination.activeRoute === routeName)
    ?.activeTab
}
