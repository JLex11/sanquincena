import { buildCommitments, type Commitment } from './commitments'
import { expenseCategory } from './expenseCategory'
import { addDaysISO, formatCOP } from './format'
import { ledgerEntriesOverlappingRange, reversedLedgerIds } from './ledger'
import { payCycleCopy, type ResolvedPayCycle } from './payCycle'
import type { FinancialState, LedgerEntryKind, TimelineEvent } from './types'

export interface ClosingCategory {
  category: string
  amount: number
}

export interface ClosingSummary {
  /** Stable key for "this closing was already seen", e.g. 2026-11-30:2026-12-15. */
  periodKey: string
  startISO: string
  /** Last day of the closed period (inclusive). */
  endISO: string
  income: number
  expenses: number
  /** income - expenses. Negative means the period spent more than it received. */
  net: number
  movementCount: number
  topCategories: ClosingCategory[]
  pendingCount: number
  pendingAmount: number
  hasActivity: boolean
  notes: string[]
}

const IGNORED_KINDS: ReadonlySet<LedgerEntryKind> = new Set([
  'opening_balance',
  'balance_adjustment',
  'pocket_transfer',
])

/**
 * Summarizes the period that ended at the most recent payday. On payday, that
 * is the period that just closed; any other day, it is the previous one.
 * Returns null until the user has two paydays of history.
 */
export function buildClosingSummary(
  state: FinancialState,
  cycle: ResolvedPayCycle,
  events: readonly TimelineEvent[],
  todayISO: string,
  /**
   * Commitments already built from `events`. When provided, the pending
   * scan reuses them instead of rebuilding from `events`.
   */
  prebuiltCommitments?: readonly Commitment[],
): ClosingSummary | null {
  const paydayToday = cycle.nextPaydayISO === todayISO
  const endBoundaryISO = paydayToday ? todayISO : cycle.previousPaydaysISO[0]
  if (endBoundaryISO === undefined) return null
  const startISO = paydayToday ? cycle.previousPaydaysISO[0] : cycle.previousPaydaysISO[1]
  if (startISO === undefined) return null
  const endISO = addDaysISO(endBoundaryISO, -1)
  if (startISO > endISO) return null

  let income = 0
  let expenses = 0
  let movementCount = 0
  const byCategory = new Map<string, number>()
  const reversed = reversedLedgerIds(state)

  for (const entry of ledgerEntriesOverlappingRange(state, startISO, endISO)) {
    if (reversed.has(entry.id) || entry.reversesId) continue
    if (!entry.cashAffected) continue
    if (entry.effectiveDateISO < startISO || entry.effectiveDateISO > endISO) continue
    if (IGNORED_KINDS.has(entry.kind)) continue
    if (entry.amount === 0) continue
    movementCount += 1
    if (entry.amount > 0) {
      income += entry.amount
    } else {
      const amount = -entry.amount
      expenses += amount
      const category = expenseCategory(entry.category)
      byCategory.set(category, (byCategory.get(category) ?? 0) + amount)
    }
  }

  let pendingCount = 0
  let pendingAmount = 0
  for (const commitment of prebuiltCommitments ?? buildCommitments(events, todayISO)) {
    if (commitment.direction !== 'out') continue
    if (commitment.source === 'card_purchase') continue
    if (commitment.status !== 'pending' && commitment.status !== 'overdue') continue
    if (commitment.scheduledDateISO < startISO || commitment.scheduledDateISO > endISO) continue
    pendingCount += 1
    pendingAmount += commitment.amount
  }

  const topCategories: ClosingCategory[] = []
  for (const [category, amount] of byCategory) {
    if (amount > 0) topCategories.push({ category, amount })
  }
  topCategories.sort((a, b) => b.amount - a.amount)
  topCategories.length = Math.min(topCategories.length, 3)

  const notes: string[] = []
  const net = income - expenses
  const cycleCopy = payCycleCopy(cycle)
  if (expenses > income && expenses > 0) {
    notes.push(`Gastaste ${formatCOP(expenses - income)} más de lo que te entró.`)
  } else if (net > 0) {
    notes.push(`Te quedaron ${formatCOP(net)} de ${cycleCopy.demonstrative}.`)
  }
  const biggest = topCategories[0]
  if (biggest !== undefined && expenses > 0 && biggest.amount / expenses >= 0.35) {
    notes.push(`La mayor parte se fue en ${biggest.category}: ${formatCOP(biggest.amount)}.`)
  }
  if (pendingCount > 0) {
    notes.push(
      `Quedaron ${pendingCount} pago${pendingCount === 1 ? '' : 's'} pendiente${pendingCount === 1 ? '' : 's'} por ${formatCOP(pendingAmount)}.`,
    )
  }

  return {
    periodKey: `${startISO}:${endBoundaryISO}`,
    startISO,
    endISO,
    income,
    expenses,
    net,
    movementCount,
    topCategories,
    pendingCount,
    pendingAmount,
    hasActivity: movementCount > 0 || pendingCount > 0,
    notes: notes.slice(0, 3),
  }
}
