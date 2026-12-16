import { formatSpanishDate } from '../../domain/format'
import { payCycleCopy, payPeriods, type ResolvedPayCycle } from '../../domain/payCycle'
import type { HistoryRange, HistoryRow } from './movementHistory'

interface HistoryPeriod {
  value: string
  label: string
  range: HistoryRange
}

function dates(startISO: string, endISO: string) {
  const end = formatSpanishDate(endISO, 'short')
  if (startISO === endISO) return end
  const start =
    startISO.slice(0, 7) === endISO.slice(0, 7)
      ? startISO.slice(-2)
      : formatSpanishDate(startISO, 'short')
  return `${start}–${end}`
}

export function historyPeriods(cycle: ResolvedPayCycle, todayISO: string): HistoryPeriod[] {
  const { current, previous } = payPeriods(cycle, todayISO)
  if (!current) return []
  const noun = payCycleCopy(cycle).noun
  const name = noun === 'quincena' ? 'Quincena' : 'Ciclo'
  const periods = [
    {
      value: 'current',
      label: `${name} · ${dates(current.startISO, current.endISO)}`,
      range: current,
    },
  ]
  if (previous) {
    periods.push({
      value: 'previous',
      label: `Anterior · ${dates(previous.startISO, previous.endISO)}`,
      range: previous,
    })
  }
  return periods
}

export function spendingCategories(rows: readonly HistoryRow[]) {
  const totals = new Map<string, number>()
  for (const { category, economicAmount } of rows) {
    if (economicAmount < 0) totals.set(category, (totals.get(category) ?? 0) - economicAmount)
  }
  return Array.from(totals, ([category, amount]) => ({ category, amount })).sort(
    (a, b) => b.amount - a.amount || a.category.localeCompare(b.category),
  )
}
