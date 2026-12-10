import { daysInMonth } from './format'
import { eaToMonthlyRate } from './rates'
import type { Debt } from './types'

export type DebtStrategy = 'avalanche' | 'snowball'

export interface DebtPlanOptions {
  strategy: DebtStrategy
  extraMonthly: number
  /** Monthly net income used for the debt-to-income signal. */
  monthlyIncome?: number
  todayISO: string
}

export interface DebtPlanItem {
  debtId: string
  name: string
  balance: number
  annualRateEA: number
  monthlyPayment: number
  /** 1-based payoff order. */
  order: number
  payoffDateISO: string | null
  months: number | null
  interest: number
  stuck: boolean
}

export interface DebtPlan {
  strategy: DebtStrategy
  extraMonthly: number
  months: number | null
  debtFreeDateISO: string | null
  totalInterest: number
  totalPrincipal: number
  baselineInterest: number
  interestSaved: number
  monthsSaved: number | null
  monthlyCommitted: number
  debtToIncomeRatio: number | null
  targetDebtId: string | null
  items: DebtPlanItem[]
  stuckDebtIds: string[]
}

const MAX_MONTHS = 600
const EPSILON = 0.5

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** Adds months to an ISO date, clamping the day to the target month. */
export function addMonthsClamped(dateISO: string, delta: number): string {
  const [year, month, day] = dateISO.split('-').map(Number)
  const zeroBased = year! * 12 + (month! - 1) + delta
  const nextYear = Math.floor(zeroBased / 12)
  const nextMonth = (zeroBased % 12) + 1
  const nextDay = Math.min(day!, daysInMonth(nextYear, nextMonth))
  return `${nextYear}-${pad(nextMonth)}-${pad(nextDay)}`
}

function orderDebts(debts: readonly Debt[], strategy: DebtStrategy): Debt[] {
  return [...debts].sort((a, b) => {
    if (strategy === 'avalanche') {
      if (b.annualRateEA !== a.annualRateEA) return b.annualRateEA - a.annualRateEA
      return a.balance - b.balance
    }
    if (a.balance !== b.balance) return a.balance - b.balance
    return b.annualRateEA - a.annualRateEA
  })
}

interface SimulationDebt {
  debt: Debt
  balance: number
  interest: number
  months: number | null
  /** Monthly rate precomputed once, instead of a fractional power per month. */
  monthlyRate: number
}

interface SimulationResult {
  debts: SimulationDebt[]
  months: number | null
  totalInterest: number
  stuckDebtIds: string[]
}

function simulate(ordered: readonly Debt[], monthlyBudget: number): SimulationResult {
  const debts: SimulationDebt[] = ordered.map((debt) => ({
    debt,
    balance: Math.max(0, debt.balance),
    interest: 0,
    months: debt.balance <= EPSILON ? 0 : null,
    monthlyRate: eaToMonthlyRate(debt.annualRateEA),
  }))
  let months = 0
  let totalInterest = 0

  while (months < MAX_MONTHS) {
    const active = debts.filter((item) => item.balance > EPSILON)
    if (active.length === 0) break
    months += 1

    for (const item of active) {
      const interest = item.balance * item.monthlyRate
      item.balance += interest
      item.interest += interest
      totalInterest += interest
    }

    // Minimums first, so no debt is left behind while another gets all the cash.
    let available = monthlyBudget
    for (const item of active) {
      const payment = Math.min(item.debt.monthlyPayment, item.balance)
      item.balance -= payment
      available -= payment
      if (item.balance <= EPSILON) {
        item.balance = 0
        item.months = months
      }
    }

    // The extra (and any freed minimum) goes to the strategy target first.
    if (available > EPSILON) {
      for (const item of debts) {
        if (item.balance <= EPSILON) continue
        const payment = Math.min(available, item.balance)
        item.balance -= payment
        available -= payment
        if (item.balance <= EPSILON) {
          item.balance = 0
          item.months = months
        }
        if (available <= EPSILON) break
      }
    }

    // A budget that cannot cover the interest never pays anything down.
    if (monthlyBudget <= EPSILON) break
  }

  const stuckDebtIds = debts.filter((item) => item.balance > EPSILON).map((item) => item.debt.id)
  const payoffMonths = debts.reduce<number>((max, item) => Math.max(max, item.months ?? 0), 0)
  return {
    debts,
    months: stuckDebtIds.length === 0 ? payoffMonths : null,
    totalInterest,
    stuckDebtIds,
  }
}

/**
 * Builds a month-by-month payoff plan without mutating state. The plan is an
 * estimate: interest compounds monthly and every debt is paid on the same
 * monthly cadence, so the date is a target, not a promise.
 */
export function buildDebtPlan(debts: readonly Debt[], options: DebtPlanOptions): DebtPlan {
  const active = debts.filter((debt) => debt.active && debt.balance > EPSILON)
  const ordered = orderDebts(active, options.strategy)
  const monthlyCommitted = active.reduce((sum, debt) => sum + debt.monthlyPayment, 0)
  const extraMonthly = Math.max(0, Math.round(options.extraMonthly))
  const monthlyBudget = monthlyCommitted + extraMonthly
  const totalPrincipal = active.reduce((sum, debt) => sum + debt.balance, 0)

  const baseline = simulate(ordered, monthlyCommitted)
  const plan = simulate(ordered, monthlyBudget)
  const debtFreeDateISO =
    plan.months === null ? null : addMonthsClamped(options.todayISO, plan.months)
  const monthsSaved =
    plan.months !== null && baseline.months !== null ? baseline.months - plan.months : null
  const interestSaved = baseline.totalInterest - plan.totalInterest
  const monthlyIncome = options.monthlyIncome ?? 0

  return {
    strategy: options.strategy,
    extraMonthly,
    months: plan.months,
    debtFreeDateISO,
    totalInterest: plan.totalInterest,
    totalPrincipal,
    baselineInterest: baseline.totalInterest,
    interestSaved,
    monthsSaved,
    monthlyCommitted,
    debtToIncomeRatio: monthlyIncome > 0 ? Math.max(0, monthlyCommitted / monthlyIncome) : null,
    targetDebtId: ordered.find((debt) => debt.balance > EPSILON)?.id ?? null,
    items: plan.debts.map((item, index) => ({
      debtId: item.debt.id,
      name: item.debt.name,
      balance: item.debt.balance,
      annualRateEA: item.debt.annualRateEA,
      monthlyPayment: item.debt.monthlyPayment,
      order: index + 1,
      payoffDateISO: item.months === null ? null : addMonthsClamped(options.todayISO, item.months),
      months: item.months,
      interest: item.interest,
      stuck: plan.stuckDebtIds.includes(item.debt.id),
    })),
    stuckDebtIds: plan.stuckDebtIds,
  }
}
