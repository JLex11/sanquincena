import { daysInMonth } from './format'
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
  const byCategory = new Map<string, Budget>()
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue
    const candidate = item as Record<string, unknown>
    const category = typeof candidate.category === 'string' ? candidate.category.trim() : ''
    const limit = candidate.monthlyLimit
    if (category === '' || typeof limit !== 'number' || !Number.isFinite(limit) || limit < 0) {
      continue
    }
    byCategory.set(category, { category, monthlyLimit: Math.round(limit) })
  }
  return [...byCategory.values()].slice(0, 20)
}

export const DEFAULT_BUDGET_CATEGORIES = [
  'Alimentación',
  'Transporte',
  'Ocio',
  'Servicios',
  'Otros',
] as const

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

/** Actual expenses by category for the calendar month of `todayISO`. */
export function monthlyExpensesByCategory(
  state: FinancialState,
  todayISO: string,
): Record<string, number> {
  const startISO = monthStartISO(todayISO)
  const endISO = monthEndISO(todayISO)
  const byCategory: Record<string, number> = {}

  for (const entry of state.ledger ?? []) {
    if (!entry.cashAffected) continue
    if (IGNORED_KINDS.has(entry.kind)) continue
    if (entry.effectiveDateISO < startISO || entry.effectiveDateISO > endISO) continue
    if (entry.amount >= 0) continue
    const amount = -entry.amount
    byCategory[entry.category] = (byCategory[entry.category] ?? 0) + amount
  }
  return byCategory
}

/** Compares each envelope limit against this month's actual spending. */
export function buildBudgetOverview(
  state: FinancialState,
  budgets: readonly Budget[],
  todayISO: string,
): BudgetOverview {
  const spent = monthlyExpensesByCategory(state, todayISO)
  const budgeted = new Set(budgets.map((budget) => budget.category))
  const items: BudgetProgress[] = budgets.map((budget) => {
    const limit = Math.max(0, budget.monthlyLimit)
    const categorySpent = spent[budget.category] ?? 0
    const remaining = limit - categorySpent
    return {
      category: budget.category,
      limit,
      spent: categorySpent,
      remaining,
      progress: limit > 0 ? Math.min(1, categorySpent / limit) : categorySpent > 0 ? 1 : 0,
      over: limit > 0 && categorySpent > limit,
    }
  })
  const unbudgeted = Object.entries(spent)
    .filter(([category]) => !budgeted.has(category))
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 3)

  return {
    items,
    totalLimit: items.reduce((sum, item) => sum + item.limit, 0),
    totalSpent: items.reduce((sum, item) => sum + item.spent, 0),
    totalRemaining: items.reduce((sum, item) => sum + item.remaining, 0),
    overCount: items.filter((item) => item.over).length,
    unbudgeted,
  }
}

/**
 * Suggests envelopes from the average of the last three full months. The
 * current month is excluded because it is still in progress.
 */
export function suggestBudgets(state: FinancialState, todayISO: string): Budget[] {
  const startISO = monthStartISO(todayISO, -3)
  const endISO = monthStartISO(todayISO, 0)
  const totals = new Map<string, number>()

  for (const entry of state.ledger ?? []) {
    if (!entry.cashAffected) continue
    if (IGNORED_KINDS.has(entry.kind)) continue
    if (entry.effectiveDateISO < startISO || entry.effectiveDateISO >= endISO) continue
    if (entry.amount >= 0) continue
    totals.set(entry.category, (totals.get(entry.category) ?? 0) + -entry.amount)
  }

  const suggestions = [...totals.entries()]
    .map(([category, total]) => ({
      category,
      monthlyLimit: Math.max(0, Math.round(total / 3 / 10_000) * 10_000),
    }))
    .filter((budget) => budget.monthlyLimit > 0)
    .sort((a, b) => b.monthlyLimit - a.monthlyLimit)
    .slice(0, 5)

  if (suggestions.length > 0) return suggestions
  return DEFAULT_BUDGET_CATEGORIES.map((category) => ({ category, monthlyLimit: 0 }))
}
