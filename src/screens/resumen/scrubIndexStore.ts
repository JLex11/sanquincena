export interface ScrubIndexStore {
  getSnapshot: () => number | null
  subscribe: (listener: () => void) => () => void
  set: (index: number | null) => void
}

/**
 * Tiny external store behind the chart scrub. The hero updates its labels
 * imperatively, so the selected day is published here instead of lifting state:
 * only the day panel re-renders while the finger moves across the curve.
 */
export function createScrubIndexStore(): ScrubIndexStore {
  let snapshot: number | null = null
  const listeners = new Set<() => void>()

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    set: (index) => {
      const next = index === null ? null : Math.trunc(index)
      if (Object.is(snapshot, next)) return
      snapshot = next
      for (const listener of listeners) listener()
    },
  }
}
