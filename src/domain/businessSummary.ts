import { formatCOP, formatSpanishDate } from './format'
import {
  economicAmount,
  ledgerEntriesOverlappingRange,
  refundTotals,
  reversedLedgerIds,
} from './ledger'
import type { FinancialState, LedgerEntryKind } from './types'

export interface BusinessCategoryTotal {
  category: string
  kind: 'income' | 'expense'
  amount: number
}

export interface BusinessMonthSummary {
  monthKey: string
  income: number
  expense: number
  operatingMargin: number
  marginPct: number | null
  payrollExpense: number
  ownerDraws: number
  movementCount: number
  byCategory: ReadonlyArray<BusinessCategoryTotal>
}

export interface BusinessSummaryExportOptions {
  businessName?: string
  estimatedPila?: number
}

export interface BusinessYearSummary {
  year: number
  availableYears: number[]
  income: number
  expense: number
  operatingMargin: number
  marginPct: number | null
  payrollExpense: number
  ownerDraws: number
  movementCount: number
  /** Active months in the year, newest first for UI readability. */
  months: ReadonlyArray<BusinessMonthSummary>
  byCategory: ReadonlyArray<BusinessCategoryTotal>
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
  const categories = new Map<string, BusinessCategoryTotal>()

  const addCategoryTotal = (rawLabel: string, kind: 'income' | 'expense', delta: number) => {
    const label = rawLabel.trim() || (kind === 'income' ? 'Otros ingresos' : 'Otros gastos')
    const key = `${kind}:${normalizeCategory(label)}`
    const existing = categories.get(key)
    if (existing) {
      existing.amount += delta
    } else {
      categories.set(key, { category: label, kind, amount: delta })
    }
  }

  const entries = ledgerEntriesOverlappingRange(state, startISO, endISO)
  const monthExpenseIds = new Set<string>()
  for (const entry of entries) {
    if (reversed.has(entry.id) || entry.reversesId !== undefined) continue
    if (NON_OPERATING_KINDS.has(entry.kind)) continue
    if (entry.effectiveDateISO.slice(0, 7) !== monthKey) continue
    if (entry.kind === 'rule_payment' && entry.amount < 0) {
      monthExpenseIds.add(entry.id)
    }
  }

  for (const entry of entries) {
    if (reversed.has(entry.id) || entry.reversesId !== undefined) continue
    if (NON_OPERATING_KINDS.has(entry.kind)) continue
    if (entry.effectiveDateISO.slice(0, 7) !== monthKey) continue

    const amount = economicAmount(state, entry, refunds)
    if (!Number.isFinite(amount) || amount === 0) continue

    const snapshotCategory =
      entry.occurrenceKey !== undefined
        ? state.paidOccurrenceSnapshots?.[entry.occurrenceKey]?.category
        : undefined
    const categoryLabel = snapshotCategory ?? entry.category

    if (entry.kind === 'expense_refund') {
      // Skip refunds whose original expense is in this same month: economicAmount
      // already netted it off the original rule_payment entry.
      if (entry.sourceRecordId && monthExpenseIds.has(entry.sourceRecordId)) continue
      expense -= amount
      addCategoryTotal(categoryLabel, 'expense', -amount)
      continue
    }

    movementCount += 1
    if (amount > 0) {
      income += amount
      addCategoryTotal(categoryLabel, 'income', amount)
    } else {
      const absAmount = -amount
      expense += absAmount
      addCategoryTotal(categoryLabel, 'expense', absAmount)
      const cat = normalizeCategory(categoryLabel)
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
  const byCategory = Array.from(categories.values())
    .map((item) => ({ ...item, amount: Math.max(0, item.amount) }))
    .filter((item) => item.amount > 0)
    .sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'income' ? -1 : 1
      return b.amount - a.amount
    })

  return {
    monthKey,
    income,
    expense,
    operatingMargin,
    marginPct,
    payrollExpense,
    ownerDraws,
    movementCount,
    byCategory,
  }
}

function monthTitle(monthKey: string): string {
  const sampleISO = `${monthKey}-01`
  try {
    return formatSpanishDate(sampleISO, 'monthYear')
  } catch {
    return monthKey
  }
}

export function formatBusinessMonthText(
  summary: BusinessMonthSummary,
  options?: BusinessSummaryExportOptions,
): string {
  const businessName = options?.businessName?.trim() || 'Mi negocio'
  const lines: string[] = [
    `Resumen mensual — ${businessName}`,
    `Mes: ${monthTitle(summary.monthKey)}`,
    `Ingresos: ${formatCOP(summary.income)}`,
    `Gastos: ${formatCOP(summary.expense)}`,
    `Resultado operativo: ${formatCOP(summary.operatingMargin, { signed: true })}${
      summary.marginPct !== null ? ` (${summary.marginPct}% margen)` : ''
    }`,
  ]
  if (summary.payrollExpense > 0) {
    lines.push(`Nómina pagada: ${formatCOP(summary.payrollExpense)}`)
  }
  if (summary.ownerDraws > 0) {
    lines.push(`Retiros del dueño: ${formatCOP(summary.ownerDraws)}`)
  }
  if (options?.estimatedPila && options.estimatedPila > 0) {
    lines.push(`PILA patronal estimada (informativa): ${formatCOP(options.estimatedPila)}`)
  }
  if (summary.byCategory.length > 0) {
    lines.push('', 'Desglose por categoría:')
    for (const row of summary.byCategory) {
      const kindLabel = row.kind === 'income' ? 'Ingreso' : 'Gasto'
      lines.push(`- ${row.category} (${kindLabel}): ${formatCOP(row.amount)}`)
    }
  }
  return lines.join('\n')
}

