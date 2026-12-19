import { debtScheduleTotal } from '../../cardBilling'
import { addMonthsClamped } from '../../debtPlan'
import { daysInMonth, formatCOP } from '../../format'
import { activePockets, totalPocketBalance } from '../../pockets'
import { projectCashFlow } from '../../projection'
import type { FinancialState, MovementRule, ProjectionResult } from '../../types'
import type { ChatAnswer } from './types'

const MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const

const AFFORDABILITY_MONTHS = 6

function finiteOrZero(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function roundCop(value: number): number {
  return Math.round(finiteOrZero(value))
}

function monthlyRuleAmount(rule: MovementRule): number {
  if (!rule.active || !Number.isFinite(rule.amount) || rule.amount <= 0) return 0
  switch (rule.frequency) {
    case 'monthly':
      return rule.amount
    case 'semimonthly':
      return rule.amount * 2
    case 'biweekly':
      return (rule.amount * 26) / 12
    case 'weekly':
      return (rule.amount * 52) / 12
    default:
      return 0
  }
}

function estimateMonthlyIncome(state: FinancialState): number {
  let total = 0
  for (const rule of state.rules) {
    if (rule.kind === 'income') total += monthlyRuleAmount(rule)
  }
  return Math.round(total)
}

function estimateMonthlyRecurringExpenses(state: FinancialState): number {
  let total = 0
  for (const rule of state.rules) {
    if (rule.kind === 'expense') total += monthlyRuleAmount(rule)
  }
  return Math.round(total)
}

function estimateMonthlyDebtPayments(state: FinancialState): number {
  let total = 0
  for (const debt of state.debts) {
    if (!debt.active || debtScheduleTotal(debt) <= 0) continue
    total += Math.max(0, finiteOrZero(debt.monthlyPayment))
  }
  return Math.round(total)
}

function monthLabel(monthISO: string): string {
  const [yearStr, monthStr] = monthISO.split('-')
  const year = Number(yearStr)
  const month = Number(monthStr)
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return monthISO
  }
  return `${MONTH_NAMES[month - 1]} ${year}`
}

export function shortMonthName(monthISO: string): string {
  const month = Number(monthISO.split('-')[1])
  if (!Number.isInteger(month) || month < 1 || month > 12) return monthISO
  return MONTH_NAMES[month - 1]!
}

/** Returns the index of the first month where closingBalance - price >= floor, or -1. */
export function firstAffordableMonthIndex(
  months: ReadonlyArray<{ closingBalance: number }>,
  price: number,
  floor: number,
): number {
  const safePrice = Number.isFinite(price) && price > 0 ? price : 0
  const safeFloor = Number.isFinite(floor) && floor >= 0 ? floor : 0
  for (let i = 0; i < months.length; i += 1) {
    if (months[i]!.closingBalance - safePrice >= safeFloor) return i
  }
  return -1
}

/**
 * «¿Cuándo puedo comprar X?»: projects end-of-month liquidity over 6 months
 * and reports the first month where buying keeps the balance above the floor.
 */
export function buildAffordabilityAnswer(
  targetAmount: number | undefined,
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
): ChatAnswer {
  const safeAmount =
    targetAmount !== undefined && Number.isFinite(targetAmount) && targetAmount > 0
      ? Math.round(targetAmount)
      : 1_000_000
  const baseFloor =
    Number.isFinite(state.liquidityFloor) && state.liquidityFloor >= 0
      ? Math.round(state.liquidityFloor)
      : 0

  const monthEnds: Array<{ monthISO: string; endISO: string }> = []
  for (let offset = 0; offset < AFFORDABILITY_MONTHS; offset += 1) {
    const shifted = addMonthsClamped(`${todayISO.slice(0, 7)}-01`, offset)
    const year = Number(shifted.slice(0, 4))
    const month = Number(shifted.slice(5, 7))
    const lastDay = daysInMonth(year, month)
    const monthISO = shifted.slice(0, 7)
    monthEnds.push({ monthISO, endISO: `${monthISO}-${String(lastDay).padStart(2, '0')}` })
  }

  const lastNeededISO = monthEnds[monthEnds.length - 1]!.endISO
  const existingLast = projection.points[projection.points.length - 1]?.dateISO ?? ''
  const points =
    existingLast >= lastNeededISO
      ? projection.points
      : projectCashFlow(state, {
          startDateISO: todayISO,
          horizonDays: 210,
          includeTimelineEvents: false,
        }).points

  const validPoints = points.filter((point) => Number.isFinite(point.total))
  const fallbackTotal = roundCop(totalPocketBalance(state))

  const months = monthEnds.map(({ monthISO, endISO }) => {
    let closing = fallbackTotal
    for (const point of validPoints) {
      if (point.dateISO <= endISO) closing = roundCop(point.total)
      else break
    }
    return {
      monthISO,
      label: shortMonthName(monthISO),
      closingBalance: closing,
    }
  })

  const firstIndex = firstAffordableMonthIndex(months, safeAmount, baseFloor)
  const caption =
    firstIndex === -1
      ? `Con ${formatCOP(safeAmount)} bajarías del piso en los próximos 6 meses.`
      : firstIndex === 0
        ? `Puedes comprarlo este mes conservando tu piso de ${formatCOP(baseFloor)}.`
        : `Primer mes viable: ${monthLabel(months[firstIndex]!.monthISO)}.`

  return {
    kind: 'metric',
    title: `¿Cuándo puedes comprar ${formatCOP(safeAmount)}?`,
    overline: 'Simulación de compra',
    amount: safeAmount,
    caption,
    filter: {},
    detail: {
      kind: 'affordability',
      targetAmount: safeAmount,
      baseFloor,
      months,
    },
  }
}

