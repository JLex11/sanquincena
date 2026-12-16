import { EXPENSE_CATEGORIES, expenseCategory } from './expenseCategory'
import { daysInMonth } from './format'
import { ledgerEntriesOverlappingRange, reversedLedgerIds } from './ledger'
import type { Budget, FinancialState, LedgerEntryKind } from './types'

export interface BudgetProgress {
  category: string
  limit: number
  spent: number
  remaining: number
  /** 0..1, clamped. */
  progress: number
  over: boolean
}

export interface BudgetOverview {
  items: BudgetProgress[]
  totalLimit: number
  totalSpent: number
  totalRemaining: number
  overCount: number
  /** Spent in categories without a budget, largest first. */
  unbudgeted: { category: string; amount: number }[]
}

const IGNORED_KINDS: ReadonlySet<LedgerEntryKind> = new Set([
  'opening_balance',
  'balance_adjustment',
  'pocket_transfer',
  'yield_accrual',
])

/** Drops invalid entries, dedupes by category and caps the list. */
export function sanitizeBudgets(raw: unknown): Budget[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const byLabel = new Map<string, number>()
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue
    const candidate = item as Record<string, unknown>
    const category = typeof candidate.category === 'string' ? candidate.category.trim() : ''
    const limit = candidate.monthlyLimit
    if (
      category === '' ||
      typeof limit !== 'number' ||
      !Number.isSafeInteger(Math.round(limit)) ||
      limit < 0
    ) {
      continue
    }
    byLabel.set(category, Math.round(limit))
  }
  // Legacy users could budget Comida and Alimentación separately. Retain both
  // allocations, but keep last-write-wins for repeated identical labels.
  const byCategory = new Map<string, Budget>()
  for (const [label, amount] of byLabel) {
    const category = expenseCategory(label)
    const monthlyLimit = (byCategory.get(category)?.monthlyLimit ?? 0) + amount
    if (Number.isSafeInteger(monthlyLimit)) byCategory.set(category, { category, monthlyLimit })
  }
  return [...byCategory.values()].slice(0, 20)
}

export const DEFAULT_BUDGET_CATEGORIES = EXPENSE_CATEGORIES

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function monthStartISO(dateISO: string, deltaMonths = 0): string {
  const [year, month] = dateISO.split('-').map(Number)
  const zeroBased = year! * 12 + (month! - 1) + deltaMonths
  const nextYear = Math.floor(zeroBased / 12)
  const nextMonth = (zeroBased % 12) + 1
  return `${nextYear}-${pad(nextMonth)}-01`
}

function monthEndISO(dateISO: string): string {
  const [year, month] = dateISO.split('-').map(Number)
  return `${year}-${pad(month!)}-${pad(daysInMonth(year!, month!))}`
}

function expenseTotals(state: FinancialState, startISO: string, endISO: string) {
  const totals = new Map<string, number>()
  const reversed = reversedLedgerIds(state)

  for (const entry of ledgerEntriesOverlappingRange(state, startISO, endISO)) {
    if (!entry.cashAffected) continue
    if (IGNORED_KINDS.has(entry.kind)) continue
    if (reversed.has(entry.id)) continue
    // Linked reversals already cancel the original, even across months.
    // Legacy unlinked expense refunds reduce the period in which they occurred.
    if (entry.kind.endsWith('_reversal')) {
      if (entry.reversesId || entry.amount <= 0) continue
    } else if (entry.amount >= 0) continue
    const category = expenseCategory(entry.category)
    totals.set(category, (totals.get(category) ?? 0) - entry.amount)
  }
  for (const [category, total] of totals) if (total <= 0) totals.delete(category)
  return totals
}

/** Actual expenses by category for the calendar month of `todayISO`. */
export function monthlyExpensesByCategory(
  state: FinancialState,
  todayISO: string,
): Record<string, number> {
  const totals = expenseTotals(state, monthStartISO(todayISO), monthEndISO(todayISO))
  const spent: Record<string, number> = Object.create(null)
  for (const [category, amount] of totals) spent[category] = amount
  return spent
}

/** Compares each envelope limit against this month's actual spending. */
export function buildBudgetOverview(
  state: FinancialState,
  budgets: readonly Budget[],
  todayISO: string,
): BudgetOverview {
  const spent = monthlyExpensesByCategory(state, todayISO)
  const budgeted = new Set<string>()
  const items: BudgetProgress[] = []
  let totalLimit = 0
  let totalSpent = 0
  let totalRemaining = 0
  let overCount = 0
  for (const budget of sanitizeBudgets(budgets) ?? []) {
    budgeted.add(budget.category)
    const limit = Math.max(0, budget.monthlyLimit)
    const categorySpent = spent[budget.category] ?? 0
    const remaining = limit - categorySpent
    const over = limit > 0 && categorySpent > limit
    items.push({
      category: budget.category,
      limit,
      spent: categorySpent,
      remaining,
      progress: limit > 0 ? Math.min(1, categorySpent / limit) : categorySpent > 0 ? 1 : 0,
      over,
    })
    totalLimit += limit
    totalSpent += categorySpent
    totalRemaining += remaining
    if (over) overCount += 1
  }
  const unbudgeted: { category: string; amount: number }[] = []
  for (const [category, amount] of Object.entries(spent)) {
    if (!budgeted.has(category)) unbudgeted.push({ category, amount })
  }
  unbudgeted.sort((a, b) => b.amount - a.amount)

  return {
    items,
    totalLimit,
    totalSpent,
    totalRemaining,
    overCount,
    unbudgeted: unbudgeted.slice(0, 3),
  }
}

/**
 * Suggests envelopes from the average of the last three full months. The
 * current month is excluded because it is still in progress.
 */
export function suggestBudgets(state: FinancialState, todayISO: string): Budget[] {
  const startISO = monthStartISO(todayISO, -3)
  const totals = expenseTotals(state, startISO, monthEndISO(monthStartISO(todayISO, -1)))

  const suggestions: Budget[] = []
  for (const [category, total] of totals) {
    const monthlyLimit = Math.max(0, Math.round(total / 3 / 10_000) * 10_000)
    if (monthlyLimit > 0) suggestions.push({ category, monthlyLimit })
  }
  suggestions.sort((a, b) => b.monthlyLimit - a.monthlyLimit)
  const topSuggestions = suggestions.slice(0, 5)

  if (topSuggestions.length > 0) return topSuggestions
  return DEFAULT_BUDGET_CATEGORIES.map((category) => ({ category, monthlyLimit: 0 }))
}
