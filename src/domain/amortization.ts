import {
  activeCardPlans,
  applyPrincipalToDebt,
  computeLegacyBaseBalance,
  computePlanInstallmentStep,
  DEFAULT_MIN_BASE_PRINCIPAL,
  DEFAULT_MINIMUM_TERM_MONTHS,
  debtMonthlyFees,
  debtScheduleTotal,
  planMonthlyRate,
  usesVariableCardSchedule,
} from './cardBilling'
import { clampDayOfMonth, daysBetweenISO } from './format'
import { eaToMonthlyRate } from './rates'
import type { Debt, DebtScheduleResult, DebtScheduleRow, ExtraPaymentSimulation } from './types'

const DEFAULT_MAX_HORIZON_MONTHS = 600

function parseISOYearMonth(dateISO: string): { year: number; month: number } {
  daysBetweenISO(dateISO, dateISO)
  const parts = dateISO.split('-')
  return {
    year: Number.parseInt(parts[0]!, 10),
    month: Number.parseInt(parts[1]!, 10),
  }
}

/** Fixed annuity payment for a principal, annual effective rate and term. */
export function estimateMonthlyPayment(
  principal: number,
  annualRateEA: number,
  termMonths: number,
): number {
  const safePrincipal = Number.isFinite(principal) && principal > 0 ? principal : 0
  const months = Number.isFinite(termMonths) ? Math.max(1, Math.trunc(termMonths)) : 1
  const monthlyRate = eaToMonthlyRate(annualRateEA)
  if (safePrincipal <= 0) return 0
  if (!Number.isFinite(monthlyRate) || monthlyRate <= 0) {
    return Math.round(safePrincipal / months)
  }
  const factor = (1 + monthlyRate) ** -months
  const payment = (safePrincipal * monthlyRate) / (1 - factor)
  return Number.isFinite(payment) && payment > 0 ? Math.round(payment) : Math.round(safePrincipal)
}

export function advanceYearMonth(
  year: number,
  month: number,
  deltaMonths = 1,
): { year: number; month: number } {
  const zeroBased = year * 12 + (month - 1) + deltaMonths
  const nextYear = Math.floor(zeroBased / 12)
  const nextMonth = (((zeroBased % 12) + 12) % 12) + 1
  return { year: nextYear, month: nextMonth }
}

export function clampPaymentDay(day: number): number {
  if (!Number.isFinite(day)) return 1
  return Math.min(Math.max(Math.trunc(day), 1), 31)
}

export function nextPaymentMonthStart(
  startDateISO: string,
  paymentDay: number,
): { year: number; month: number } {
  const { year, month } = parseISOYearMonth(startDateISO)
  const safeDay = clampPaymentDay(paymentDay)
  const candidate = clampDayOfMonth(year, month, safeDay)
  if (candidate < startDateISO) {
    return advanceYearMonth(year, month, 1)
  }
  return { year, month }
}

export function openInstallment(debt: Debt) {
  const latest = debt.payments?.findLast((p) => !p.reversed)
  return latest?.remainingInstallment
    ? { ...latest.remainingInstallment, dueDateISO: latest.dueDateISO }
    : undefined
}

/** Rebuild the original card installment, then deduct the principal already paid
 * on this date. Re-amortizing a partially paid plan would change its first bill. */
export function outstandingPlanStep(
  debt: Debt,
  dateISO: string | undefined,
  planId: string,
  principal: number,
  installments: number,
  rate: number,
) {
  if (!dateISO) return computePlanInstallmentStep(principal, installments, rate)
  let paid = 0
  let advanced = false
  const plan = debt.installmentPlans?.find((p) => p.id === planId)
  for (const record of debt.payments ?? []) {
    if (record.reversed || !record.remainingInstallment || record.dueDateISO !== dateISO) continue
    const part = record.appliedPlanInstallments?.find((p) => p.planId === planId)
    if (!part?.principal) continue
    paid += part.principal
    advanced = part.installmentNumber === plan?.installmentsPaid
  }
  if (advanced) return { principal: 0, interest: 0, endingPrincipal: principal, payment: 0 }
  const step = computePlanInstallmentStep(principal + paid, installments, rate)
  const pending = Math.max(0, step.principal - paid)
  return { principal: pending, interest: 0, endingPrincipal: principal - pending, payment: pending }
}

