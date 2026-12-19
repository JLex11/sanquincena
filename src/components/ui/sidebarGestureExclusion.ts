import type { ViewRef } from 'nitro-ui-renderer'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

const DEFAULT_PADDING_Y = 8
const exclusionRefs = new Set<() => ViewRef | null>()

/** Registers a horizontal interactive view that must keep swipes away from AppSidebar. */
export function registerSidebarExclusion(getView: () => ViewRef | null): () => void {
  exclusionRefs.add(getView)
  return () => {
    exclusionRefs.delete(getView)
  }
}

/** Pure hit test with a small vertical buffer so near-edge finger drags stay owned by the child. */
export function isPointInExclusionFrame(
  x: number,
  y: number,
  frame: Rect,
  paddingY = DEFAULT_PADDING_Y,
): boolean {
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(frame.width) ||
    !Number.isFinite(frame.height) ||
    frame.width <= 0 ||
    frame.height <= 0
  ) {
    return false
  }
  return (
    x >= frame.x &&
    x <= frame.x + frame.width &&
    y >= frame.y - paddingY &&
    y <= frame.y + frame.height + paddingY
  )
}

/** Returns true when a window-space touch start lands inside any mounted exclusion control. */
export function isPointInSidebarExclusion(windowX: number, windowY: number): boolean {
  for (const getView of exclusionRefs) {
    const view = getView()
    if (!view) continue
    try {
      const frame = view.getFrameInWindow()
      if (isPointInExclusionFrame(windowX, windowY, frame)) return true
    } catch {
      // Recycled or detached views can fail measurement; skip safely.
    }
  }
  return false
}