function escapeCsvCell(value: string | number): string {
  const text = String(value)
  if (text.includes('"') || text.includes(',') || text.includes('\n') || text.includes('\r')) {
    return `"${text.replace(/"/g, '""')}"`
  }
  return text
}

export function buildBusinessMonthCsv(
  summary: BusinessMonthSummary,
  options?: BusinessSummaryExportOptions,
): { csv: string; suggestedFileName: string } {
  const businessName = options?.businessName?.trim() || 'Mi negocio'
  const rows: (string | number)[][] = [
    ['Sección', 'Concepto', 'Tipo', 'Monto COP'],
    ['Resumen', `Negocio: ${businessName}`, 'Meta', 0],
    ['Resumen', `Mes: ${summary.monthKey}`, 'Meta', 0],
    ['Resumen', 'Ingresos', 'Ingreso', summary.income],
    ['Resumen', 'Gastos', 'Gasto', summary.expense],
    ['Resumen', 'Resultado operativo', 'Margen', summary.operatingMargin],
  ]
  if (summary.payrollExpense > 0) {
    rows.push(['Resumen', 'Nómina pagada', 'Gasto', summary.payrollExpense])
  }
  if (summary.ownerDraws > 0) {
    rows.push(['Resumen', 'Retiros del dueño', 'Gasto', summary.ownerDraws])
  }
  if (options?.estimatedPila && options.estimatedPila > 0) {
    rows.push(['Resumen', 'PILA patronal estimada', 'Informativo', options.estimatedPila])
  }
  for (const row of summary.byCategory) {
    rows.push(['Categoría', row.category, row.kind === 'income' ? 'Ingreso' : 'Gasto', row.amount])
  }
  const body = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')
  return {
    csv: `\uFEFF${body}`,
    suggestedFileName: `resumen-negocio-${summary.monthKey}.csv`,
  }
}

export function computeBusinessYearSummary(
  state: FinancialState,
  year: number,
): BusinessYearSummary {
  const yearSet = new Set<number>([year])
  for (const entry of state.ledger ?? []) {
    const parsed = Number.parseInt(entry.effectiveDateISO.slice(0, 4), 10)
    if (Number.isInteger(parsed) && parsed >= 1900 && parsed <= 2100) {
      yearSet.add(parsed)
    }
  }
  const availableYears = [...yearSet].sort((a, b) => b - a)

  let income = 0
  let expense = 0
  let payrollExpense = 0
  let ownerDraws = 0
  let movementCount = 0
  const months: BusinessMonthSummary[] = []
  const categoryTotals = new Map<string, BusinessCategoryTotal>()

  for (let m = 12; m >= 1; m -= 1) {
    const mm = m < 10 ? `0${m}` : String(m)
    const monthSummary = computeBusinessMonthSummary(state, `${year}-${mm}-01`)
    if (monthSummary.movementCount === 0) continue
    months.push(monthSummary)
    income += monthSummary.income
    expense += monthSummary.expense
    payrollExpense += monthSummary.payrollExpense
    ownerDraws += monthSummary.ownerDraws
    movementCount += monthSummary.movementCount
    for (const cat of monthSummary.byCategory) {
      const key = `${cat.kind}:${normalizeCategory(cat.category)}`
      const existing = categoryTotals.get(key)
      if (existing) {
        existing.amount += cat.amount
      } else {
        categoryTotals.set(key, { ...cat })
      }
    }
  }

  const operatingMargin = income - expense
  const marginPct = income > 0 ? Math.round((operatingMargin / income) * 100) : null
  const byCategory = Array.from(categoryTotals.values()).sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'income' ? -1 : 1
    return b.amount - a.amount
  })

  return {
    year,
    availableYears,
    income,
    expense,
    operatingMargin,
    marginPct,
    payrollExpense,
    ownerDraws,
    movementCount,
    months,
    byCategory,
  }
}

export function buildBusinessYearCsv(
  summary: BusinessYearSummary,
  options?: { businessName?: string },
): { csv: string; suggestedFileName: string } {
  const businessName = options?.businessName?.trim() || 'Mi negocio'
  const rows: (string | number)[][] = [
    ['Sección', 'Concepto', 'Tipo', 'Monto COP'],
    ['Resumen anual', `Negocio: ${businessName}`, 'Meta', 0],
    ['Resumen anual', `Año: ${summary.year}`, 'Meta', 0],
    ['Resumen anual', 'Ingresos', 'Ingreso', summary.income],
    ['Resumen anual', 'Gastos', 'Gasto', summary.expense],
    ['Resumen anual', 'Resultado operativo', 'Margen', summary.operatingMargin],
  ]
  if (summary.payrollExpense > 0) {
    rows.push(['Resumen anual', 'Nómina pagada', 'Gasto', summary.payrollExpense])
  }
  if (summary.ownerDraws > 0) {
    rows.push(['Resumen anual', 'Retiros del dueño', 'Gasto', summary.ownerDraws])
  }
  const chronologicalMonths = [...summary.months].sort((a, b) =>
    a.monthKey.localeCompare(b.monthKey),
  )
  for (const month of chronologicalMonths) {
    rows.push([`Mes ${month.monthKey}`, 'Ingresos', 'Ingreso', month.income])
    rows.push([`Mes ${month.monthKey}`, 'Gastos', 'Gasto', month.expense])
    rows.push([`Mes ${month.monthKey}`, 'Resultado operativo', 'Margen', month.operatingMargin])
  }
  for (const row of summary.byCategory) {
    rows.push([
      'Categoría anual',
      row.category,
      row.kind === 'income' ? 'Ingreso' : 'Gasto',
      row.amount,
    ])
  }
  const body = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')
  return {
    csv: `\uFEFF${body}`,
    suggestedFileName: `resumen-negocio-${summary.year}.csv`,
  }
}
