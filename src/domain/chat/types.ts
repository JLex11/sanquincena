import type { MovementFrequency, MovementKind, PocketId } from '../types'
import type { QuerySpec } from './query/types'

/** Slots a movement draft can fill. Used for provenance and missing-slot UI. */
export type ChatSlot =
  | 'kind'
  | 'title'
  | 'amount'
  | 'frequency'
  | 'startDate'
  | 'category'
  | 'pocket'

export type SlotSource = 'explicit' | 'matched_rule' | 'history' | 'default'

export interface TextSpan {
  /** Inclusive start index in normalized text. */
  start: number
  /** Exclusive end index in normalized text. */
  end: number
}

export interface AmountEntity extends TextSpan {
  value: number
  raw: string
  /**
   * True when the text does not disambiguate the scale, e.g. a bare "50"
   * could mean $50 or $50.000. Candidates should offer both scales.
   */
  ambiguous: boolean
}

export type DatePrecision = 'exact' | 'relative' | 'weekday' | 'day_of_month'

export interface DateEntity extends TextSpan {
  dateISO: string
  raw: string
  precision: DatePrecision
}

export interface FrequencyEntity extends TextSpan {
  frequency: MovementFrequency
  raw: string
}

export interface PocketEntity extends TextSpan {
  pocketId: PocketId
  raw: string
}

export interface CategoryEntity extends TextSpan {
  category: string
  alias: string
}

export interface KindEntity extends TextSpan {
  kind: MovementKind
}

export interface ParsedEntities {
  amounts: AmountEntity[]
  dates: DateEntity[]
  frequencies: FrequencyEntity[]
  pockets: PocketEntity[]
  categories: CategoryEntity[]
  kind?: KindEntity
  /** Leftover words after removing entities, markers and stopwords. */
  contentTokens: string[]
}

export interface MovementDraft {
  kind: MovementKind
  title?: string
  amount?: number
  frequency: MovementFrequency
  startDateISO?: string
  /** Optional end date for recurring rules. */
  endDateISO?: string
  /** Day of month for recurring rules; derived from startDateISO when omitted. */
  dayOfMonth?: number
  /**
   * Payment days for semimonthly rules (twice a month). Defaults to [15, 30]
   * when omitted; normalized and clamped by `toRuleInput`.
   */
  semimonthlyDays?: [number, number]
  category?: string
  pocketId: PocketId
  provenance: Partial<Record<ChatSlot, SlotSource>>
  /** The amount came from a bare number that could have another scale. */
  ambiguousAmount: boolean
}

export type ChatIntent =
  | 'create_movement'
  | 'create_debt'
  | 'create_receivable'
  | 'mark_paid'
  | 'query_compound'
  | 'query_movements'
  | 'query_balance'
  | 'query_projection'
  | 'query_upcoming'
  | 'query_debts'
  | 'query_receivables'
  | 'query_inbox'
  | 'query_receipts'
  | 'transfer_pockets'
  | 'collect_receivable'
  | 'pay_debt'
  | 'unknown'

/** Intents the v1 UI can execute. */
export const ENABLED_INTENTS: ReadonlySet<ChatIntent> = new Set<ChatIntent>([
  'create_movement',
  'mark_paid',
])

export interface DraftCandidate {
  id: string
  intent: 'create_movement'
  draft: MovementDraft
  /** Ready to render: "Gasto $45.000 · Comida · 04 Dic". */
  label: string
  /** 0..1; candidates below EXECUTION_SCORE_THRESHOLD must not execute. */
  score: number
  missing: ChatSlot[]
  /** Non-blocking advice, e.g. "Ya existe un movimiento igual". */
  warning?: string
  /** The payment the user was shown before confirming a repeat. */
  duplicateEntryId?: string
  /**
   * Past-tense drafts can register and pay in one atomic action. Future or
   * neutral drafts default to 'register'.
   */
  registrationMode?: 'register' | 'register_and_pay'
}

export interface MarkPaidCandidate {
  id: string
  intent: 'mark_paid'
  draft: MovementDraft
  label: string
  score: number
  missing: ChatSlot[]
  ruleId: string
  ruleTitle: string
  occurrenceKey: string
  occurrenceDateISO: string
}

export type ChatCandidate = DraftCandidate | MarkPaidCandidate

/** Minimum score for a candidate to expose its primary action. */
export const EXECUTION_SCORE_THRESHOLD = 0.55

export interface DebtHandoffPrefill {
  name?: string
  balance?: number
  monthlyPayment?: number
}

export interface ReceivableHandoffPrefill {
  debtor?: string
  title?: string
  amount?: number
  expectedDateISO?: string
}

export interface TransferHandoffPrefill {
  from?: PocketId
  to?: PocketId
  amount?: number
}

/**
 * A parsed intent that is not executed in the chat yet: the assistant opens
 * the existing form with whatever fields it could infer, and the user confirms.
 */
export type ChatHandoff =
  | { intent: 'create_debt'; label: string; prefill: DebtHandoffPrefill }
  | { intent: 'create_receivable'; label: string; prefill: ReceivableHandoffPrefill }
  | {
      intent: 'transfer_pockets'
      label: string
      prefill: TransferHandoffPrefill
      fromAssumed?: boolean
    }

export interface ParseResult {
  /** Normalized text used for spans; map them with normalize.ts helpers. */
  normalized: string
  entities: ParsedEntities
  intent: ChatIntent
  /** 0..1, how sure the parser is about the intent and required slots. */
  confidence: number
  candidates: DraftCandidate[]
  missing: ChatSlot[]
  /**
   * Query interpretation. Present only for query intents; the UI ignores it
   * for registration and mark-paid turns.
   */
  query?: QuerySpec
  /** Prefilled handoff for debts, receivables and pocket transfers. */
  handoff?: ChatHandoff
}