export function generateDebtSchedule(
  debt: Debt,
  startDateISO: string,
  horizonMonths?: number,
): DebtScheduleResult {
  daysBetweenISO(startDateISO, startDateISO)

  let balance = Number.isFinite(debt.balance) ? Math.max(0, Math.round(debt.balance)) : 0
  if (balance <= 0) {
    return {
      rows: [],
      payoffMonths: 0,
      totalInterest: 0,
      negativeAmortization: false,
    }
  }

  if (usesVariableCardSchedule(debt)) {
    return generateVariableCardSchedule(debt, startDateISO, horizonMonths)
  }

  const monthlyRate = eaToMonthlyRate(debt.annualRateEA)
  const rawPayment = Number.isFinite(debt.monthlyPayment)
    ? Math.max(0, Math.round(debt.monthlyPayment))
    : 0
  const open = openInstallment(debt)
  const safeDay = clampPaymentDay(debt.paymentDay)
  const maxMonths =
    horizonMonths !== undefined && Number.isFinite(horizonMonths)
      ? Math.max(0, Math.trunc(horizonMonths))
      : DEFAULT_MAX_HORIZON_MONTHS

  const monthlyFees = debtMonthlyFees(debt)
  const rows: DebtScheduleRow[] = []
  let totalInterest = 0
  let negativeAmortization = false
  let { year: curYear, month: curMonth } = nextPaymentMonthStart(startDateISO, safeDay)

  for (let monthIndex = 1; monthIndex <= maxMonths && balance > 0; monthIndex++) {
    const dateISO = clampDayOfMonth(curYear, curMonth, safeDay)
    const pending = open?.dueDateISO === dateISO ? open : undefined
    const rowFees = pending ? (pending.fees ?? 0) : monthlyFees
    const interest = pending?.interest ?? Math.round(balance * monthlyRate)
    const debtPayment = Math.min(pending?.payment ?? rawPayment, balance + interest)
    const principal = debtPayment - interest

    if (principal <= 0) {
      negativeAmortization = true
    }

    const endingBalance = balance - principal
    rows.push({
      monthIndex,
      dateISO,
      startingBalance: balance,
      payment: debtPayment + rowFees,
      interest,
      principal,
      endingBalance,
    })

    totalInterest += interest
    balance = endingBalance

    const nextYM = advanceYearMonth(curYear, curMonth, 1)
    curYear = nextYM.year
    curMonth = nextYM.month
  }

  return {
    rows,
    payoffMonths: balance === 0 ? rows.length : null,
    totalInterest,
    negativeAmortization,
  }
}

interface PlanRunner {
  id: string
  firstDueDateISO: string
  remainingPrincipal: number
  remainingInstallments: number
  monthlyRate: number
}

