import { reversedLedgerIds } from './ledger'
import type { FinancialState } from './types'

export interface AnnualCategoryTotal {
  categoryId: string
  totalCop: number
  count: number
}

export interface AnnualSummary {
  year: number
  availableYears: number[]
  totalIncomeCop: number
  totalExpenseCop: number
  netFlowCop: number
  yieldEarnedCop: number
  debtPaymentsCop: number
  receivablesCollectedCop: number
  estimatedAnnualWithholdingCop: number
  totalPocketBalanceCop: number
  topExpenseCategories: AnnualCategoryTotal[]
  movementCount: number
}

function parseYear(dateISO: string | undefined): number | undefined {
  if (!dateISO || dateISO.length < 4) return undefined
  const parsed = Number.parseInt(dateISO.slice(0, 4), 10)
  return Number.isInteger(parsed) && parsed >= 1900 && parsed <= 9999 ? parsed : undefined
}

export function buildAnnualSummary(state: FinancialState, year: number): AnnualSummary {
  const entries = state.ledger ?? []
  const reversed = reversedLedgerIds(state)

  const yearSet = new Set<number>()
  yearSet.add(year)
  const anchorYear = parseYear(state.anchorDateISO)
  if (anchorYear !== undefined) yearSet.add(anchorYear)
  for (const entry of entries) {
    const entryYear = parseYear(entry.effectiveDateISO)
    if (entryYear !== undefined) yearSet.add(entryYear)
  }
  const availableYears = [...yearSet].sort((a, b) => b - a)

  const yearPrefix = `${year}-`
  let totalIncomeCop = 0
  let totalExpenseCop = 0
  let yieldEarnedCop = 0
  let debtPaymentsCop = 0
  let receivablesCollectedCop = 0
  let movementCount = 0
  const expenseByCategory = new Map<string, { totalCop: number; count: number }>()

  for (const entry of entries) {
    if (!entry.effectiveDateISO.startsWith(yearPrefix)) continue
    if (reversed.has(entry.id) || entry.reversesId !== undefined) continue

    movementCount += 1
    const amount = Number.isFinite(entry.amount) ? entry.amount : 0

    switch (entry.kind) {
      case 'rule_payment': {
        if (amount > 0) {
          totalIncomeCop += amount
        } else if (amount < 0) {
          const abs = Math.abs(amount)
          totalExpenseCop += abs
          const category = entry.category.trim() || 'Sin categoría'
          const current = expenseByCategory.get(category) ?? { totalCop: 0, count: 0 }
          current.totalCop += abs
          current.count += 1
          expenseByCategory.set(category, current)
        }
        break
      }
      case 'expense_refund': {
        if (amount > 0) {
          totalExpenseCop -= amount
          const category = entry.category.trim() || 'Sin categoría'
          const current = expenseByCategory.get(category)
          if (current) {
            current.totalCop -= amount
          }
        }
        break
      }
      case 'card_purchase': {
        if (amount < 0) {
          const abs = Math.abs(amount)
          totalExpenseCop += abs
          const category = entry.category.trim() || 'Tarjeta'
          const current = expenseByCategory.get(category) ?? { totalCop: 0, count: 0 }
          current.totalCop += abs
          current.count += 1
          expenseByCategory.set(category, current)
        }
        break
      }
      case 'yield_accrual': {
        if (amount > 0) yieldEarnedCop += amount
        break
      }
      case 'debt_payment': {
        if (amount !== 0) debtPaymentsCop += Math.abs(amount)
        break
      }
      case 'receivable_collection': {
        if (amount > 0) receivablesCollectedCop += amount
        break
      }
      default:
        break
    }
  }

  let totalPocketBalanceCop = 0
  for (const pocket of state.pockets) {
    if (pocket.archived === true) continue
    if (Number.isFinite(pocket.balance)) totalPocketBalanceCop += pocket.balance
  }

  const monthlyWithholding = state.payroll?.enabled ? (state.payroll.monthlyWithholding ?? 0) : 0
  const estimatedAnnualWithholdingCop =
    Number.isFinite(monthlyWithholding) && monthlyWithholding > 0
      ? Math.round(monthlyWithholding * 12)
      : 0

  const topExpenseCategories: AnnualCategoryTotal[] = [...expenseByCategory.entries()]
    .map(([categoryId, data]) => ({
      categoryId,
      totalCop: Math.max(0, Math.round(data.totalCop)),
      count: data.count,
    }))
    .filter((item) => item.totalCop > 0)
    .sort((a, b) => b.totalCop - a.totalCop || a.categoryId.localeCompare(b.categoryId))
    .slice(0, 8)

  return {
    year,
    availableYears,
    totalIncomeCop: Math.round(totalIncomeCop),
    totalExpenseCop: Math.max(0, Math.round(totalExpenseCop)),
    netFlowCop: Math.round(totalIncomeCop - totalExpenseCop),
    yieldEarnedCop: Math.round(yieldEarnedCop),
    debtPaymentsCop: Math.round(debtPaymentsCop),
    receivablesCollectedCop: Math.round(receivablesCollectedCop),
    estimatedAnnualWithholdingCop,
    totalPocketBalanceCop: Math.round(totalPocketBalanceCop),
    topExpenseCategories,
    movementCount,
  }
}
