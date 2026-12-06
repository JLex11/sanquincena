import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import type { MovementDraft } from '../domain/chat/types'
import { addDaysISO } from '../domain/format'
import { detectRecurrencePatterns } from '../domain/recurrence/detect'
import { draftFromPattern, matchRecurrencePatterns } from '../domain/recurrence/suggest'
import {
  type DraftQuery,
  RECURRENCE_SCHEMA_VERSION,
  type RecurrenceDecision,
  type RecurrenceMatch,
  type RecurrencePattern,
} from '../domain/recurrence/types'
import type { FinancialState } from '../domain/types'
import { createMMKVStore, type SyncKeyValueStore } from '../storage/kv'
import { loadRecurrenceDocument, saveRecurrenceDocument } from '../storage/recurrenceRepository'
import { useFinancialState, useStateRevision, useTodayISO } from './financialSelectors'

export interface RecurrenceContextValue {
  patterns: RecurrencePattern[]
  suggestions: RecurrencePattern[]
  matchDraft: (query: DraftQuery) => RecurrenceMatch[]
  draftFor: (pattern: RecurrencePattern) => MovementDraft
  snooze: (patternKey: string) => void
  dismiss: (patternKey: string) => void
  accept: (patternKey: string, ruleId: string) => void
}

export interface RecurrenceView {
  patterns: RecurrencePattern[]
  suggestions: RecurrencePattern[]
}

export interface RecurrenceCacheInputs {
  state: FinancialState
  stateRevision: number
  todayISO: string
  decisions: Record<string, RecurrenceDecision>
}

export interface RecurrenceCache {
  setInputs: (inputs: RecurrenceCacheInputs) => void
  /** The only entry point that runs detection, and only on a cache miss. */
  getSnapshot: () => RecurrenceView
  subscribe: (listener: () => void) => () => void
  notify: () => void
}

/**
 * Lazily detects patterns on the first read and reuses the result until the
 * revision, the day, the ledger length or the decisions change. The provider
 * can therefore mount without paying detectRecurrencePatterns on every commit.
 */
