import { useCallback, useSyncExternalStore } from 'react'

export interface ClosingLiveSession {
  active: boolean
  periodKey: string
  totalAtMount: number
}

const INACTIVE: ClosingLiveSession = { active: false, periodKey: '', totalAtMount: 0 }

let snapshot: ClosingLiveSession = INACTIVE
const listeners = new Set<() => void>()

function notify() {
  for (const listener of listeners) listener()
}

export function setClosingLiveSession(next: ClosingLiveSession) {
  if (
    next.active === snapshot.active &&
    next.periodKey === snapshot.periodKey &&
    next.totalAtMount === snapshot.totalAtMount
  ) {
    return
  }
  snapshot = next.active ? next : INACTIVE
  notify()
}

export function clearClosingLiveSession(periodKey?: string) {
  if (!snapshot.active) return
  if (periodKey !== undefined && periodKey !== snapshot.periodKey) return
  snapshot = INACTIVE
  notify()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): ClosingLiveSession {
  return snapshot
}

export function useClosingLiveSession(): ClosingLiveSession {
  return useSyncExternalStore(useCallback(subscribe, []), getSnapshot, getSnapshot)
}
