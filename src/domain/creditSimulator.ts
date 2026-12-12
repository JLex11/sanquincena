import { estimateMonthlyPayment, generateDebtSchedule } from './amortization'
import type { Debt } from './types'

/** One offer the user is comparing, in the same units used across the app (COP, E.A. rate). */
export interface CreditOfferInput {
  name: string
  principal: number
  annualRateEA: number
  termMonths: number
}

export interface CreditOfferResult {
  name: string
  principal: number
  annualRateEA: number
  termMonths: number
  monthlyPayment: number
  totalPaid: number
  totalInterest: number
  /**
   * False when the quoted payment does not settle the loan within the term:
   * either it never amortizes (payment at or below the monthly interest) or
   * the balance left at term end exceeds one monthly payment. A rounding
   * residual within one payment still counts as settling.
   */
  payoffWithinTerm: boolean
}

export interface CreditComparison {
  offers: CreditOfferResult[]
  /** Index in `offers` of the cheapest valid offer, or null when none has a principal. */
  cheapestIndex: number | null
  /** Difference between the most and least expensive total. 0 when there is nothing to compare. */
  savings: number
}

const MIN_TERM_MONTHS = 1
const MAX_TERM_MONTHS = 120

function clampTerm(termMonths: number): number {
  if (!Number.isFinite(termMonths)) return 0
  return Math.min(MAX_TERM_MONTHS, Math.max(MIN_TERM_MONTHS, Math.round(termMonths)))
}

/**
 * Quotes a single credit offer with the same French amortization used by the
 * debt engine, so the simulator never disagrees with the real schedule.
 */
export function evaluateCreditOffer(input: CreditOfferInput): CreditOfferResult {
  const principal = Number.isFinite(input.principal) ? Math.max(0, Math.round(input.principal)) : 0
  const annualRateEA = Number.isFinite(input.annualRateEA) ? Math.max(0, input.annualRateEA) : 0
  const termMonths = clampTerm(input.termMonths)
  const monthlyPayment =
    principal > 0 && termMonths > 0
      ? estimateMonthlyPayment(principal, annualRateEA, termMonths)
      : 0
  // Sum the real schedule so the final capped installment and COP rounding are
  // reflected when two offers are compared.
  const synthetic: Debt = {
    id: 'credit-simulator',
    name: input.name,
    kind: 'loan',
    balance: principal,
    monthlyPayment,
    annualRateEA,
    cutoffDay: 1,
    paymentDay: 1,
    extraPayments: [],
    active: true,
    scheduleStartDateISO: '2026-01-01',
  }
  const schedule =
    principal > 0 && termMonths > 0
      ? generateDebtSchedule(synthetic, '2026-01-01', termMonths)
      : null
  // COP rounding of the French payment can leave a small residual balance
  // when the term ends; the borrower still owes it, so it counts as paid.
  // When the payment does not even cover interest (negative amortization)
  // the residual is the whole loan, not rounding: totalPaid still reflects
  // the true cost of clearing it, but payoffWithinTerm flags that the
  // quoted term never settles the debt on its own.
  const residual =
    schedule && schedule.payoffMonths === null
      ? (schedule.rows.at(-1)?.endingBalance ?? principal)
      : 0
  const payoffWithinTerm =
    schedule !== null &&
    !schedule.negativeAmortization &&
    (schedule.payoffMonths !== null || residual <= monthlyPayment)
  const totalPaid = schedule
    ? schedule.rows.reduce((sum, row) => sum + row.payment, 0) + residual
    : 0
  const totalInterest = Math.max(0, totalPaid - principal)
  return {
    name: input.name.trim() || 'Oferta',
    principal,
    annualRateEA,
    termMonths,
    monthlyPayment,
    totalPaid,
    totalInterest,
    payoffWithinTerm,
  }
}

/**
 * Compares two or more offers by total amount paid. Ties fall back to the lower
 * monthly payment so a longer, cheaper-per-month offer still wins when totals match.
 */
export function compareCreditOffers(offers: readonly CreditOfferInput[]): CreditComparison {
  const results = offers.map(evaluateCreditOffer)
  let cheapestIndex: number | null = null
  let mostExpensiveTotal = 0
  let cheapestTotal = 0

  for (let index = 0; index < results.length; index += 1) {
    const result = results[index]
    // An offer that never amortizes within its term cannot win on total
    // paid: its truncated total would beat real offers while leaving the
    // borrower still owing the principal.
    if (result.principal <= 0 || result.termMonths <= 0 || !result.payoffWithinTerm) continue
    if (cheapestIndex === null) {
      cheapestIndex = index
      cheapestTotal = result.totalPaid
      mostExpensiveTotal = result.totalPaid
      continue
    }
    if (
      result.totalPaid < cheapestTotal ||
      (result.totalPaid === cheapestTotal &&
        result.monthlyPayment < results[cheapestIndex].monthlyPayment)
    ) {
      cheapestIndex = index
      cheapestTotal = result.totalPaid
    }
    if (result.totalPaid > mostExpensiveTotal) mostExpensiveTotal = result.totalPaid
  }

  return {
    offers: results,
    cheapestIndex,
    savings: cheapestIndex === null ? 0 : Math.max(0, mostExpensiveTotal - cheapestTotal),
  }
}
