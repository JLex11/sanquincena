import { formatCOP, formatSpanishDate, todayISODate } from '../../domain/format'
import type { FinancialState, MovementRule, SimulationPatch } from '../../domain/types'

export type ScenarioIntent =
  | 'purchase'
  | 'income'
  | 'expense'
  | 'debt'
  | 'adjust-rule'
  | 'financing'
  | 'income-delay'
  | 'custom'

/** Kept as an alias so older imports keep working. */
export type Scenario = ScenarioIntent

export interface MonthlyRecurringTotals {
  income: number
  expenses: number
  debt: number
}

function monthlyAmount(rule: MovementRule): number {
  switch (rule.frequency) {
    case 'weekly':
      return (rule.amount * 52) / 12
    case 'biweekly':
      return (rule.amount * 26) / 12
    case 'semimonthly':
      return rule.amount * 2
    case 'semiannual':
      return rule.amount / 6
    case 'annual':
      return rule.amount / 12
    case 'once':
      return 0
    case 'monthly':
    case 'monthly_buffer':
      return rule.amount
  }
}

/** Rough monthly cash flow used by grounded presets and the sustainability hint. */
export function monthlyRecurringTotals(state: FinancialState): MonthlyRecurringTotals {
  let income = 0
  let expenses = 0
  for (const rule of state.rules) {
    if (!rule.active || !Number.isFinite(rule.amount) || rule.amount <= 0) continue
    const monthly = monthlyAmount(rule)
    if (!Number.isFinite(monthly)) continue
    if (rule.kind === 'income') income += monthly
    else expenses += monthly
  }
  const debt = state.debts.reduce(
    (total, debt) =>
      debt.active && Number.isFinite(debt.balance) && debt.balance > 0
        ? total + Math.max(0, debt.monthlyPayment)
        : total,
    0,
  )
  return {
    income: Math.round(income),
    expenses: Math.round(expenses),
    debt: Math.round(debt),
  }
}

export function roundTo(value: number, step = 10_000): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.round(value / step) * step)
}

export function emptyScenario(): SimulationPatch {
  return {
    enabled: true,
    extraMonthlyIncome: 0,
    extraMonthlyExpense: 0,
    oneTimeDeltaToday: 0,
    extraDebtMonthlyPayment: 0,
  }
}

export interface ScenarioSuggestionContext {
  state?: FinancialState
  todayISO?: string
}

/**
 * Presets start from the user's own numbers instead of fixed demo amounts.
 * Without a state they fall back to small, clearly editable values.
 */
export function suggestedScenario(
  kind: ScenarioIntent,
  context: ScenarioSuggestionContext = {},
): SimulationPatch {
  const contextTodayISO = context.todayISO
  const todayISO = contextTodayISO ?? todayISODate()
  const totals = context.state
    ? monthlyRecurringTotals(context.state)
    : { income: 0, expenses: 0, debt: 0 }
  const patch = emptyScenario()

  switch (kind) {
    case 'income':
      patch.extraMonthlyIncome = roundTo(Math.max(50_000, totals.income * 0.1))
      if (contextTodayISO !== undefined) patch.extraMonthlyStartISO = contextTodayISO
      break
    case 'expense':
      patch.extraMonthlyExpense = roundTo(Math.max(50_000, totals.expenses * 0.1))
      if (contextTodayISO !== undefined) patch.extraMonthlyStartISO = contextTodayISO
      break
    case 'purchase': {
      const reference = totals.expenses + totals.debt
      patch.oneTimeDeltaToday = -roundTo(Math.max(100_000, reference))
      if (contextTodayISO !== undefined) patch.oneTimeDeltaDateISO = contextTodayISO
      break
    }
    case 'debt':
      patch.extraDebtMonthlyPayment = roundTo(Math.max(50_000, totals.debt))
      break
    case 'financing':
      patch.newDebt = {
        name: 'Compra financiada',
        principal: roundTo(Math.max(500_000, totals.expenses + totals.debt)),
        annualRateEA: 0.24,
        termMonths: 12,
        startDateISO: todayISO,
      }
      break
    case 'adjust-rule':
    case 'income-delay':
    case 'custom':
      break
  }

  return patch
}

export function scenarioKind(patch: SimulationPatch): ScenarioIntent {
  if (patch.newDebt !== undefined) return 'financing'
  if (patch.incomeDelay !== undefined) return 'income-delay'
  if (patch.ruleAdjustments !== undefined && Object.keys(patch.ruleAdjustments).length > 0) {
    return 'adjust-rule'
  }
  if (patch.remuneratedRateOverrideEA !== undefined) return 'custom'
  const values = [
    patch.extraMonthlyIncome,
    patch.extraMonthlyExpense,
    patch.oneTimeDeltaToday,
    patch.extraDebtMonthlyPayment,
    patch.extraDebtOneTimePayment ?? 0,
  ]
  if (values.filter((value) => value !== 0).length !== 1) return 'custom'
  if (patch.extraMonthlyIncome > 0) return 'income'
  if (patch.extraMonthlyExpense > 0) return 'expense'
  if (patch.oneTimeDeltaToday < 0) return 'purchase'
  if (patch.extraMonthlyIncome < 0) return 'income'
  if (patch.extraMonthlyExpense < 0) return 'expense'
  if (patch.extraDebtMonthlyPayment > 0 || (patch.extraDebtOneTimePayment ?? 0) > 0) return 'debt'
  return 'custom'
}

