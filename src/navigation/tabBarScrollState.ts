export const TAB_BAR_TOP_EXPAND_Y = 24
export const TAB_BAR_MIN_COLLAPSE_Y = 48
export const TAB_BAR_COLLAPSE_THRESHOLD = 36
export const TAB_BAR_EXPAND_THRESHOLD = 20

export interface TabBarScrollState {
  collapsed: boolean
  lastY: number | null
  accumulatedDelta: number
}

export function createTabBarScrollState(): TabBarScrollState {
  return {
    collapsed: false,
    lastY: null,
    accumulatedDelta: 0,
  }
}

export function expandTabBarScroll(state: TabBarScrollState): TabBarScrollState {
  if (!state.collapsed && state.accumulatedDelta === 0) return state
  return {
    collapsed: false,
    lastY: state.lastY,
    accumulatedDelta: 0,
  }
}

export function resetTabBarScroll(): TabBarScrollState {
  return createTabBarScrollState()
}

export function stepTabBarScroll(state: TabBarScrollState, rawY: number): TabBarScrollState {
  const y = Number.isFinite(rawY) ? Math.max(0, rawY) : 0

  if (y <= TAB_BAR_TOP_EXPAND_Y) {
    if (!state.collapsed && state.lastY === y && state.accumulatedDelta === 0) return state
    return {
      collapsed: false,
      lastY: y,
      accumulatedDelta: 0,
    }
  }

  if (state.lastY === null) {
    return {
      collapsed: state.collapsed,
      lastY: y,
      accumulatedDelta: 0,
    }
  }

  const delta = y - state.lastY
  if (delta === 0) return state

  // Reset the directional accumulator whenever the user reverses scroll direction.
  const sameDirection =
    state.accumulatedDelta === 0 ||
    (delta > 0 && state.accumulatedDelta > 0) ||
    (delta < 0 && state.accumulatedDelta < 0)
  const accumulatedDelta = sameDirection ? state.accumulatedDelta + delta : delta

  if (
    !state.collapsed &&
    y >= TAB_BAR_MIN_COLLAPSE_Y &&
    accumulatedDelta >= TAB_BAR_COLLAPSE_THRESHOLD
  ) {
    return {
      collapsed: true,
      lastY: y,
      accumulatedDelta: 0,
    }
  }

  if (state.collapsed && accumulatedDelta <= -TAB_BAR_EXPAND_THRESHOLD) {
    return {
      collapsed: false,
      lastY: y,
      accumulatedDelta: 0,
    }
  }

  return {
    collapsed: state.collapsed,
    lastY: y,
    accumulatedDelta,
  }
}
