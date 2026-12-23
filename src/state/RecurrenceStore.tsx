import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import type { MovementDraft } from '../domain/chat/types'
import { addDaysISO, todayISODate } from '../domain/format'
import { detectRecurrencePatterns } from '../domain/recurrence/detect'
import { draftFromPattern, matchRecurrencePatterns } from '../domain/recurrence/suggest'
import {
  type DraftQuery,
  RECURRENCE_SCHEMA_VERSION,
  type RecurrenceDecision,
  type RecurrenceDocument,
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
  /** Latest todayISO fed by the provider, without subscribing the caller. */
  getTodayISO: () => string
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
    getTodayISO(): string {
      return inputs?.todayISO ?? todayISODate()
    },
  }
}

interface RecurrenceStoreContextValue {
  reset: () => void
  replace: (document: RecurrenceDocument) => void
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

  // Consumers subscribe to the cache, not to the financial revision/day:
  // after each commit we publish the new inputs here and React re-reads the
  // snapshot, which re-detects only when its key actually changed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the listed inputs are the publication trigger; notify() reads them from the cache
  useEffect(() => {
    cache.notify()
  }, [cache, state, stateRevision, todayISO, decisions])

  const reset = useCallback(() => {
    storeRef.current!.clearAll()
    decisionsRef.current = {}
    setDecisions(decisionsRef.current)
  }, [])

  const replace = useCallback(
    (document: RecurrenceDocument) => {
      saveRecurrenceDocument(storeRef.current!, document)
      const loaded = loadRecurrenceDocument(storeRef.current!).decisions
      decisionsRef.current = loaded
      inputsRef.current = { ...inputsRef.current, decisions: loaded }
      cache.setInputs(inputsRef.current)
      setDecisions(loaded)
      cache.notify()
    },
    [cache],
  )

  const value = useMemo<RecurrenceStoreContextValue>(
    () => ({ cache, snooze, dismiss, accept, reset, replace }),
    [cache, snooze, dismiss, accept, reset, replace],
  )

  return <RecurrenceContext.Provider value={value}>{children}</RecurrenceContext.Provider>
}

export function useResetRecurrence() {
  return useContext(RecurrenceContext)?.reset
}

export function useReplaceRecurrence() {
  return useContext(RecurrenceContext)?.replace
}

const EMPTY_RECURRENCE_VIEW: RecurrenceView = { patterns: [], suggestions: [] }

function emptyRecurrenceView(): RecurrenceView {
  return EMPTY_RECURRENCE_VIEW
}

function emptySubscribe(): () => void {
  return () => {}
}

function noopAction(): void {}

export interface UseRecurrenceOptions {
  /**
   * False while the owner screen is hidden. Detection is skipped entirely
   * until the consumer becomes active again, which matters because NitroUI
   * tabs stay mounted after their first visit.
   */
  enabled?: boolean
}

export interface RecurrenceActions {
  matchDraft: (query: DraftQuery) => RecurrenceMatch[]
  draftFor: (pattern: RecurrencePattern) => MovementDraft
  snooze: (patternKey: string) => void
  dismiss: (patternKey: string) => void
  accept: (patternKey: string, ruleId: string) => void
}

function draftForPattern(
  context: RecurrenceStoreContextValue | null,
  pattern: RecurrencePattern,
): MovementDraft {
  return draftFromPattern(pattern, context?.cache.getTodayISO() ?? todayISODate())
}

/**
 * Actions-only access: never subscribes to the snapshot, the revision or the
 * day, so form sheets that only need draftFor/accept cost no detection and
 * no re-renders. Safe (no-op) outside a RecurrenceProvider, which is what
 * lets the :quickadd overlay omit the provider entirely.
 */
export function useRecurrenceActions(): RecurrenceActions {
  const context = useContext(RecurrenceContext)

  const matchDraft = useCallback(
    (query: DraftQuery) =>
      matchRecurrencePatterns(query, context?.cache.getSnapshot().suggestions ?? []),
    [context],
  )
  const draftFor = useCallback(
    (pattern: RecurrencePattern) => draftForPattern(context, pattern),
    [context],
  )

  return useMemo<RecurrenceActions>(
    () => ({
      matchDraft,
      draftFor,
      snooze: context?.snooze ?? noopAction,
      dismiss: context?.dismiss ?? noopAction,
      accept: context?.accept ?? noopAction,
    }),
    [matchDraft, draftFor, context],
  )
}

export function useRecurrence(options: UseRecurrenceOptions = {}): RecurrenceContextValue {
  const { enabled = true } = options
  const context = useContext(RecurrenceContext)
  // Disabled (or provider-less) consumers subscribe to nothing: the provider
  // publishes new inputs through cache.notify(), and enabled consumers then
  // re-read the snapshot. No revision/day subscription lives here, so a
  // hidden tab no longer re-renders on unrelated commits.
  const subscribed = enabled && context !== null
  const subscribe = subscribed ? context.cache.subscribe : emptySubscribe
  const getSnapshot = subscribed ? context.cache.getSnapshot : emptyRecurrenceView
  const view = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)

  const matchDraft = useCallback(
    (query: DraftQuery) => matchRecurrencePatterns(query, view.suggestions),
    [view.suggestions],
  )
  const draftFor = useCallback(
    (pattern: RecurrencePattern) => draftForPattern(context, pattern),
    [context],
  )

  return useMemo<RecurrenceContextValue>(
    () => ({
      patterns: view.patterns,
      suggestions: view.suggestions,
      matchDraft,
      draftFor,
      snooze: context?.snooze ?? noopAction,
      dismiss: context?.dismiss ?? noopAction,
      accept: context?.accept ?? noopAction,
    }),
    [view.patterns, view.suggestions, matchDraft, draftFor, context],
  )
}
