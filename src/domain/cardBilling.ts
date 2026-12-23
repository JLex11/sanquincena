import { clampDayOfMonth, daysBetweenISO } from './format'
import { eaToMonthlyRate } from './rates'
import type { CardInstallmentPlan, Debt } from './types'

export const DEFAULT_MINIMUM_TERM_MONTHS = 24
export const DEFAULT_MIN_BASE_PRINCIPAL = 50_000

function parseYearMonth(dateISO: string): { year: number; month: number } {
  daysBetweenISO(dateISO, dateISO)
  const parts = dateISO.split('-')
  return {
    year: Number.parseInt(parts[0]!, 10),
    month: Number.parseInt(parts[1]!, 10),
  }
}

function advanceYM(year: number, month: number, deltaMonths = 1): { year: number; month: number } {
  const zeroBased = year * 12 + (month - 1) + deltaMonths
  const nextYear = Math.floor(zeroBased / 12)
  const nextMonth = (((zeroBased % 12) + 12) % 12) + 1
  return { year: nextYear, month: nextMonth }
}

function clampDay(day: number): number {
  if (!Number.isFinite(day)) return 1
  return Math.min(Math.max(Math.trunc(day), 1), 31)
}

/**
 * Computes the first billing payment date (`paymentDay`) on which a purchase
 * made on `purchaseDateISO` will be billed, given the card's `cutoffDay` and `paymentDay`.
 *
 * - Purchase on or before `cutoffDay` of its month closes in that month's cutoff.
 * - Purchase after `cutoffDay` rolls into the following month's cutoff.
 * - Payment occurs on the first `paymentDay` strictly after that cutoff date.
 */
export function firstDueDateForPurchase(
  purchaseDateISO: string,
  cutoffDay: number,
  paymentDay: number,
): string {
  const { year, month } = parseYearMonth(purchaseDateISO)
  const safeCutoff = clampDay(cutoffDay)
  const safePayment = clampDay(paymentDay)

  const cutoffInMonth = clampDayOfMonth(year, month, safeCutoff)
  const closingYM = purchaseDateISO <= cutoffInMonth ? { year, month } : advanceYM(year, month, 1)
  const closingDateISO = clampDayOfMonth(closingYM.year, closingYM.month, safeCutoff)

  const sameMonthPayment = clampDayOfMonth(closingYM.year, closingYM.month, safePayment)
  if (sameMonthPayment > closingDateISO) {
    return sameMonthPayment
  }
  const nextYM = advanceYM(closingYM.year, closingYM.month, 1)
  return clampDayOfMonth(nextYM.year, nextYM.month, safePayment)
}

export function activeCardPlans(debt: Debt): CardInstallmentPlan[] {
  return (debt.installmentPlans ?? []).filter(
    (plan) =>
      !plan.reversed &&
      Number.isFinite(plan.remainingPrincipal) &&
      plan.remainingPrincipal > 0 &&
      plan.installmentsPaid < plan.installmentsTotal,
  )
}

export function sumActivePlanPrincipal(debt: Debt): number {
  let total = 0
  for (const plan of activeCardPlans(debt)) {
    total += Math.max(0, Math.round(plan.remainingPrincipal))
  }
  return total
}

/**
 * Portion of `debt.balance` not backed by tracked installment plans
 * (e.g. pre-existing revolving balance or unitemized purchases).
 */
export function computeLegacyBaseBalance(debt: Debt): number {
  const balance = Number.isFinite(debt.balance) ? Math.max(0, Math.round(debt.balance)) : 0
  return Math.max(0, balance - sumActivePlanPrincipal(debt))
}

export function planMonthlyRate(plan: CardInstallmentPlan, debtAnnualRateEA: number): number {
  if (plan.installmentsTotal <= 1 || plan.interestFree) return 0
  const rateEA = plan.annualRateEA ?? debtAnnualRateEA
  return eaToMonthlyRate(rateEA)
}

export interface PlanInstallmentStep {
  payment: number
  interest: number
  principal: number
  endingPrincipal: number
}

/**
 * Computes one monthly installment for an installment plan using French
 * amortization (or 0% equal capital splits when `monthlyRate === 0`),
 * guaranteeing exact payoff on the final installment.
 */
export function computePlanInstallmentStep(
  remainingPrincipal: number,
  remainingInstallments: number,
  monthlyRate: number,
): PlanInstallmentStep {
  const remP = Number.isFinite(remainingPrincipal) ? Math.max(0, Math.round(remainingPrincipal)) : 0
  const remN = Number.isFinite(remainingInstallments)
    ? Math.max(1, Math.trunc(remainingInstallments))
    : 1
  if (remP <= 0) {
    return { payment: 0, interest: 0, principal: 0, endingPrincipal: 0 }
  }

  const interest = monthlyRate > 0 ? Math.round(remP * monthlyRate) : 0
  if (remN <= 1) {
    return {
      payment: remP + interest,
      interest,
      principal: remP,
      endingPrincipal: 0,
    }
  }

  if (monthlyRate <= 0) {
    const principal = Math.min(remP, Math.max(1, Math.round(remP / remN)))
    return {
      payment: principal,
      interest: 0,
      principal,
      endingPrincipal: remP - principal,
    }
  }

  const factor = (1 + monthlyRate) ** remN
  const rawPayment = Math.round((remP * monthlyRate * factor) / (factor - 1))
  const cappedPayment = Math.min(remP + interest, Math.max(interest + 1, rawPayment))
  const principal = Math.min(remP, cappedPayment - interest)
  return {
    payment: principal + interest,
    interest,
    principal,
    endingPrincipal: remP - principal,
  }
}

