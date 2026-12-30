import type { Currency } from '../../inbox/types'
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
  | 'this_semimonth'
  | 'last_semimonth'
  | 'weekend'
  | 'last_weekend'
  | 'month_before_last'
  | 'next_month'
  | 'next_week'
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

/** How a hypothetical ('what-if') amount would move the available money. */
export type WhatIfMode = 'expense' | 'income' | 'debt_payment'

export type QueryKind =
  | 'compound'
  | 'tool'
  | 'movements'
  | 'breakdown'
  | 'trend'
  | 'events'
  | 'yields'
  | 'balance'
  | 'safe_to_spend'
  | 'projection'
  | 'upcoming'
  | 'debts'
  | 'receivables'
  | 'briefing'
  | 'what_if'
  | 'goals'
  | 'vehicle'
  | 'payroll'
  | 'budgets'
  | 'inbox'
  | 'receipts'
  | 'affordability'
  | 'net_worth'
  | 'rate_comparison'
  | 'income_split'

export const toolTopics = [
  'overtime',
  'severance',
  'severance_interest',
  'vacation',
  'settlement',
  'net_salary',
  'card',
  'debt_plan',
  'prepayment',
  'credit',
  'scenario',
  'closing',
  'floor',
  'subscriptions',
  'recurring',
  'allocation',
  'goal_create',
  'goal_edit',
  'business_summary',
  'business_payroll',
] as const
export type ToolTopic = (typeof toolTopics)[number]

export const MAX_COMPOUND_QUERIES = 4

export function isCompoundSize(count: number): boolean {
  return count >= 2 && count <= MAX_COMPOUND_QUERIES
}

export interface QuerySpec {
  kind: QueryKind
  /** Ordered, independent read queries. Compound queries cannot nest. */
  queries?: readonly QuerySpec[]
  /** Rebuild the limit clarification without saving a truncated set of queries. */
  overflow?: true
  dailySpending?: boolean
  topic?: ToolTopic
  toolText?: string
  selectionId?: string
  vehicleView?:
    | 'contribution'
    | 'dues'
    | 'saved'
    | 'remaining'
    | 'budget'
    | 'average'
    | 'spent_month'
    | 'spent_year'
    | 'spent_period'
  vehicleExpense?: string
  goalView?: 'overview' | 'contribution' | 'saved' | 'remaining' | 'pace'
  period?: QueryPeriod
  movementKind?: 'income' | 'expense'
  category?: string
  /** Free-text merchant/title filter, e.g. "Rappi", "D1", "Uber". */
  search?: string
  pocketId?: PocketId
  horizonDays?: number
  grouping?: 'none' | 'category' | 'month' | 'merchant'
  /** Inclusive lower/upper magnitude bounds for movements/events/breakdown. */
  minAmount?: number
  maxAmount?: number
  /** Maximum rows returned by events queries (e.g. top 5 expenses). */
  limit?: number
  /** Ordering for events queries. Defaults to chronological date order. */
  sortBy?: 'date' | 'amount'
  /** Filter movements by recurrence/debt source. */
  sourceFilter?: 'recurring' | 'once' | 'debt'
  /** Exclude movements belonging to this category. */
  excludeCategory?: string
  /**
   * 'paid' reads the ledger; 'registered' reads pending plans from the
   * projection; 'all' returns both separated. The verb decides the default.
   */
  scope?: QueryScope
  compare?: 'previous_period' | 'same_period_last_year'
  /** Explicit comparison target parsed from "X vs Y" or a named-month follow-up. */
  comparePeriod?: QueryPeriod
  /** The user explicitly asked for a net figure ("neto", "diferencia", "flujo"). */
  explicitNet?: boolean
  /** Derived measures that reuse the movements pipeline. Savings sums transfers to goal/savings pockets. */
  measure?: 'average_daily' | 'largest_expense' | 'savings'
  /** Hypothetical amount for 'what_if' queries (never registered as a movement). */
  whatIfAmount?: number
  /** Alias of whatIfAmount, accepted for callers that build specs by hand. */
  hypotheticalAmount?: number
  /** How the hypothetical amount moves the money. */
  whatIfMode?: WhatIfMode
  /** Alias of whatIfMode, accepted for callers that build specs by hand. */
  hypotheticalMode?: WhatIfMode
  /** Debt the hypothetical payment targets, e.g. 'tarjeta' (matched loosely against debt names). */
  debtName?: string
}

