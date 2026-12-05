import type { MovementKind, PocketId } from '../types'

export const RECURRENCE_SCHEMA_VERSION = 1 as const

/** Cadences the engine can infer. They map one-to-one to MovementFrequency. */
export type RecurrenceCadence = 'weekly' | 'biweekly' | 'monthly' | 'semiannual'

export interface RecurrenceOccurrence {
  dateISO: string
  amount: number
  title: string
  category: string
  pocketId?: PocketId
  ledgerEntryId?: string
  sourceId?: string
}

export interface RecurrenceEvidence {
  count: number
  firstDateISO: string
  lastDateISO: string
  medianGapDays: number
  /** 0..1, higher means amounts stay close to the median. */
  amountStability: number
  /** 0..1, higher means intervals match the inferred cadence. */
  regularity: number
  /** 0..1, share of expected slots that actually have an occurrence. */
  coverage: number
}

export interface RecurrencePattern {
  /** Stable key for dismissals and coverage checks. */
  key: string
  title: string
  kind: MovementKind
  category: string
  pocketId: PocketId
  cadence: RecurrenceCadence
  /** Median amount, rounded to COP. */
  amount: number
  amountMin: number
  amountMax: number
  occurrences: RecurrenceOccurrence[]
  confidence: number
  nextExpectedISO: string
  /** Present when an active rule already covers this series. */
  coveredByRuleId?: string
  evidence: RecurrenceEvidence
}

export interface RecurrenceMatch {
  pattern: RecurrencePattern
  score: number
  titleScore: number
  amountScore: number
}

/** Minimal shape the form and assistant can query while the user types. */
export interface DraftQuery {
  title?: string
  kind: MovementKind
  amount?: number
  category?: string
  pocketId?: PocketId
}

export type RecurrenceDecisionKind = 'snooze' | 'dismiss' | 'accept'

export interface RecurrenceDecision {
  kind: RecurrenceDecisionKind
  atISO: string
  /** Only for snooze decisions. */
  untilISO?: string
  /** Only for accept decisions. */
  ruleId?: string
}

/** Persisted separately from the financial document. */
export interface RecurrenceDocument {
  schemaVersion: typeof RECURRENCE_SCHEMA_VERSION
  decisions: Record<string, RecurrenceDecision>
}
