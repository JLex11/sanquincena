import { type BudgetOverview, buildBudgetOverview } from '../domain/budgets'
import { buildClosingSummary, type ClosingSummary } from '../domain/closing'
import { buildCommitments, type Commitment, committedOutflows } from '../domain/commitments'
import { formatCOP, formatSpanishDate } from '../domain/format'
import type { ResolvedPayCycle } from '../domain/payCycle'
import { computeSafeToSpend, type SafeToSpendResult } from '../domain/safeToSpend'
import type { Budget, FinancialState, TimelineEvent } from '../domain/types'
import type { SidebarDestinationTarget } from '../navigation/sidebarDestinations'

/**
 * Inputs the sidebar summary derives from. Every field is compared by
 * identity for the cache key, so callers must pass stable references
 * (context values already are) and a stable empty array when a list is
 * absent, never a fresh literal per render.
 */
export interface SidebarSummaryInputs {
  state: FinancialState
  events: readonly TimelineEvent[]
  cycle: ResolvedPayCycle
  todayISO: string
  budgets: readonly Budget[]
  /** Period keys already reviewed; drives the closing-pending flag. */
  closingsSeen: readonly string[] | undefined
  /** Open inbox items awaiting review; cheap provider counts, no scan here. */
  inboxPendingCount: number
  /** Open receipts awaiting review. */
  receiptsOpenCount: number
}

export type SidebarPendingKind =
  | 'overdue'
  | 'inbox'
  | 'receipts'
  | 'due_today'
  | 'closing'
  | 'budgets'

/** One actionable pending row at the foot of the sidebar. */
export interface SidebarPendingItem {
  id: string
  kind: SidebarPendingKind
  title: string
  subtitle: string
  /** Absolute COP amount behind the row, when the row is about money. */
  amount?: number
  target: SidebarDestinationTarget
}

export interface SidebarSummary {
  commitments: Commitment[]
  /**
   * Next upcoming outflow safe-to-spend counts, on or before the next
   * payday, excluding goal-reserved pockets — same rule as
   * `committedOutflows`, except overdue items are skipped: they already
   * appear as the leading Pendientes row, so the Resumen line must not
   * repeat them.
   */
  nextCommitment: Commitment | null
  safe: SafeToSpendResult
  closing: ClosingSummary | null
  /** True when the last closed period has activity and was not reviewed. */
  closingPending: boolean
  budgetOverview: BudgetOverview
  /** Next payday income still to arrive (same rule as the payday reminder). */
  payday: { dateISO: string; daysUntil: number; amount: number }
  /** Actionable pending rows, priority-ordered and capped at five. */
  pendingItems: readonly SidebarPendingItem[]
}

/** Sidebar-only empty overview: with no envelopes there is nothing to sweep. */
const EMPTY_BUDGET_OVERVIEW: BudgetOverview = {
  items: [],
  totalLimit: 0,
  totalSpent: 0,
  totalRemaining: 0,
  overCount: 0,
  unbudgeted: [],
}

export const SIDEBAR_PENDING_LIMIT = 5

export interface SidebarSummaryCacheEntry {
  inputs: SidebarSummaryInputs
  value: SidebarSummary
}

/**
 * Builds every sidebar derivation from a single `buildCommitments` pass:
 * safe-to-spend and the closing pending scan reuse that list instead of
 * rebuilding it, and the budget overview is swept once. Equivalent to
 * calling `useCommitments` + `useSafeToSpend` + `useClosingSummary` +
 * `buildBudgetOverview` separately, minus the repeated work.
 */