export function usesVariableCardSchedule(debt: Debt): boolean {
  if (debt.kind !== 'credit_card') return false
  if (activeCardPlans(debt).length > 0) return true
  if (debt.currentStatementOverride !== undefined) return true
  return debt.paymentStrategy === 'minimum_estimated' || debt.paymentStrategy === 'full_cycle'
}

/**
 * Applies a lump-sum principal payment to a debt for simulation purposes.
 *
 * A credit card whose balance is backed by installment plans must not only
 * lower `balance`: the plans keep their own remaining principal and the
 * variable schedule derives the quotas from them. Reducing only the balance
 * would leave every plan quota untouched (and double-count principal), so
 * the amount is allocated across the legacy/revolving portion and the
 * active plans — highest monthly rate first, mirroring the avalanche order
 * the monthly-extra runner uses. A plan fully covered is marked paid
 * (installmentsPaid = installmentsTotal) so it stops billing quotas.
 *
 * The amount is capped at the schedule total (legacy + active plan
 * principal), which equals `balance` for consistent debts but may exceed
 * it when plan principal was recorded on top of the balance. The resulting
 * balance is that schedule total minus the payment, so the lump sum plus
 * the remaining quotas always add up to the amount actually owed.
 */
/**
 * Total principal the variable schedule will actually charge: active plan
 * principal plus the legacy portion. Equals `balance` for consistent
 * debts; exceeds it when recorded plan principal sits on top of the balance.
 * Lump-sum caps must use this total so a full settlement really settles.
 */
export function debtScheduleTotal(debt: Debt): number {
  return sumActivePlanPrincipal(debt) + computeLegacyBaseBalance(debt)
}

export function applyPrincipalToDebt(debt: Debt, amount: number): Debt {
  const legacyBalance = computeLegacyBaseBalance(debt)
  const scheduleTotal = debtScheduleTotal(debt)
  const safeAmount = Number.isFinite(amount)
    ? Math.min(Math.max(0, Math.round(amount)), scheduleTotal)
    : 0
  if (safeAmount <= 0) return debt

  const nextPlans = (debt.installmentPlans ?? []).map((plan) => ({ ...plan }))
  const planById = new Map(nextPlans.map((plan) => [plan.id, plan]))

  interface Component {
    rate: number
    capacity: number
    planId?: string
    firstDueDateISO?: string
  }
  const components: Component[] = activeCardPlans(debt).map((plan) => ({
    rate: planMonthlyRate(plan, debt.annualRateEA),
    capacity: Math.max(0, Math.round(plan.remainingPrincipal)),
    planId: plan.id,
    firstDueDateISO: plan.firstDueDateISO,
  }))
  if (legacyBalance > 0) {
    components.push({ rate: eaToMonthlyRate(debt.annualRateEA), capacity: legacyBalance })
  }
  components.sort((a, b) => {
    if (b.rate !== a.rate) return b.rate - a.rate
    return (a.firstDueDateISO ?? '').localeCompare(b.firstDueDateISO ?? '')
  })

  let remainingToAllocate = safeAmount
  for (const component of components) {
    if (remainingToAllocate <= 0) break
    const applied = Math.min(remainingToAllocate, component.capacity)
    if (applied <= 0) continue
    remainingToAllocate -= applied
    if (component.planId !== undefined) {
      const mutable = planById.get(component.planId)
      if (mutable !== undefined) {
        mutable.remainingPrincipal = Math.max(0, Math.round(mutable.remainingPrincipal) - applied)
        if (mutable.remainingPrincipal === 0) {
          mutable.installmentsPaid = mutable.installmentsTotal
        }
      }
    }
    // The legacy share has no per-plan state: it is covered by the balance
    // reduction below (legacy = balance - sum of active plan principal).
  }

  return {
    ...debt,
    balance: Math.max(0, scheduleTotal - safeAmount),
    ...(debt.installmentPlans !== undefined ? { installmentPlans: nextPlans } : {}),
  }
}

/**
 * Non-amortizing monthly fees attached to a debt (cuota de manejo + seguro).
 * Returns 0 when omitted or invalid, keeping legacy calculations untouched.
 */
export function debtMonthlyFees(
  debt: Pick<Debt, 'monthlyManagementFee' | 'monthlyInsuranceFee'>,
): number {
  const management =
    typeof debt.monthlyManagementFee === 'number' &&
    Number.isFinite(debt.monthlyManagementFee) &&
    debt.monthlyManagementFee > 0
      ? Math.round(debt.monthlyManagementFee)
      : 0
  const insurance =
    typeof debt.monthlyInsuranceFee === 'number' &&
    Number.isFinite(debt.monthlyInsuranceFee) &&
    debt.monthlyInsuranceFee > 0
      ? Math.round(debt.monthlyInsuranceFee)
      : 0
  return management + insurance
}

/**
 * Estimates the final payment dateISO of an active installment plan.
 */
export function planLastDueDateISO(plan: CardInstallmentPlan, paymentDay: number): string {
  const safePayment = clampDay(paymentDay)
  const { year, month } = parseYearMonth(plan.firstDueDateISO)
  const remainingFromStart = Math.max(0, plan.installmentsTotal - 1)
  const endYM = advanceYM(year, month, remainingFromStart)
  return clampDayOfMonth(endYM.year, endYM.month, safePayment)
}
