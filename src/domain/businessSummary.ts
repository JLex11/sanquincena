import {
  economicAmount,
  ledgerEntriesOverlappingRange,
  refundTotals,
  reversedLedgerIds,
} from './ledger'
import type { FinancialState, LedgerEntryKind } from './types'

export interface BusinessMonthSummary {
  monthKey: string
  income: number
  expense: number
  operatingMargin: number
  marginPct: number | null
  payrollExpense: number
  ownerDraws: number
  movementCount: number
}

const NON_OPERATING_KINDS: ReadonlySet<LedgerEntryKind> = new Set<LedgerEntryKind>([
  'opening_balance',
  'balance_adjustment',
  'pocket_transfer',
  'yield_accrual',
])

function normalizeCategory(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
}

function monthRange(monthKey: string): { startISO: string; endISO: string } {
  const year = Number.parseInt(monthKey.slice(0, 4), 10)
  const month = Number.parseInt(monthKey.slice(5, 7), 10)
  const isLeap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days =
    month === 2
      ? isLeap
        ? 29
        : 28
      : month === 4 || month === 6 || month === 9 || month === 11
        ? 30
        : 31
  const dd = days < 10 ? `0${days}` : String(days)
  return {
    startISO: `${monthKey}-01`,
    endISO: `${monthKey}-${dd}`,
  }
}

export function computeBusinessMonthSummary(
  state: FinancialState,
  todayISO: string,
): BusinessMonthSummary {
  const monthKey = todayISO.slice(0, 7)
  const { startISO, endISO } = monthRange(monthKey)
  const reversed = reversedLedgerIds(state)
  const refunds = refundTotals(state)

  let income = 0
  let expense = 0
  let payrollExpense = 0
  let ownerDraws = 0
  let movementCount = 0

  for (const entry of ledgerEntriesOverlappingRange(state, startISO, endISO)) {
    if (reversed.has(entry.id) || entry.reversesId !== undefined) continue
    if (NON_OPERATING_KINDS.has(entry.kind)) continue
    if (entry.effectiveDateISO.slice(0, 7) !== monthKey) continue

    const amount = economicAmount(state, entry, refunds)
    if (!Number.isFinite(amount) || amount === 0) continue

    if (entry.kind === 'expense_refund') {
      expense -= amount
      continue
    }

    movementCount += 1
    if (amount > 0) {
      income += amount
    } else {
      const absAmount = -amount
      expense += absAmount
      const snapshotCategory =
        entry.occurrenceKey !== undefined
          ? state.paidOccurrenceSnapshots?.[entry.occurrenceKey]?.category
          : undefined
      const cat = normalizeCategory(snapshotCategory ?? entry.category)
      if (cat === 'nomina') {
        payrollExpense += absAmount
      } else if (cat === 'retiro del dueno') {
        ownerDraws += absAmount
      }
    }
  }

  expense = Math.max(0, expense)
  const operatingMargin = income - expense
  const marginPct = income > 0 ? Math.round((operatingMargin / income) * 100) : null

  return {
    monthKey,
    income,
    expense,
    operatingMargin,
    marginPct,
    payrollExpense,
    ownerDraws,
    movementCount,
  }
}