function generateVariableCardSchedule(
  debt: Debt,
  startDateISO: string,
  horizonMonths?: number,
): DebtScheduleResult {
  let baseBalance = computeLegacyBaseBalance(debt)
  const open = openInstallment(debt)
  const plans: PlanRunner[] = activeCardPlans(debt).map((plan) => ({
    id: plan.id,
    firstDueDateISO: plan.firstDueDateISO,
    remainingPrincipal: Math.max(0, Math.round(plan.remainingPrincipal)),
    remainingInstallments: Math.max(1, plan.installmentsTotal - plan.installmentsPaid),
    monthlyRate: planMonthlyRate(plan, debt.annualRateEA),
  }))

  const baseMonthlyRate = eaToMonthlyRate(debt.annualRateEA)
  const strategy = debt.paymentStrategy ?? 'fixed'
  const termMonths = Math.max(1, Math.trunc(debt.minimumTermMonths ?? DEFAULT_MINIMUM_TERM_MONTHS))
  const rawFixedPayment = Number.isFinite(debt.monthlyPayment)
    ? Math.max(0, Math.round(debt.monthlyPayment))
    : 0
  const safeDay = clampPaymentDay(debt.paymentDay)
  const maxMonths =
    horizonMonths !== undefined && Number.isFinite(horizonMonths)
      ? Math.max(0, Math.trunc(horizonMonths))
      : DEFAULT_MAX_HORIZON_MONTHS

  const rows: DebtScheduleRow[] = []
  let totalInterest = 0
  let negativeAmortization = false
  let { year: curYear, month: curMonth } = nextPaymentMonthStart(startDateISO, safeDay)
  const monthlyFees = debtMonthlyFees(debt)
  const maxIterations = maxMonths + 24

  const totalRemaining = () => baseBalance + plans.reduce((sum, p) => sum + p.remainingPrincipal, 0)

  for (
    let iter = 0;
    iter < maxIterations && rows.length < maxMonths && totalRemaining() > 0;
    iter++
  ) {
    const dateISO = clampDayOfMonth(curYear, curMonth, safeDay)
    const startingBalance = totalRemaining()

    const duePlans = plans.filter(
      (p) =>
        p.remainingPrincipal > 0 && p.remainingInstallments > 0 && p.firstDueDateISO <= dateISO,
    )

    const pending = open?.dueDateISO === dateISO ? open : undefined
    // If no base balance exists and all purchases start in a later billing cycle, skip empty cycles.
    if (!pending && baseBalance <= 0 && duePlans.length === 0) {
      const nextYM = advanceYearMonth(curYear, curMonth, 1)
      curYear = nextYM.year
      curMonth = nextYM.month
      continue
    }

    const planSteps = duePlans.map((plan) => ({
      plan,
      step: outstandingPlanStep(
        debt,
        pending?.dueDateISO,
        plan.id,
        plan.remainingPrincipal,
        plan.remainingInstallments,
        plan.monthlyRate,
      ),
    }))

    let plansInterest = 0
    let plansPrincipal = 0
    for (const { step } of planSteps) {
      plansInterest += step.interest
      plansPrincipal += step.principal
    }

    let baseInterest = 0
    let basePayment = 0
    if (baseBalance > 0) {
      baseInterest = Math.round(baseBalance * baseMonthlyRate)
      if (strategy === 'full_cycle') {
        basePayment = baseBalance + baseInterest
      } else if (strategy === 'minimum_estimated') {
        const minPrincipal = Math.min(
          baseBalance,
          Math.max(
            Math.min(baseBalance, DEFAULT_MIN_BASE_PRINCIPAL),
            Math.ceil(baseBalance / termMonths),
          ),
        )
        basePayment = minPrincipal + baseInterest
      } else {
        basePayment = Math.min(rawFixedPayment, baseBalance + baseInterest)
      }
    }
    const basePrincipal = basePayment - baseInterest

    const interest = pending?.interest ?? plansInterest + baseInterest
    let payment = plansPrincipal + plansInterest + basePayment
    let principal = plansPrincipal + basePrincipal

    const override = debt.currentStatementOverride
    const statement =
      pending?.payment ?? (override?.dueDateISO === dateISO ? override.amount : undefined)
    if (statement !== undefined) {
      const overrideAmount = Math.max(0, Math.round(statement))
      payment = Math.min(overrideAmount, startingBalance + interest)
      principal = payment - interest
    }

    if (principal <= 0) {
      negativeAmortization = true
    }

    // Apply principal reduction across due plans first, then baseBalance, then remaining active plans.
    if (principal < 0) {
      baseBalance = baseBalance - principal
    } else if (statement !== undefined) {
      let remainingToApply = principal
      for (const { plan, step } of planSteps) {
        if (remainingToApply <= 0) break
        const applied = Math.min(remainingToApply, step.principal, plan.remainingPrincipal)
        plan.remainingPrincipal -= applied
        if (applied > 0) {
          plan.remainingInstallments = Math.max(0, plan.remainingInstallments - 1)
        }
        remainingToApply -= applied
      }
      if (remainingToApply > 0 && baseBalance > 0) {
        const appliedBase = Math.min(remainingToApply, baseBalance)
        baseBalance -= appliedBase
        remainingToApply -= appliedBase
      }
      if (remainingToApply > 0) {
        for (const plan of plans) {
          if (remainingToApply <= 0) break
          if (plan.remainingPrincipal <= 0) continue
          const extra = Math.min(remainingToApply, plan.remainingPrincipal)
          plan.remainingPrincipal -= extra
          if (plan.remainingPrincipal === 0) {
            plan.remainingInstallments = 0
          }
          remainingToApply -= extra
        }
      }
    } else {
      for (const { plan, step } of planSteps) {
        plan.remainingPrincipal = step.endingPrincipal
        plan.remainingInstallments = Math.max(0, plan.remainingInstallments - 1)
      }
      baseBalance = Math.max(0, baseBalance - basePrincipal)
    }

    const rowFees = pending ? (pending.fees ?? 0) : monthlyFees
    const endingBalance = totalRemaining()
    rows.push({
      monthIndex: rows.length + 1,
      dateISO,
      startingBalance,
      payment: payment + rowFees,
      interest,
      principal,
      endingBalance,
    })
    totalInterest += interest

    const nextYM = advanceYearMonth(curYear, curMonth, 1)
    curYear = nextYM.year
    curMonth = nextYM.month
  }

  return {
    rows,
    payoffMonths: totalRemaining() === 0 ? rows.length : null,
    totalInterest,
    negativeAmortization,
  }
}

