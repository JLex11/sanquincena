import { describe, expect, test } from 'bun:test'
import {
  createTabBarScrollState,
  expandTabBarScroll,
  resetTabBarScroll,
  stepTabBarScroll,
  TAB_BAR_COLLAPSE_THRESHOLD,
  TAB_BAR_EXPAND_THRESHOLD,
  TAB_BAR_MIN_COLLAPSE_Y,
  TAB_BAR_TOP_EXPAND_Y,
} from '../tabBarScrollState'

describe('tabBarScrollState', () => {
  test('stays expanded while near top or below downward threshold', () => {
    let state = createTabBarScrollState()
    state = stepTabBarScroll(state, 10)
    expect(state.collapsed).toBe(false)

    // Still below MIN_COLLAPSE_Y even with a large delta from top.
    state = stepTabBarScroll(state, TAB_BAR_MIN_COLLAPSE_Y - 1)
    expect(state.collapsed).toBe(false)

    // Past MIN_COLLAPSE_Y, a downward move smaller than COLLAPSE_THRESHOLD stays expanded.
    state = createTabBarScrollState()
    state = stepTabBarScroll(state, 40)
    state = stepTabBarScroll(state, 40 + TAB_BAR_COLLAPSE_THRESHOLD - 1)
    expect(state.collapsed).toBe(false)
  })

  test('collapses once downward scroll passes min Y and collapse threshold', () => {
    let state = createTabBarScrollState()
    state = stepTabBarScroll(state, 30)
    expect(state.collapsed).toBe(false)

    state = stepTabBarScroll(state, 30 + TAB_BAR_COLLAPSE_THRESHOLD)
    expect(state.collapsed).toBe(true)
  })

  test('expands once upward scroll reaches expand threshold', () => {
    let state = createTabBarScrollState()
    state = stepTabBarScroll(state, 40)
    state = stepTabBarScroll(state, 120)
    expect(state.collapsed).toBe(true)

    // Small upward jitter does not expand yet.
    state = stepTabBarScroll(state, 120 - (TAB_BAR_EXPAND_THRESHOLD - 5))
    expect(state.collapsed).toBe(true)

    // Crossing the threshold expands the dock.
    state = stepTabBarScroll(state, 120 - TAB_BAR_EXPAND_THRESHOLD)
    expect(state.collapsed).toBe(false)
  })

  test('expands immediately when returning near top or bouncing negative', () => {
    let state = createTabBarScrollState()
    state = stepTabBarScroll(state, 40)
    state = stepTabBarScroll(state, 120)
    expect(state.collapsed).toBe(true)

    state = stepTabBarScroll(state, TAB_BAR_TOP_EXPAND_Y)
    expect(state.collapsed).toBe(false)

    state = stepTabBarScroll(state, 40)
    state = stepTabBarScroll(state, 120)
    expect(state.collapsed).toBe(true)

    state = stepTabBarScroll(state, -15)
    expect(state.collapsed).toBe(false)
    expect(state.lastY).toBe(0)
  })

  test('direction reversal resets accumulator before triggering', () => {
    let state = createTabBarScrollState()
    state = stepTabBarScroll(state, 50)
    state = stepTabBarScroll(state, 75) // +25 down (< 36)
    expect(state.collapsed).toBe(false)

    state = stepTabBarScroll(state, 65) // -10 up (resets down accumulator)
    expect(state.collapsed).toBe(false)

    state = stepTabBarScroll(state, 85) // +20 down (< 36 from reversal)
    expect(state.collapsed).toBe(false)

    state = stepTabBarScroll(state, 105) // +40 down (>= 36)
    expect(state.collapsed).toBe(true)
  })

  test('expand and reset restore expanded state', () => {
    let state = createTabBarScrollState()
    state = stepTabBarScroll(state, 40)
    state = stepTabBarScroll(state, 120)
    expect(state.collapsed).toBe(true)

    const expanded = expandTabBarScroll(state)
    expect(expanded.collapsed).toBe(false)
    expect(expanded.lastY).toBe(120)

    const reset = resetTabBarScroll()
    expect(reset.collapsed).toBe(false)
    expect(reset.lastY).toBeNull()
  })
})
