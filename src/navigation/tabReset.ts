import {
  SIDEBAR_PAGE_DESTINATIONS,
  SIDEBAR_TAB_DESTINATIONS,
  type SidebarTabName,
  tabForRoute,
} from './sidebarDestinations'

/**
 * Tab stacks in nitro-ui-navigation preserve their last focused screen:
 * switching to a tab (bottom bar or a bare navigate to the tab) only
 * focuses it, sub-pages included. The sidebar sub-pages (Linea temporal,
 * Deudas, Metas) are peers of the tab roots, not details, so arriving at a
 * tab from another one must land on its home page — otherwise e.g. Plan
 * keeps landing on the last visited sub-page forever.
 *
 * Parent navigation state does not carry child stack state in NitroUI, so
 * arrivals are detected from FloatingHeader focus reports (see
 * AppSidebarProvider), not from route state traversal.
 */

/** Home route of each tab (the screen its tab destination points at). */
export const TAB_HOME_ROUTES: Record<SidebarTabName, string> = Object.fromEntries(
  SIDEBAR_TAB_DESTINATIONS.flatMap((destination) =>
    destination.target.kind === 'tab'
      ? [[destination.target.tab, destination.activeRoute] as const]
      : [],
  ),
) as Record<SidebarTabName, string>

export const PRIMARY_TAB: SidebarTabName = 'HoyTab'

/** Pop to the existing home instead of pushing a second copy above a detail. */
export function tabHomeTarget(tab: SidebarTabName) {
  return { screen: tab, params: { screen: TAB_HOME_ROUTES[tab], pop: true } }
}

/**
 * Android Back at the root of a secondary tab (Plan, Plata, Asistente)
 * returns to the primary Hoy tab first; only Back on Hoy exits the app.
 */
export function shouldReturnToPrimaryTabOnBack(
  activeTab: SidebarTabName | null | undefined,
): boolean {
  return activeTab != null && activeTab !== PRIMARY_TAB
}

/** Sub-pages pushed inside a tab stack that read as peer pages, not details. */
const PEER_PAGE_ROUTES: ReadonlySet<string> = new Set(
  SIDEBAR_PAGE_DESTINATIONS.filter((destination) => destination.target.kind === 'nested').map(
    (destination) => destination.activeRoute,
  ),
)

export function isPeerPageRoute(routeName: string | null | undefined): boolean {
  return routeName != null && PEER_PAGE_ROUTES.has(routeName)
}

/**
 * Whether focusing focusedRoute right after previousRoute must reset the
 * focused tab to its home: the two routes belong to different tabs, the
 * newly focused one is a peer sub-page, and the arrival was not an explicit
 * navigation to that sub-page (sidebar rows, deep links from the assistant
 * / reminder intents). Same-tab arrivals (in-stack navigation, returning
 * from a detail) never reset.
 */
export function shouldResetTabToHome(
  previousRoute: string | null,
  focusedRoute: string,
  explicitSubPageNavigation: boolean,
): boolean {
  if (explicitSubPageNavigation) return false
  if (!previousRoute || previousRoute === focusedRoute) return false
  const previousTab = tabForRoute(previousRoute)
  const focusedTab = tabForRoute(focusedRoute)
  if (!previousTab || !focusedTab || previousTab === focusedTab) return false
  return isPeerPageRoute(focusedRoute)
}

// Explicit sub-page navigations (sidebar rows, assistant/reminder/cierre
// deep links) mark themselves right before dispatching so the tab-switch
// reset above leaves them alone. The mark is one-shot and short-lived: a
// manual tab switch moments later is not affected beyond this window.
const EXPLICIT_WINDOW_MS = 1500
let explicitMarkedAt = 0

export function markExplicitSubPageNavigation(now: number = Date.now()): void {
  explicitMarkedAt = now
}

export function consumeExplicitSubPageNavigation(now: number = Date.now()): boolean {
  const fresh = explicitMarkedAt > 0 && now - explicitMarkedAt <= EXPLICIT_WINDOW_MS
  explicitMarkedAt = 0
  return fresh
}
