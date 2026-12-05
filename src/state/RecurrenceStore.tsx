import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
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
import { createMMKVStore, type SyncKeyValueStore } from '../storage/kv'
import { loadRecurrenceDocument, saveRecurrenceDocument } from '../storage/recurrenceRepository'
import { useFinancialStore } from './FinancialStore'

export interface RecurrenceContextValue {
  patterns: RecurrencePattern[]
  suggestions: RecurrencePattern[]
  matchDraft: (query: DraftQuery) => RecurrenceMatch[]
  draftFor: (pattern: RecurrencePattern) => MovementDraft
  snooze: (patternKey: string) => void
  dismiss: (patternKey: string) => void
  accept: (patternKey: string, ruleId: string) => void
}

const RecurrenceContext = createContext<RecurrenceContextValue | null>(null)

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
  const { state, stateRevision, todayISO } = useFinancialStore()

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

  // biome-ignore lint/correctness/useExhaustiveDependencies: detection reruns only when the committed state or the day changes.
  const patterns = useMemo(
    () => detectRecurrencePatterns(state, todayISO),
    [stateRevision, todayISO],
  )

  const suggestions = useMemo(
    () =>
      patterns.filter(
        (pattern) =>
          pattern.coveredByRuleId === undefined &&
          !hidesSuggestion(decisions[pattern.key], todayISO),
      ),
    [decisions, patterns, todayISO],
  )

  const recordDecision = useCallback((patternKey: string, decision: RecurrenceDecision) => {
    const next = { ...decisionsRef.current, [patternKey]: decision }
    decisionsRef.current = next
    saveRecurrenceDocument(storeRef.current!, {
      schemaVersion: RECURRENCE_SCHEMA_VERSION,
      decisions: next,
    })
    setDecisions(next)
  }, [])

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

  const matchDraft = useCallback(
    (query: DraftQuery) => matchRecurrencePatterns(query, suggestions),
    [suggestions],
  )

  const draftFor = useCallback(
    (pattern: RecurrencePattern) => draftFromPattern(pattern, todayISO),
    [todayISO],
  )

  const value = useMemo<RecurrenceContextValue>(
    () => ({
      patterns,
      suggestions,
      matchDraft,
      draftFor,
      snooze,
      dismiss,
      accept,
    }),
    [patterns, suggestions, matchDraft, draftFor, snooze, dismiss, accept],
  )

  return <RecurrenceContext.Provider value={value}>{children}</RecurrenceContext.Provider>
}

export function useRecurrence(): RecurrenceContextValue {
  const context = useContext(RecurrenceContext)
  if (context === null) {
    throw new Error('useRecurrence debe utilizarse dentro de un RecurrenceProvider.')
  }
  return context
}
