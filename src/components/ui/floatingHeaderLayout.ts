import { Fragment, isValidElement, type ReactNode } from 'react'

export interface FloatingHeaderTitleInsetsOptions {
  /** Icon buttons reserved at the top-left (sidebar button included by the caller). */
  leftActions: number
  /** Icon buttons reserved at the top-right (avatar included by the caller). */
  rightActions: number
  pageMargin: number
  /** Gap between adjacent buttons, and between a button cluster and the title. */
  gap: number
  barHeight: number
}

export interface FloatingHeaderTitleInsets {
  /** Space reserved by the left actions alone. */
  leftInset: number
  /** Space reserved by the right actions alone. */
  rightInset: number
  /**
   * Equal inset applied to both sides of the title container. Using the larger
   * side on both ends keeps the title centered on the screen no matter how
   * many actions each side carries, even if a button appears later.
   */
  sideInset: number
}

function insetForActions(
  actions: number,
  pageMargin: number,
  gap: number,
  barHeight: number,
): number {
  const slots = Math.max(0, Math.trunc(actions) || 0)
  return pageMargin + slots * barHeight + Math.max(0, slots - 1) * gap + (slots > 0 ? gap : 0)
}

export function getFloatingHeaderTitleInsets({
  leftActions,
  rightActions,
  pageMargin,
  gap,
  barHeight,
}: FloatingHeaderTitleInsetsOptions): FloatingHeaderTitleInsets {
  const leftInset = insetForActions(leftActions, pageMargin, gap, barHeight)
  const rightInset = insetForActions(rightActions, pageMargin, gap, barHeight)
  return { leftInset, rightInset, sideInset: Math.max(leftInset, rightInset) }
}

export type FloatingHeaderActionsMode = 'none' | 'direct' | 'menu'

export interface FloatingHeaderActionsLayout {
  mode: FloatingHeaderActionsMode
  /** Right-side header slots reserved for the elevated view actions. */
  slots: 0 | 1
}

/**
 * Resolves how elevated view actions render on the right of `FloatingHeader`:
 * 0 items renders nothing, 1 renders its direct icon button, and 2+ collapses
 * behind the vertical overflow button (⋮).
 */
export function resolveFloatingHeaderActionsMode(count: number): FloatingHeaderActionsLayout {
  const normalized = Math.max(0, Math.trunc(count) || 0)
  if (normalized === 0) return { mode: 'none', slots: 0 }
  if (normalized === 1) return { mode: 'direct', slots: 1 }
  return { mode: 'menu', slots: 1 }
}

/**
 * Counts direct header actions in a React tree so the title reservation grows
 * automatically when a button is added. Fragments and arrays are flattened;
 * null/undefined/boolean placeholders (conditional actions) are skipped. A
 * wrapper element counts as one slot: pass the buttons directly (inside a
 * fragment if needed) for an exact reservation. Even when a wrapper
 * undercounts, the title stays screen-centered because both sides share the
 * same `sideInset` — only the truncation room changes.
 */
export function countFloatingHeaderActions(node: ReactNode): number {
  let count = 0
  const visit = (child: ReactNode): void => {
    if (child === null || child === undefined || typeof child === 'boolean') return
    if (Array.isArray(child)) {
      for (const entry of child) visit(entry)
      return
    }
    if (isValidElement(child)) {
      if (child.type === Fragment) {
        visit((child.props as { children?: ReactNode }).children)
        return
      }
      count += 1
    }
  }
  visit(node)
  return count
}
