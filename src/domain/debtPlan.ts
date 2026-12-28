import {
  clampPaymentDay,
  generateDebtSchedule,
  nextPaymentMonthStart,
  openInstallment,
} from './amortization'
import {
  activeCardPlans,
  computeLegacyBaseBalance,
  debtMonthlyFees,
  debtScheduleTotal,
  usesVariableCardSchedule,
} from './cardBilling'
import { clampDayOfMonth, daysInMonth } from './format'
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
  /** Recurring cash commitment, including fees. */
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

function orderDebts(
  debts: readonly Debt[],
  strategy: DebtStrategy,
  effectiveRates: ReadonlyMap<string, number>,
): Debt[] {
  const rateOf = (debt: Debt) => effectiveRates.get(debt.id) ?? eaToMonthlyRate(debt.annualRateEA)
  return [...debts].sort((a, b) => {
    if (strategy === 'avalanche') {
      // Order by the rate the simulation actually charges: an interest-free
      // plan card is not an avalanche target just because its nominal EA
      // is high.
      if (rateOf(b) !== rateOf(a)) return rateOf(b) - rateOf(a)
      return a.balance - b.balance
    }
    if (a.balance !== b.balance) return a.balance - b.balance
    return rateOf(b) - rateOf(a)
  })
}

interface SimulationDebt {
  debt: Debt
  /** Schedule obligation at simulation start (plans + legacy). */
  principal: number
  balance: number
  interest: number
  months: number | null
  /** Monthly rate precomputed once, instead of a fractional power per month. */
  monthlyRate: number
  /** Effective monthly minimum: the scheduled quota for variable cards. */
  monthlyPayment: number
  fees: number
  firstDueDateISO: string
  payoffDateISO: string | null
  /** whole months until the first scheduled quota falls due. */
  startOffsetMonths: number
}

interface PlannedCardTerms {
  /** Principal and interest only; fees are paid separately. */
  payment: number
  fees: number
  monthlyRate: number
  startOffsetMonths: number
  firstDueDateISO: string
}

function calendarMonthsBetween(fromISO: string, toISO: string): number {
  if (toISO <= fromISO) return 0
  const [fromYear, fromMonth] = fromISO.split('-').map(Number)
  const [toYear, toMonth] = toISO.split('-').map(Number)
  const months = (toYear - fromYear) * 12 + (toMonth - fromMonth)
  return Math.max(0, months)
}

/**
 * Monthly amount the debt is scheduled to charge right now, plus the
 * effective monthly interest rate implied by that first scheduled quota. A
 * card backed by installment plans often records monthlyPayment = 0 while
 * its plan quotas are very real (using 0 would mark it "stuck" forever);
 * conversely, charging the card rate on interest-free plan principal would
 * invent interest the schedule does not have.
 */
function plannedCardTerms(debt: Debt, todayISO: string): PlannedCardTerms {
  const start =
    debt.scheduleStartDateISO && debt.scheduleStartDateISO > todayISO
      ? debt.scheduleStartDateISO
      : todayISO
  const next = nextPaymentMonthStart(start, debt.paymentDay)
  const firstDueDateISO = clampDayOfMonth(next.year, next.month, clampPaymentDay(debt.paymentDay))
  const fees = debtMonthlyFees(debt)
  const fallback: PlannedCardTerms = {
    payment: Math.max(0, debt.monthlyPayment),
    fees,
    monthlyRate: eaToMonthlyRate(debt.annualRateEA),
    startOffsetMonths: calendarMonthsBetween(todayISO, firstDueDateISO),
    firstDueDateISO,
  }
  if (!usesVariableCardSchedule(debt)) return fallback
  let rows = generateDebtSchedule(debt, start, 3).rows
  // The schedule's scan is bounded; a plans-only card can start beyond that
  // window. Jump to the first plan instead of charging the card rate today.
  if (rows.length === 0 && computeLegacyBaseBalance(debt) <= 0) {
    const firstPlan = activeCardPlans(debt)
      .map((plan) => plan.firstDueDateISO)
      .sort()[0]
    if (firstPlan && firstPlan > start) rows = generateDebtSchedule(debt, firstPlan, 3).rows
  }
  // A statement override is a one-off amount for a single cycle, not the
  // recurring minimum: skip its row when deriving the recurring terms. If
  // the override row is the only one within reach, fall back to the
  // recorded payment instead of treating the override as perpetual.
  const overrideDateISO = debt.currentStatementOverride?.dueDateISO
  const partialDateISO = openInstallment(debt)?.dueDateISO
  const first = rows.find(
    (row) => row.dateISO !== overrideDateISO && row.dateISO !== partialDateISO,
  )
  if (first === undefined) return fallback
  return {
    payment: Math.max(0, first.payment - fees),
    fees,
    monthlyRate: first.startingBalance > 0 ? first.interest / first.startingBalance : 0,
    startOffsetMonths: calendarMonthsBetween(todayISO, first.dateISO),
    firstDueDateISO: first.dateISO,
  }
}

interface SimulationResult {
  debts: SimulationDebt[]
  months: number | null
  totalInterest: number
  stuckDebtIds: string[]
}