export function buildSidebarSummary(inputs: SidebarSummaryInputs): SidebarSummary {
  const { state, events, cycle, todayISO, budgets, closingsSeen } = inputs
  const commitments = buildCommitments(events, todayISO)
  const safe = computeSafeToSpend({
    state,
    events,
    goals: state.goals ?? [],
    cycle,
    todayISO,
    commitments,
  })
  // The closing ledger sweep is skipped once its period was reviewed: the
  // period key derives from cycle dates alone, and the panel only reads the
  // closing while it is pending.
  const paydayToday = cycle.nextPaydayISO === todayISO
  const closingPeriodKey = (() => {
    const endBoundary = paydayToday ? todayISO : cycle.previousPaydaysISO[0]
    const start = paydayToday ? cycle.previousPaydaysISO[0] : cycle.previousPaydaysISO[1]
    return start !== undefined && endBoundary !== undefined ? `${start}:${endBoundary}` : null
  })()
  const closingAlreadySeen =
    closingPeriodKey !== null && (closingsSeen ?? []).includes(closingPeriodKey)
  const closing =
    cycle.source === 'estimated' || closingAlreadySeen || closingPeriodKey === null
      ? null
      : buildClosingSummary(state, cycle, events, todayISO, commitments)
  const closingPending = closing?.hasActivity === true && !closingAlreadySeen
  const budgetOverview =
    budgets.length > 0 ? buildBudgetOverview(state, budgets, todayISO) : EMPTY_BUDGET_OVERVIEW
  const goalPocketIds = new Set(
    (state.goals ?? []).filter((goal) => goal.status === 'active').map((goal) => goal.pocketId),
  )
  const nextCommitment =
    committedOutflows(commitments, {
      todayISO,
      untilISO: cycle.nextPaydayISO,
      excludedPocketIds: goalPocketIds,
    }).find((commitment) => commitment.status !== 'overdue') ?? null
  const paydayAmount = commitments
    .filter(
      (commitment) =>
        commitment.direction === 'in' &&
        commitment.source === 'rule' &&
        commitment.status !== 'paid' &&
        commitment.dateISO === cycle.nextPaydayISO,
    )
    .reduce((sum, commitment) => sum + commitment.amount, 0)
  const payday = {
    dateISO: cycle.nextPaydayISO,
    daysUntil: cycle.daysUntilNextPayday,
    amount: paydayAmount,
  }
  const pendingItems = buildPendingItems({
    commitments,
    todayISO,
    inboxPendingCount: inputs.inboxPendingCount,
    receiptsOpenCount: inputs.receiptsOpenCount,
    closing,
    closingPending,
    budgetOverCount: budgetOverview.overCount,
  })
  return {
    commitments,
    nextCommitment,
    safe,
    closing,
    closingPending,
    budgetOverview,
    payday,
    pendingItems,
  }
}

