import { addDaysISO, daysBetweenISO, daysInMonth } from '../../domain/format'
import type { ThemePalette } from '../../theme/tokens'
import { spendingCategories } from './historyPeriods'
import type { HistoryRange, HistoryRow } from './movementHistory'

export interface HistoryDay {
  dateISO: string
  income: number
  expense: number
}

export interface HistoryDayChart {
  days: HistoryDay[]
  peak: number
  incomeTotal: number
  expenseTotal: number
}

function monthEndISO(month: string) {
  const [year, month1to12] = month.split('-').map(Number)
  return `${month}-${String(daysInMonth(year!, month1to12!)).padStart(2, '0')}`
}

/**
 * Splits the filtered history rows into per-day income and expense columns.
 * Returns null when the period is unbounded ('all') or ends before it starts,
 * so the screen can fall back to the plain amounts.
 */
export function historyDailyChart(
  rows: readonly HistoryRow[],
  period: string | HistoryRange,
  todayISO: string,
): HistoryDayChart | null {
  if (period === 'all') return null
  const startISO = typeof period === 'string' ? `${period}-01` : period.startISO
  const endISO = typeof period === 'string' ? monthEndISO(period) : period.endISO
  const lastISO = endISO > todayISO ? todayISO : endISO
  const count = daysBetweenISO(startISO, lastISO) + 1
  if (count < 1 || count > 62) return null
  const days = new Map<string, HistoryDay>()
  for (let date = startISO, index = 0; index < count; index++, date = addDaysISO(date, 1)) {
    days.set(date, { dateISO: date, income: 0, expense: 0 })
  }
  for (const row of rows) {
    const day = days.get(row.date)
    if (!day) continue
    if (row.economicAmount < 0) day.expense -= row.economicAmount
    else if (row.economicAmount > 0) day.income += row.economicAmount
  }
  const columns = [...days.values()]
  return {
    days: columns,
    peak: Math.max(...columns.map((day) => day.income + day.expense), 0),
    incomeTotal: columns.reduce((sum, day) => sum + day.income, 0),
    expenseTotal: columns.reduce((sum, day) => sum + day.expense, 0),
  }
}

/**
 * Percentage change of expenses against the previous period, only when both
 * sides have real expenses to compare.
 */
export function historyComparison(
  current: { expenses: number },
  previous: { expenses: number } | undefined,
) {
  if (!previous || previous.expenses <= 0 || current.expenses <= 0) return undefined
  const percent = Math.round(((current.expenses - previous.expenses) / previous.expenses) * 100)
  if (percent === 0) return undefined
  return { expensesPercent: percent }
}

export function previousMonth(month: string) {
  const [year, month1to12] = month.split('-').map(Number)
  return month1to12 === 1
    ? `${year! - 1}-12`
    : `${year}-${String(month1to12! - 1).padStart(2, '0')}`
}

export interface HistoryCategorySegment {
  category: string
  amount: number
  share?: string
}

export function historyCategorySegments(rows: readonly HistoryRow[]): HistoryCategorySegment[] {
  const categories = spendingCategories(rows)
  const total = categories.reduce((sum, item) => sum + item.amount, 0)
  if (!total) return []
  return categories.map((item) => ({
    ...item,
    share: `${Math.round((100 * item.amount) / total)} %`,
  }))
}

const CATEGORY_COLOR_KEYS = [
  'primary',
  'warning',
  'accent',
  'outline',
  'secondary',
  'tertiary',
] as const satisfies readonly (keyof ThemePalette)[]

/** Stable color per category name, shared by the distribution bar and its rows. */
export function historyCategoryColor(colors: ThemePalette, category: string) {
  let hash = 0
  for (const char of category) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0
  return colors[CATEGORY_COLOR_KEYS[hash % CATEGORY_COLOR_KEYS.length]!]
}
