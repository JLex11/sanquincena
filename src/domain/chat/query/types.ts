import type { PocketId } from '../../types'

export type QueryScope = 'paid' | 'registered' | 'all'

/** A short phrase that refers to an earlier query instead of a new one. */
export type QueryReferenceKind = 'recall' | 'events' | 'compare_previous'
export type QueryDirection = 'past' | 'current' | 'future'

export type QueryPeriodId =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'last_week'
  | 'this_month'
  | 'last_month'
  | 'this_year'
  | 'last_year'
  | 'next_7_days'
  | 'next_30_days'
  | 'all_time'
  | 'custom'

export interface QueryPeriod {
  id: QueryPeriodId
  startISO: string
  endISO: string
  /** Human label, e.g. «Diciembre», «1–15 dic», «Últimos 30 días». */
  label: string
  direction: QueryDirection
}

export type QueryKind =
  | 'movements'
  | 'breakdown'
  | 'trend'
  | 'events'
  | 'yields'
  | 'balance'
  | 'projection'
  | 'upcoming'
  | 'debts'
  | 'receivables'

export interface QuerySpec {
  kind: QueryKind
  period?: QueryPeriod
  movementKind?: 'income' | 'expense'
  category?: string
  pocketId?: PocketId
  horizonDays?: number
  grouping?: 'none' | 'category' | 'month'
  /**
   * 'paid' reads the ledger; 'registered' reads pending plans from the
   * projection; 'all' returns both separated. The verb decides the default.
   */
  scope?: QueryScope
  compare?: 'previous_period' | 'same_period_last_year'
}

export interface AnswerFilter {
  kind?: 'income' | 'expense'
  period?: { startISO: string; endISO: string }
  category?: string
  pocketId?: PocketId
  source?: 'ledger' | 'rule' | 'debt' | 'receivable' | 'yield'
  scope?: QueryScope
}

export interface AnswerEvent {
  key: string
  /** Effective date when paid; scheduled date when registered. */
  dateISO: string
  /**
   * Original scheduled or due date. Present on paid rows when it differs from
   * the effective date, so the UI can say the payment was early or late.
   */
  scheduledDateISO?: string
  title: string
  category: string
  amount: number
  kind: 'income' | 'expense'
  source: 'ledger' | 'rule' | 'debt' | 'receivable'
  recordStatus: 'paid' | 'pending'
  /** Pending occurrence whose scheduled date is before today. */
  overdue?: boolean
  /** Pocket the money moved from/to, when known. */
  pocketId?: PocketId
  estimatedDate?: boolean
  /** Historical amount is unknown; do not sum it. */
  unknownAmount: boolean
}

export interface AnswerMetricSecondary {
  label: string
  amount: number
  caption?: string
}

export interface AnswerDebtRow {
  debtId: string
  name: string
  balance: number
  monthlyPayment: number
}

export interface AnswerReceivableRow {
  receivableId: string
  debtor: string
  title: string
  amount: number
  expectedDateISO: string
}

export interface AnswerClarifySuggestion {
  label: string
  patch: Partial<QuerySpec>
}

export interface AnswerComparisonSide {
  period: { startISO: string; endISO: string }
  /** Human label, e.g. «Noviembre» or «1–4 nov». */
  label: string
  amount: number
  caption: string
}

export interface AnswerTrendMonth {
  /** YYYY-MM. */
  monthISO: string
  label: string
  income: number
  expense: number
}

export interface AnswerBreakdownRow {
  label: string
  amount: number
  share: number
  filter: AnswerFilter
}

export interface AnswerBreakdownSet {
  scope: 'paid' | 'registered'
  total: number
  rows: AnswerBreakdownRow[]
  caption: string
  footnote?: string
}

export type ChatAnswer =
  | {
      kind: 'metric'
      title: string
      overline: string
      amount: number
      caption: string
      secondary?: AnswerMetricSecondary
      footnote?: string
      filter: AnswerFilter
      scope?: QueryScope
    }
  | {
      kind: 'breakdown'
      title: string
      total: number
      scope: QueryScope
      rows: AnswerBreakdownRow[]
      caption: string
      footnote?: string
      /** Present when scope is 'all': paid and registered shown separately. */
      secondary?: AnswerBreakdownSet
    }
  | {
      kind: 'trend'
      title: string
      scope: 'paid' | 'registered'
      months: AnswerTrendMonth[]
      caption: string
      footnote?: string
      filter: AnswerFilter
    }
  | {
      kind: 'comparison'
      title: string
      overline: string
      current: AnswerComparisonSide
      previous: AnswerComparisonSide
      /** current.amount - previous.amount; positive means the current period is larger. */
      delta: number
      /** Signed percentage change; null when the previous amount is zero. */
      deltaPercent: number | null
      direction: 'up' | 'down' | 'equal'
      scope: QueryScope
      caption: string
      footnote?: string
      filter: AnswerFilter
    }
  | {
      kind: 'events'
      title: string
      events: AnswerEvent[]
      total?: number
      hasMore: boolean
      footnote?: string
      filter: AnswerFilter
      scope?: QueryScope
    }
  | {
      kind: 'projection'
      title: string
      endBalance: number
      endDateISO: string
      lowest: { dateISO: string; total: number }
      points: Array<{ dateISO: string; total: number }>
      breaches: number
      caption: string
    }
  | {
      kind: 'debts'
      title: string
      total: number
      rows: AnswerDebtRow[]
      nextPayment?: { debtId: string; dateISO: string; amount: number; debtName: string }
      caption: string
    }
  | {
      kind: 'receivables'
      title: string
      total: number
      rows: AnswerReceivableRow[]
      caption: string
    }
  | {
      kind: 'clarify'
      title: string
      body: string
      suggestions: AnswerClarifySuggestion[]
    }

export interface QueryLedgerEntry extends AnswerEvent {
  /** + income, - expense. Transfers and adjustments never appear here. */
  signedAmount: number
  /** True when this row reverses a previous event. */
  isReversal?: boolean
  /** Ledger row that produced this entry, when scope is paid. */
  ledgerEntryId?: string
  /** Ledger row this entry reverses, when known. */
  reversesId?: string
}

export interface QueryLedgerOmissions {
  transfers: number
  yields: number
  estimatedDates: number
  unknownAmounts: number
}

export interface QueryLedger {
  startISO: string
  endISO: string
  scope: QueryScope
  entries: QueryLedgerEntry[]
  omissions: QueryLedgerOmissions
}