function buildPendingItems(input: {
  commitments: readonly Commitment[]
  todayISO: string
  inboxPendingCount: number
  receiptsOpenCount: number
  closing: ClosingSummary | null
  closingPending: boolean
  budgetOverCount: number
}): SidebarPendingItem[] {
  const items: SidebarPendingItem[] = []
  const payable = (commitment: Commitment) =>
    commitment.direction === 'out' &&
    commitment.source !== 'card_purchase' &&
    commitment.source !== 'scenario'
  const overdue = input.commitments
    .filter((commitment) => payable(commitment) && commitment.status === 'overdue')
    .sort((a, b) =>
      a.scheduledDateISO === b.scheduledDateISO
        ? b.amount - a.amount
        : a.scheduledDateISO < b.scheduledDateISO
          ? -1
          : 1,
    )
  const firstOverdue = overdue[0]
  if (firstOverdue !== undefined) {
    items.push({
      id: 'overdue',
      kind: 'overdue',
      title:
        overdue.length === 1
          ? `Pago atrasado: ${firstOverdue.title}`
          : `${overdue.length} pagos atrasados`,
      subtitle: `${formatCOP(firstOverdue.amount)} · venció ${formatSpanishDate(firstOverdue.scheduledDateISO, 'short')}${overdue.length > 1 ? ` · y ${overdue.length - 1} más` : ''}`,
      amount: firstOverdue.amount,
      target:
        overdue.length === 1
          ? { kind: 'movement', key: firstOverdue.key }
          : {
              kind: 'nested',
              tab: 'PlanTab',
              screen: 'LineaTemporalHome',
              params: {
                initialFilter: 'expense',
                initialRecordStatus: 'pending',
                initialOverdueBeforeISO: input.todayISO,
              },
            },
    })
  }
  if (input.inboxPendingCount > 0) {
    items.push({
      id: 'inbox',
      kind: 'inbox',
      title:
        input.inboxPendingCount === 1
          ? '1 mensaje por revisar'
          : `${input.inboxPendingCount} mensajes por revisar`,
      subtitle: 'Bandeja de bancos',
      target: { kind: 'root', route: 'BandejaSheet' },
    })
  }
  if (input.receiptsOpenCount > 0) {
    items.push({
      id: 'receipts',
      kind: 'receipts',
      title:
        input.receiptsOpenCount === 1
          ? '1 comprobante por revisar'
          : `${input.receiptsOpenCount} comprobantes por revisar`,
      subtitle: 'Comprobantes pendientes',
      target: { kind: 'root', route: 'Comprobantes' },
    })
  }
  const dueToday = input.commitments.filter(
    (commitment) =>
      payable(commitment) &&
      commitment.status === 'pending' &&
      commitment.scheduledDateISO === input.todayISO,
  )
  const firstDueToday = dueToday[0]
  if (firstDueToday !== undefined) {
    const total = dueToday.reduce((sum, commitment) => sum + commitment.amount, 0)
    items.push({
      id: 'due_today',
      kind: 'due_today',
      title:
        dueToday.length === 1
          ? `Hoy pagas ${firstDueToday.title}`
          : `Hoy pagas ${firstDueToday.title} y ${dueToday.length - 1} más`,
      subtitle: `Total ${formatCOP(total)}`,
      amount: total,
      target:
        dueToday.length === 1
          ? { kind: 'movement', key: firstDueToday.key }
          : {
              kind: 'nested',
              tab: 'PlanTab',
              screen: 'LineaTemporalHome',
              params: {
                initialFilter: 'expense',
                initialRecordStatus: 'pending',
                initialRange: { startISO: input.todayISO, endISO: input.todayISO, scheduled: true },
              },
            },
    })
  }
  if (input.closingPending && input.closing !== null) {
    items.push({
      id: 'closing',
      kind: 'closing',
      title: 'Cierre por revisar',
      subtitle:
        input.closing.pendingAmount > 0
          ? `Quedan ${formatCOP(input.closing.pendingAmount)} por pagar`
          : 'Quincena anterior',
      target: { kind: 'closing', periodKey: input.closing.periodKey },
    })
  }
  if (input.budgetOverCount > 0) {
    items.push({
      id: 'budgets',
      kind: 'budgets',
      title: `${input.budgetOverCount} presupuesto${input.budgetOverCount === 1 ? '' : 's'} excedido${input.budgetOverCount === 1 ? '' : 's'}`,
      subtitle: 'Sobres de este mes',
      target: { kind: 'tab', tab: 'PlataTab' },
    })
  }
  return items.slice(0, SIDEBAR_PENDING_LIMIT)
}

function sameInputs(a: SidebarSummaryInputs, b: SidebarSummaryInputs): boolean {
  return (
    a.state === b.state &&
    a.events === b.events &&
    a.cycle === b.cycle &&
    a.todayISO === b.todayISO &&
    a.budgets === b.budgets &&
    a.closingsSeen === b.closingsSeen &&
    a.inboxPendingCount === b.inboxPendingCount &&
    a.receiptsOpenCount === b.receiptsOpenCount
  )
}

/**
 * Returns the cached summary when every input is identical to the cached
 * entry, otherwise rebuilds and replaces the cache. `cache` is a ref-shaped
 * holder owned by `AppSidebarProvider`, which outlives the panel content:
 * the content remounts on every open (see `contentEpoch` in `AppSidebar`),
 * so its local memos cannot hold this — the single-entry cache here can.
 * Computing lazily on first read keeps the ledger sweeps off the closed
 * provider entirely.
 */
export function resolveSidebarSummary(
  cache: { current: SidebarSummaryCacheEntry | null },
  inputs: SidebarSummaryInputs,
): SidebarSummary {
  const cached = cache.current
  if (cached !== null && sameInputs(cached.inputs, inputs)) return cached.value
  const value = buildSidebarSummary(inputs)
  cache.current = { inputs, value }
  return value
}
