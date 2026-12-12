import { SidebarBack } from 'app-sidebarback'

let instance: SidebarBack | undefined
let unavailable = false

/**
 * Predictive-back bridge for the sidebar (Android). Best effort like the
 * haptics wrapper: on iOS the module is a no-op, and when the native object
 * is not registered (tests) every call silently does nothing. Callers never
 * need to guard.
 */
function getInstance(): SidebarBack | null {
  if (unavailable) return null
  try {
    instance ??= new SidebarBack()
    return instance
  } catch {
    unavailable = true
    return null
  }
}

export interface SidebarBackHandlers {
  /** Per-frame predictive progress (0..1) and the edge it started from. */
  onProgress: (progress: number, swipeEdge: string) => void
  /** The gesture was cancelled (finger lifted short of committing). */
  onCancelled: () => void
  /** The gesture committed, or the back button was pressed while enabled. */
  onCommitted: () => void
}

/**
 * Registers (or with null, clears) the predictive-back handlers. Register
 * before enabling: an enabled callback with no handlers would swallow the
 * back gesture silently.
 */
export function registerSidebarBackHandlers(handlers: SidebarBackHandlers | null): void {
  const bridge = getInstance()
  if (!bridge) return
  try {
    if (handlers) {
      bridge.setOnBackProgress(handlers.onProgress)
      bridge.setOnBackCancelled(handlers.onCancelled)
      bridge.setOnBackCommitted(handlers.onCommitted)
    } else {
      bridge.clearOnBackProgress()
      bridge.clearOnBackCancelled()
      bridge.clearOnBackCommitted()
    }
  } catch {
    unavailable = true
  }
}

/**
 * Enables or disables the native predictive-back callback. While enabled it
 * wins back-press arbitration over the navigation stacks, so the sidebar
 * follows the system gesture instead of a screen popping underneath it.
 */
export function setSidebarBackEnabled(enabled: boolean): void {
  const bridge = getInstance()
  if (!bridge) return
  try {
    bridge.setEnabled(enabled)
  } catch {
    unavailable = true
  }
}