/** A payment made today must not be applied to installments that fell due earlier. */
export function hasOverdueDebtInstallment(
  debt: Debt,
  scheduleStartDateISO: string,
  todayISO: string,
): boolean {
  daysBetweenISO(todayISO, todayISO)
  if (debt.balance <= 0) return false
  const first = generateDebtSchedule(debt, scheduleStartDateISO, 1).rows[0]
  return first !== undefined && first.dateISO < todayISO
}

export function simulateExtraDebtPayment(
  debt: Debt,
  extraPrincipal: number,
  startDateISO: string,
): ExtraPaymentSimulation {
  const baseline = generateDebtSchedule(debt, startDateISO)
  const baselineMonths = baseline.payoffMonths
  const baselineInterest =
    baselineMonths !== null && Number.isSafeInteger(baseline.totalInterest)
      ? baseline.totalInterest
      : null

  const safeBalance = debtScheduleTotal(debt)

  const cappedExtraAmount =
    !Number.isFinite(extraPrincipal) || extraPrincipal <= 0 || safeBalance <= 0
      ? 0
      : Math.min(Math.round(extraPrincipal), safeBalance)

  if (cappedExtraAmount === 0) {
    return {
      baselineMonths,
      simulatedMonths: baselineMonths,
      monthsSaved: baselineMonths === null ? null : 0,
      baselineInterest,
      simulatedInterest: baselineInterest,
      interestSaved: baselineInterest === null ? null : 0,
      horizonMonths: DEFAULT_MAX_HORIZON_MONTHS,
      cappedExtraAmount: 0,
    }
  }

  const simSchedule = generateDebtSchedule(
    applyPrincipalToDebt(debt, cappedExtraAmount),
    startDateISO,
  )

  const simulatedMonths = simSchedule.payoffMonths
  const simulatedInterest =
    simulatedMonths !== null && Number.isSafeInteger(simSchedule.totalInterest)
      ? simSchedule.totalInterest
      : null

  return {
    baselineMonths,
    simulatedMonths,
    monthsSaved:
      baselineMonths !== null && simulatedMonths !== null ? baselineMonths - simulatedMonths : null,
    baselineInterest,
    simulatedInterest,
    interestSaved:
      baselineInterest !== null && simulatedInterest !== null
        ? baselineInterest - simulatedInterest
        : null,
    horizonMonths: DEFAULT_MAX_HORIZON_MONTHS,
    cappedExtraAmount,
  }
}