function simulate(
  ordered: readonly Debt[],
  monthlyBudget: number,
  plannedTerms: ReadonlyMap<string, PlannedCardTerms>,
): SimulationResult {
  const debts: SimulationDebt[] = ordered.map((debt) => {
    const terms = plannedTerms.get(debt.id)
    const principal = debtScheduleTotal(debt)
    return {
      debt,
      principal,
      balance: principal,
      interest: 0,
      months: principal <= EPSILON ? 0 : null,
      monthlyRate: terms?.monthlyRate ?? eaToMonthlyRate(debt.annualRateEA),
      monthlyPayment: terms?.payment ?? Math.max(0, debt.monthlyPayment),
      fees: terms?.fees ?? 0,
      firstDueDateISO: terms?.firstDueDateISO ?? '',
      payoffDateISO: null,
      startOffsetMonths: terms?.startOffsetMonths ?? 0,
    }
  })
  let months = 0
  let totalInterest = 0

  while (months < MAX_MONTHS) {
    const pending = debts.filter((item) => item.balance > EPSILON)
    if (pending.length === 0) break
    months += 1
    // Debts whose first scheduled quota is still ahead charge nothing yet:
    // the base schedule skips those cycles entirely.
    const active = pending.filter((item) => months > item.startOffsetMonths)

    for (const item of active) {
      const interest = item.balance * item.monthlyRate
      item.balance += interest
      item.interest += interest
      totalInterest += interest
    }

    // Minimums first, so no debt is left behind while another gets all the cash.
    // Reserve the budget of future obligations until their first cycle.
    let available =
      monthlyBudget -
      pending
        .filter((item) => months <= item.startOffsetMonths)
        .reduce((sum, item) => sum + item.monthlyPayment + item.fees, 0)
    const dueDate = (item: SimulationDebt) => {
      const date = addMonthsClamped(item.firstDueDateISO, months - item.startOffsetMonths - 1)
      const [year, month] = date.split('-').map(Number)
      return clampDayOfMonth(year!, month!, clampPaymentDay(item.debt.paymentDay))
    }
    const latestDue = active.reduce((latest, item) => {
      const date = dueDate(item)
      return date.localeCompare(latest) > 0 ? date : latest
    }, '')
    for (const item of active) {
      const payment = Math.min(item.monthlyPayment, item.balance)
      item.balance -= payment
      available -= payment + item.fees
      if (item.balance <= EPSILON) {
        item.balance = 0
        item.months = months
        item.payoffDateISO = dueDate(item)
      }
    }

    // The extra (and any freed minimum) goes to the strategy target first.
    if (available > EPSILON) {
      for (const item of active) {
        if (item.balance <= EPSILON) continue
        const payment = Math.min(available, item.balance)
        item.balance -= payment
        available -= payment
        if (item.balance <= EPSILON) {
          item.balance = 0
          item.months = months
          item.payoffDateISO = latestDue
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
  const active = debts.filter((debt) => debt.active && debtScheduleTotal(debt) > EPSILON)
  const plannedTerms = new Map(
    active.map((debt) => [debt.id, plannedCardTerms(debt, options.todayISO)]),
  )
  const ordered = orderDebts(
    active,
    options.strategy,
    new Map([...plannedTerms].map(([id, terms]) => [id, terms.monthlyRate])),
  )
  const monthlyCommitted = [...plannedTerms.values()].reduce(
    (sum, terms) => sum + terms.payment + terms.fees,
    0,
  )
  const extraMonthly = Math.max(0, Math.round(options.extraMonthly))
  const monthlyBudget = monthlyCommitted + extraMonthly
  const totalPrincipal = active.reduce((sum, debt) => sum + debtScheduleTotal(debt), 0)

  const baseline = simulate(ordered, monthlyCommitted, plannedTerms)
  const plan = simulate(ordered, monthlyBudget, plannedTerms)
  const debtFreeDateISO =
    plan.months === null
      ? null
      : plan.debts.reduce(
          (latest, item) =>
            item.payoffDateISO && item.payoffDateISO > latest ? item.payoffDateISO : latest,
          options.todayISO,
        )
  const monthsSaved =
    plan.months !== null && baseline.months !== null ? baseline.months - plan.months : null
  // A stuck baseline simulates 600 months of compounding interest, so the
  // raw difference would claim an astronomical "saving" that means nothing.
  const interestSaved = baseline.months !== null ? baseline.totalInterest - plan.totalInterest : 0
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
    targetDebtId: ordered.find((debt) => debtScheduleTotal(debt) > EPSILON)?.id ?? null,
    items: plan.debts.map((item, index) => ({
      debtId: item.debt.id,
      name: item.debt.name,
      balance: item.principal,
      annualRateEA: item.debt.annualRateEA,
      monthlyPayment: item.monthlyPayment + item.fees,
      order: index + 1,
      payoffDateISO: item.payoffDateISO,
      months: item.months,
      interest: item.interest,
      stuck: plan.stuckDebtIds.includes(item.debt.id),
    })),
    stuckDebtIds: plan.stuckDebtIds,
  }
}