export function hasScenarioChanges(patch: SimulationPatch): boolean {
  return (
    patch.extraMonthlyIncome !== 0 ||
    patch.extraMonthlyExpense !== 0 ||
    patch.oneTimeDeltaToday !== 0 ||
    patch.extraDebtMonthlyPayment !== 0 ||
    (patch.extraDebtOneTimePayment ?? 0) !== 0 ||
    patch.remuneratedRateOverrideEA !== undefined ||
    (patch.ruleAdjustments !== undefined && Object.keys(patch.ruleAdjustments).length > 0) ||
    patch.newDebt !== undefined ||
    patch.incomeDelay !== undefined
  )
}

function signedCompact(amount: number): string {
  return formatCOP(amount, { signed: true, compact: true })
}

function ruleName(state: FinancialState | undefined, ruleId: string): string {
  return state?.rules.find((rule) => rule.id === ruleId)?.title ?? 'un movimiento'
}

export interface DescribeScenarioContext {
  state?: FinancialState
  todayISO?: string
}

/** Short, human summary for the active scenario block. */
export function describeScenario(
  patch: SimulationPatch,
  context: DescribeScenarioContext = {},
): string[] {
  const todayISO = context.todayISO ?? todayISODate()
  const parts: string[] = []
  const oneTimeDate =
    patch.oneTimeDeltaDateISO !== undefined && patch.oneTimeDeltaDateISO !== todayISO
      ? ` el ${formatSpanishDate(patch.oneTimeDeltaDateISO, 'short')}`
      : ' hoy'

  if (patch.oneTimeDeltaToday !== 0) {
    parts.push(`${signedCompact(patch.oneTimeDeltaToday)}${oneTimeDate}`)
  }
  const monthlyWindow =
    patch.extraMonthlyStartISO !== undefined
      ? ` desde el ${formatSpanishDate(patch.extraMonthlyStartISO, 'short')}${patch.extraMonthlyEndISO !== undefined ? ` hasta el ${formatSpanishDate(patch.extraMonthlyEndISO, 'short')}` : ''}`
      : ''
  if (patch.extraMonthlyIncome !== 0) {
    parts.push(`${signedCompact(patch.extraMonthlyIncome)}/mes de ingreso${monthlyWindow}`)
  }
  if (patch.extraMonthlyExpense > 0) {
    parts.push(`${signedCompact(-patch.extraMonthlyExpense)}/mes de gasto${monthlyWindow}`)
  } else if (patch.extraMonthlyExpense < 0) {
    parts.push(`${signedCompact(-patch.extraMonthlyExpense)}/mes menos de gasto${monthlyWindow}`)
  }
  if (patch.extraDebtMonthlyPayment > 0) {
    const target = patch.extraDebtTargetId
      ? ` a ${context.state?.debts.find((debt) => debt.id === patch.extraDebtTargetId)?.name ?? 'la deuda'}`
      : ' a deudas'
    parts.push(`+${formatCOP(patch.extraDebtMonthlyPayment, { compact: true })}/mes${target}`)
  }
  if ((patch.extraDebtOneTimePayment ?? 0) > 0) {
    parts.push(`abono único de ${formatCOP(patch.extraDebtOneTimePayment!, { compact: true })}`)
  }
  if (patch.newDebt !== undefined) {
    parts.push(
      `financiar ${formatCOP(patch.newDebt.principal, { compact: true })} a ${patch.newDebt.termMonths} meses`,
    )
  }
  if (patch.ruleAdjustments !== undefined) {
    for (const [ruleId, adjustment] of Object.entries(patch.ruleAdjustments)) {
      const name = ruleName(context.state, ruleId)
      if (adjustment.active === false) parts.push(`cancelar «${name}»`)
      else if (adjustment.amount !== undefined) {
        parts.push(`«${name}» a ${formatCOP(adjustment.amount, { compact: true })}`)
      } else if (adjustment.endDateISO !== undefined) {
        parts.push(`terminar «${name}» el ${formatSpanishDate(adjustment.endDateISO, 'short')}`)
      }
    }
  }
  if (patch.incomeDelay !== undefined) {
    parts.push(
      `retrasar «${ruleName(context.state, patch.incomeDelay.ruleId)}» ${patch.incomeDelay.delayDays} días`,
    )
  }
  if (patch.remuneratedRateOverrideEA !== undefined) {
    parts.push(`${(patch.remuneratedRateOverrideEA * 100).toFixed(1)}% E.A.`)
  }

  if (parts.length === 0) {
    if (patch.extraMonthlyStartISO !== undefined) {
      parts.push(`cambios desde el ${formatSpanishDate(patch.extraMonthlyStartISO, 'short')}`)
    } else {
      parts.push('Simulación activa sin ajustes adicionales.')
    }
  }
  return parts
}

// Matches the default monthly overlay date used by projectCashFlow when no
// explicit start date is provided.
export function firstMonthlyScenarioDate(todayISO: string): string {
  let [year, month, day] = todayISO.split('-').map(Number) as [number, number, number]
  const monthlyDay = (day % 28) + 1
  if (monthlyDay < day) {
    month += 1
    if (month > 12) {
      month = 1
      year += 1
    }
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(monthlyDay).padStart(2, '0')}`
}