export function createRecurrenceCache(
  detect: (state: FinancialState, todayISO: string) => RecurrencePattern[],
): RecurrenceCache {
  let inputs: RecurrenceCacheInputs | undefined
  let patternsKey = ''
  let patterns: RecurrencePattern[] = []
  let decisionsSeen: Record<string, RecurrenceDecision> | undefined
  let decisionsVersion = 0
  let suggestionsKey = ''
  let suggestions: RecurrencePattern[] = []
  let snapshotKey = ''
  let snapshot: RecurrenceView = { patterns, suggestions }
  const listeners = new Set<() => void>()

  const detectionKey = (value: RecurrenceCacheInputs): string =>
    `${value.stateRevision}|${value.todayISO}|${value.state.ledger?.length ?? 0}`

  return {
    setInputs(next: RecurrenceCacheInputs): void {
      inputs = next
      if (next.decisions !== decisionsSeen) {
        decisionsSeen = next.decisions
        decisionsVersion += 1
      }
    },
    getSnapshot(): RecurrenceView {
      if (inputs === undefined) {
        throw new Error('La caché de recurrencia todavía no tiene estado financiero.')
      }
      const key = detectionKey(inputs)
      if (key !== patternsKey) {
        patterns = detect(inputs.state, inputs.todayISO)
        patternsKey = key
        suggestionsKey = ''
      }
      const nextSuggestionsKey = `${key}|${inputs.todayISO}|${decisionsVersion}`
      if (nextSuggestionsKey !== suggestionsKey) {
        suggestions = patterns.filter(
          (pattern) =>
            pattern.coveredByRuleId === undefined &&
            !hidesSuggestion(inputs!.decisions[pattern.key], inputs!.todayISO),
        )
        suggestionsKey = nextSuggestionsKey
      }
      const nextSnapshotKey = `${key}|${nextSuggestionsKey}`
      if (nextSnapshotKey !== snapshotKey) {
        snapshot = { patterns, suggestions }
        snapshotKey = nextSnapshotKey
      }
      return snapshot
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    notify(): void {
      for (const listener of listeners) listener()
    },
  }
}

interface RecurrenceStoreContextValue {
  cache: RecurrenceCache
  snooze: (patternKey: string) => void
  dismiss: (patternKey: string) => void
  accept: (patternKey: string, ruleId: string) => void
}

const RecurrenceContext = createContext<RecurrenceStoreContextValue | null>(null)

export interface RecurrenceProviderProps {
  children: ReactNode
  store?: SyncKeyValueStore
}

const SNOOZE_DAYS = 7

/** A dismissal or acceptance hides the pattern forever; a snooze only until its date. */
function hidesSuggestion(decision: RecurrenceDecision | undefined, todayISO: string): boolean {
  if (decision === undefined) return false
  if (decision.kind === 'snooze') {
    return decision.untilISO !== undefined && decision.untilISO >= todayISO
  }
  return true
}

export function RecurrenceProvider({ children, store: propStore }: RecurrenceProviderProps) {
  const state = useFinancialState()
  const stateRevision = useStateRevision()
  const todayISO = useTodayISO()

  const storeRef = useRef<SyncKeyValueStore | null>(null)
  if (storeRef.current === null) {
    storeRef.current = propStore ?? createMMKVStore('sanquincena.recurrence')
  }

  // Decisions load synchronously so the first render already hides them.
  const [decisions, setDecisions] = useState<Record<string, RecurrenceDecision>>(
    () => loadRecurrenceDocument(storeRef.current!).decisions,
  )
  const decisionsRef = useRef<Record<string, RecurrenceDecision>>(decisions)
  decisionsRef.current = decisions

  const cacheRef = useRef<RecurrenceCache | null>(null)
  if (cacheRef.current === null) {
    cacheRef.current = createRecurrenceCache(detectRecurrencePatterns)
  }
  const cache = cacheRef.current
  const inputsRef = useRef<RecurrenceCacheInputs>({
    state,
    stateRevision,
    todayISO,
    decisions,
  })
  inputsRef.current = { state, stateRevision, todayISO, decisions }
  cache.setInputs(inputsRef.current)

  const recordDecision = useCallback(
    (patternKey: string, decision: RecurrenceDecision) => {
      const next = { ...decisionsRef.current, [patternKey]: decision }
      decisionsRef.current = next
      saveRecurrenceDocument(storeRef.current!, {
        schemaVersion: RECURRENCE_SCHEMA_VERSION,
        decisions: next,
      })
      inputsRef.current = { ...inputsRef.current, decisions: next }
      cache.setInputs(inputsRef.current)
      setDecisions(next)
      cache.notify()
    },
    [cache],
  )

  const snooze = useCallback(
    (patternKey: string) => {
      recordDecision(patternKey, {
        kind: 'snooze',
        atISO: todayISO,
        untilISO: addDaysISO(todayISO, SNOOZE_DAYS),
      })
    },
    [recordDecision, todayISO],
  )

  const dismiss = useCallback(
    (patternKey: string) => {
      recordDecision(patternKey, { kind: 'dismiss', atISO: todayISO })
    },
    [recordDecision, todayISO],
  )

  const accept = useCallback(
    (patternKey: string, ruleId: string) => {
      recordDecision(patternKey, { kind: 'accept', atISO: todayISO, ruleId })
    },
    [recordDecision, todayISO],
  )

  const value = useMemo<RecurrenceStoreContextValue>(
    () => ({ cache, snooze, dismiss, accept }),
    [cache, snooze, dismiss, accept],
  )

  return <RecurrenceContext.Provider value={value}>{children}</RecurrenceContext.Provider>
}

const EMPTY_RECURRENCE_VIEW: RecurrenceView = { patterns: [], suggestions: [] }

function emptyRecurrenceView(): RecurrenceView {
  return EMPTY_RECURRENCE_VIEW
}

export interface UseRecurrenceOptions {
  /**
   * False while the owner screen is hidden. Detection is skipped entirely
   * until the consumer becomes active again, which matters because NitroUI
   * tabs stay mounted after their first visit.
   */
  enabled?: boolean
}

export function useRecurrence(options: UseRecurrenceOptions = {}): RecurrenceContextValue {
  const { enabled = true } = options
  const context = useContext(RecurrenceContext)
  if (context === null) {
    throw new Error('useRecurrence debe utilizarse dentro de un RecurrenceProvider.')
  }
  // Subscribing to the revision re-renders recurrence consumers when the
  // committed state changes; getSnapshot then decides whether to re-detect.
  useStateRevision()
  const todayISO = useTodayISO()
  const getSnapshot = enabled ? context.cache.getSnapshot : emptyRecurrenceView
  const view = useSyncExternalStore(context.cache.subscribe, getSnapshot, getSnapshot)

  const matchDraft = useCallback(
    (query: DraftQuery) => matchRecurrencePatterns(query, view.suggestions),
    [view.suggestions],
  )
  const draftFor = useCallback(
    (pattern: RecurrencePattern) => draftFromPattern(pattern, todayISO),
    [todayISO],
  )

  return useMemo<RecurrenceContextValue>(
    () => ({
      patterns: view.patterns,
      suggestions: view.suggestions,
      matchDraft,
      draftFor,
      snooze: context.snooze,
      dismiss: context.dismiss,
      accept: context.accept,
    }),
    [
      view.patterns,
      view.suggestions,
      matchDraft,
      draftFor,
      context.snooze,
      context.dismiss,
      context.accept,
    ],
  )
}