/** «¿Cuál es mi patrimonio?»: unified snapshot of cash, debts, receivables and income. */
export function buildNetWorthAnswer(state: FinancialState): ChatAnswer {
  const availableTotal = roundCop(totalPocketBalance(state))
  let debtsTotal = 0
  for (const debt of state.debts) {
    if (!debt.active) continue
    debtsTotal += Math.max(0, roundCop(debtScheduleTotal(debt)))
  }
  let receivablesTotal = 0
  for (const item of state.receivables) {
    if (item.collected) continue
    receivablesTotal += Math.max(0, roundCop(item.amount))
  }
  const monthlyIncome = estimateMonthlyIncome(state)
  const netWorth = availableTotal + receivablesTotal - debtsTotal

  return {
    kind: 'metric',
    title: 'Situación financiera actual',
    overline: 'Patrimonio neto',
    amount: netWorth,
    caption: 'No incluye bienes físicos, cesantías ni otros activos no registrados.',
    filter: {},
    detail: {
      kind: 'net_worth',
      availableTotal,
      debtsTotal,
      receivablesTotal,
      monthlyIncome,
    },
  }
}

/** «¿Qué deuda me sale más cara?»: compares debt interest rates vs. remunerated pockets. */
export function buildRateComparisonAnswer(state: FinancialState): ChatAnswer {
  const rows: Array<{ id: string; label: string; rateEA: number; tone: 'debt' | 'pocket' }> = []

  for (const debt of state.debts) {
    if (!debt.active || debtScheduleTotal(debt) <= 0) continue
    if (!Number.isFinite(debt.annualRateEA) || debt.annualRateEA <= 0) continue
    rows.push({
      id: `debt-${debt.id}`,
      label: debt.name,
      rateEA: debt.annualRateEA,
      tone: 'debt',
    })
  }

  for (const pocket of activePockets(state)) {
    if (!Number.isFinite(pocket.rateEA) || pocket.rateEA <= 0) continue
    rows.push({
      id: `pocket-${pocket.id}`,
      label: pocket.name,
      rateEA: pocket.rateEA,
      tone: 'pocket',
    })
  }

  rows.sort((a, b) => b.rateEA - a.rateEA)

  if (rows.length === 0) {
    return {
      kind: 'clarify',
      title: 'Sin tasas registradas',
      body: 'Agrega una deuda con tasa E.A. o un bolsillo remunerado para compararlas.',
      suggestions: [],
    }
  }

  const topDebt = rows.find((row) => row.tone === 'debt')
  const topPocket = rows.find((row) => row.tone === 'pocket')
  const formatEA = (rate: number) => `${Number((rate * 100).toFixed(2))}% E.A.`
  const caption =
    topDebt && topPocket
      ? `Tu deuda más cara (${formatEA(topDebt.rateEA)}) cuesta más que lo que rinden tus bolsillos (${formatEA(topPocket.rateEA)}).`
      : topDebt
        ? `La tasa más alta es ${topDebt.label} con ${formatEA(topDebt.rateEA)}.`
        : `Tu mejor rendimiento es ${topPocket!.label} con ${formatEA(topPocket!.rateEA)}.`

  return {
    kind: 'metric',
    title: 'Comparación de tasas de interés',
    overline: 'Tasas E.A.',
    amount: Math.round(rows[0]!.rateEA * 10_000),
    caption,
    filter: {},
    detail: {
      kind: 'rate_comparison',
      rows,
    },
  }
}

/** «¿Cómo se reparte mi salario?»: splits monthly income into fixed expenses, debt payments and surplus. */
export function buildIncomeSplitAnswer(state: FinancialState): ChatAnswer {
  const monthlyIncome = estimateMonthlyIncome(state)
  if (monthlyIncome <= 0) {
    return {
      kind: 'clarify',
      title: 'Sin ingresos recurrentes',
      body: 'Registra tu salario mensual o quincenal en Plata para ver cómo se reparte.',
      suggestions: [],
    }
  }

  const recurringExpenses = estimateMonthlyRecurringExpenses(state)
  const debtPayments = estimateMonthlyDebtPayments(state)
  const surplus = monthlyIncome - recurringExpenses - debtPayments
  const surplusWithoutDebts = monthlyIncome - recurringExpenses

  return {
    kind: 'metric',
    title: 'Distribución mensual del ingreso',
    overline: 'Mes ordinario',
    amount: monthlyIncome,
    caption: 'Basado en tus ingresos y gastos recurrentes activos y cuotas de deuda.',
    filter: {},
    detail: {
      kind: 'income_split',
      monthlyIncome,
      recurringExpenses,
      debtPayments,
      surplus,
      surplusWithoutDebts,
    },
  }
}