export interface AnswerFilter {
  kind?: 'income' | 'expense'
  period?: { startISO: string; endISO: string }
  category?: string
  /** Free-text merchant/title filter propagated from QuerySpec. */
  search?: string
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

export interface MetricRow {
  id?: string
  caption?: string
  label: string
  amount: number
  filter?: AnswerFilter
  count?: number
}

export interface MovementActivityBucket {
  key: string
  label: string
  fullLabel: string
  amount: number
  count: number
  topTitle?: string
  startISO: string
  endISO: string
}

export interface MovementActivity {
  granularity: 'day' | 'week' | 'month'
  buckets: MovementActivityBucket[]
}

export interface MovementShareContext {
  percent: number
  totalAmount: number
  label: string
}

export interface MovementDeltaContext {
  amount: number
  percent: number | null
  previousLabel: string
  direction: 'up' | 'down' | 'equal'
}

export interface MovementBudgetContext {
  limit: number
  spent: number
  remaining: number
  ratio: number
  status: 'ok' | 'warning' | 'exceeded'
}

export interface SimulationParams {
  mode: WhatIfMode
  initialAmount: number
  availableBefore: number
  /** Cycle days until next payday, used to recompute daily allowance in memory. */
  daysUntilNextPayday?: number
  /** True when safe-to-spend was estimated without a known pay cycle. */
  estimatedCycle?: boolean
  /** Human label for the availability period, e.g. «Hasta el 30 dic». */
  periodLabel?: string
  /** Optional category label for expense wording. */
  category?: string
  /** Target debt when mode === 'debt_payment'. */
  debtId?: string
  debtName?: string
  /** True when the simulation targets a single named debt instead of the global plan. */
  scopedToDebt?: boolean
}

export type MetricDetail =
  | { kind: 'tool'; rows: MetricRow[] }
  | { kind: 'vehicle' | 'goals'; rows: MetricRow[] }
  | { kind: 'balance'; rows: MetricRow[] }
  | {
      kind: 'movements'
      periodLabel: string
      rows: MetricRow[]
      rowsHeading?: string
      rowsShowShares?: boolean
      filterChips?: string[]
      shareOfTotal?: MovementShareContext
      previousDelta?: MovementDeltaContext
      averagePerMovement?: number
      budget?: MovementBudgetContext
      activity?: MovementActivity
    }
  | { kind: 'available'; untilISO?: string; rows: MetricRow[] }
  | {
      kind: 'briefing'
      spent: number
      expected: number
      pendingCount: number
      pendingTotal: number
      status: string
      closingNote?: string
    }
  | { kind: 'simulation'; scenario: string; explanation: string; params?: SimulationParams }
  | {
      kind: 'affordability'
      targetAmount: number
      baseFloor: number
      itemLabel?: string
      months: Array<{ monthISO: string; label: string; closingBalance: number }>
    }
  | {
      kind: 'net_worth'
      availableTotal: number
      debtsTotal: number
      receivablesTotal: number
      monthlyIncome: number
    }
  | {
      kind: 'rate_comparison'
      rows: Array<{ id: string; label: string; rateEA: number; tone: 'debt' | 'pocket' }>
    }
  | {
      kind: 'income_split'
      monthlyIncome: number
      recurringExpenses: number
      debtPayments: number
      surplus: number
      surplusWithoutDebts: number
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

/** One pending-triage row (inbox message or receipt scan) shown by a triage answer. */
export interface AnswerTriageRow {
  currency?: Currency
  possibleDuplicate?: boolean
  thumbnailFileName?: string
  confidence?: number
  id: string
  title: string
  amount?: number
  dateISO: string
  status: string
}

/**
 * Pending message-inbox and receipt-scan items fed into the query engine.
 * The pure engine never reads the inbox/receipt stores; the screen adapter
 * maps their open items into this snapshot.
 */
export interface TriageSnapshot {
  inboxLoaded: boolean
  receiptsLoaded: boolean
  inbox: readonly AnswerTriageRow[]
  receipts: readonly AnswerTriageRow[]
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
  count?: number
  average?: number
  previousDeltaPercent?: number | null
}

export interface AnswerBreakdownSet {
  scope: 'paid' | 'registered'
  total: number
  rows: AnswerBreakdownRow[]
  caption: string
  footnote?: string
}

export interface AnswerBreakdownAlternate {
  grouping: 'category' | 'merchant'
  rows: AnswerBreakdownRow[]
  caption: string
  secondary?: AnswerBreakdownSet
}

export interface AnswerComparisonDriver {
  label: string
  currentAmount: number
  previousAmount: number
  delta: number
  filter?: AnswerFilter
}

export type ToolReview =
  | {
      kind: 'goal'
      goalId?: string
      prefill: { title?: string; targetAmount?: number; targetDateISO?: string }
    }
  | {
      kind: 'allocation'
      amount?: number
      debtId?: string
      debtAmount?: number
      goalId?: string
      goalAmount?: number
    }

export type ChatAnswer =
  | SingleChatAnswer
  | {
      kind: 'compound'
      title: string
      answers: readonly SingleChatAnswer[]
      queries?: readonly QuerySpec[]
    }

export type SingleChatAnswer =
  | {
      kind: 'metric'
      review?: ToolReview
      detail?: MetricDetail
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
      grouping?: 'category' | 'merchant'
      alternate?: AnswerBreakdownAlternate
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
      drivers?: AnswerComparisonDriver[]
    }
  | {
      kind: 'events'
      title: string
      periodLabel?: string
      events: AnswerEvent[]
      total?: number
      hasMore: boolean
      footnote?: string
      filter: AnswerFilter
      scope?: QueryScope
      filterChips?: string[]
      sortedByAmount?: boolean
    }
  | {
      kind: 'projection'
      title: string
      endBalance: number
      endDateISO: string
      lowest: { dateISO: string; total: number }
      points: Array<{ dateISO: string; total: number }>
      breaches: number
      /** Liquidity floor active when this projection snapshot was built. */
      floor?: number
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
      kind: 'inbox'
      title: string
      total: number
      items: AnswerTriageRow[]
      hasMore: boolean
      caption: string
    }
  | {
      kind: 'receipts'
      title: string
      total: number
      items: AnswerTriageRow[]
      hasMore: boolean
      caption: string
    }
  | {
      kind: 'clarify'
      review?: ToolReview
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
  /** True when backed by a recurring rule (`frequency !== 'once'`). */
  recurring?: boolean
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
