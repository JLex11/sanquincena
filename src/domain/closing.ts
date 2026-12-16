import { buildCommitments, type Commitment } from './commitments'
import { expenseCategory } from './expenseCategory'
import { economicEntriesOverlappingRange, isEconomicMovement, reversedLedgerIds } from './ledger'
import { payPeriods, type ResolvedPayCycle } from './payCycle'
import type { FinancialState, TimelineEvent } from './types'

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
  const { previous, periodKey } = payPeriods(cycle, todayISO)
  if (!previous || !periodKey) return null
  const { startISO, endISO } = previous

  let income = 0
  let expenses = 0
  let movementCount = 0
  const byCategory = new Map<string, number>()
  const reversed = reversedLedgerIds(state)

  for (const entry of economicEntriesOverlappingRange(state, startISO, endISO)) {
    if (reversed.has(entry.id) || entry.reversesId) continue
    if (!isEconomicMovement(entry)) continue
    if (entry.effectiveDateISO < startISO || entry.effectiveDateISO > endISO) continue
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
  const biggest = topCategories[0]
  if (biggest !== undefined && expenses > 0 && biggest.amount / expenses >= 0.35) {
    notes.push(
      `${biggest.category} representó el ${Math.round((100 * biggest.amount) / expenses)} % de tus gastos.`,
    )
  }

  return {
    periodKey,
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
    notes,
  }
}
