import type { IconName } from '../assets/icons'
import type { RootTabParamList, TimelineFilterParams } from './types'

export type SidebarTabName = keyof RootTabParamList

/**
 * Where a sidebar row goes. `tab` and `nested` resolve through the
 * `MainTabs` screen of the root stack (nested screen names are plain strings
 * because they target another tab's stack); `root` is a screen of the root
 * stack itself.
 */
export type SidebarDestinationTarget =
  | { kind: 'tab'; tab: SidebarTabName }
  | {
      kind: 'nested'
      tab: 'PlanTab'
      screen: 'MiMotoHome' | 'DeudasHome' | 'MetasHome' | 'NominaEquipoHome'
    }
  | { kind: 'nested'; tab: 'PlanTab'; screen: 'LineaTemporalHome'; params?: TimelineFilterParams }
  | { kind: 'movement'; key: string }
  | { kind: 'closing'; periodKey: string }
  | { kind: 'root'; route: 'Prestaciones' | 'Comprobantes' | 'BandejaSheet' | 'PerfilConfig' }

export interface SidebarDestination {
  id: string
  label: string
  icon: IconName
  target: SidebarDestinationTarget
  /** Route name reported while this destination is the focused screen. */
  activeRoute: string
  /** Tab the destination belongs to; drives the selected-tab highlight. */
  activeTab?: SidebarTabName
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
  {
    id: 'assistant',
    label: 'Asistente',
    icon: 'sparkle',
    target: { kind: 'tab', tab: 'AsistenteTab' },
    activeRoute: 'Asistente',
    activeTab: 'AsistenteTab',
  },
]

export const SIDEBAR_PROFILE: SidebarDestination = {
  id: 'profile',
  label: 'Perfil',
  icon: 'user',
  target: { kind: 'root', route: 'PerfilConfig' },
  activeRoute: 'PerfilConfig',
}

const planning: readonly SidebarDestination[] = [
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
    label: 'Deudas y cobros',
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
]

const management: readonly SidebarDestination[] = [
  {
    id: 'inbox',
    label: 'Bandeja',
    icon: 'clipboard',
    target: { kind: 'root', route: 'BandejaSheet' },
    activeRoute: 'BandejaSheet',
    activeTab: 'PlataTab',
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
    id: 'moto',
    label: 'Mi moto',
    icon: 'moto',
    target: { kind: 'nested', tab: 'PlanTab', screen: 'MiMotoHome' },
    activeRoute: 'MiMotoHome',
    activeTab: 'PlanTab',
  },
  {
    id: 'payroll',
    label: 'Prestaciones',
    icon: 'briefcase',
    target: { kind: 'root', route: 'Prestaciones' },
    activeRoute: 'Prestaciones',
    activeTab: 'PlanTab',
  },
]

export const SIDEBAR_BUSINESS_PAYROLL: SidebarDestination = {
  id: 'businessPayroll',
  label: 'Nómina y equipo',
  icon: 'briefcase',
  target: { kind: 'nested', tab: 'PlanTab', screen: 'NominaEquipoHome' },
  activeRoute: 'NominaEquipoHome',
  activeTab: 'PlanTab',
}

export const SIDEBAR_GROUPS = [
  { title: 'Planificación', destinations: planning },
  { title: 'Gestión', destinations: management },
]

export const SIDEBAR_PAGE_DESTINATIONS: readonly SidebarDestination[] = [
  ...SIDEBAR_GROUPS.flatMap((group) => group.destinations),
  SIDEBAR_BUSINESS_PAYROLL,
]

export const SIDEBAR_DESTINATIONS: readonly SidebarDestination[] = [
  ...SIDEBAR_TAB_DESTINATIONS,
  SIDEBAR_PROFILE,
  ...SIDEBAR_PAGE_DESTINATIONS,
]

/** Tab that owns a focused route, or undefined for routes outside the tabs. */
export function tabForRoute(routeName: string | null | undefined): SidebarTabName | undefined {
  if (!routeName) return undefined
  return SIDEBAR_DESTINATIONS.find((destination) => destination.activeRoute === routeName)
    ?.activeTab
}
