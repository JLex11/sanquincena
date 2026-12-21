import { sliderMaximum } from '../../components/ui/amountSliderMath'
import { generateDebtSchedule } from '../../domain/amortization'
import { applyPrincipalToDebt, debtScheduleTotal } from '../../domain/cardBilling'
import type { Debt, DebtScheduleResult, DebtScheduleRow } from '../../domain/types'

/** One installment of a plan, read the way the chart draws it. */
export interface AbonoSplit {
  capital: number
  interest: number
  unpaid: number
  payment: number
  endingBalance: number
}

export interface AbonoSimulation {
  /**
   * Simulated split keyed by the original installment date: both schedules
   * charge on the same dates, so a missing key means the installment
   * disappears with the extra payment.
   */
  byDate: Map<string, AbonoSplit>
  baselineMonths: number | null
  simulatedMonths: number | null
  monthsSaved: number | null
  baselineInterest: number | null
  interestSaved: number | null
  /** Last simulated installment; null when the debt settles today or stays stuck. */
  newEndDateISO: string | null
  /** Installments of the original plan that disappear with the extra payment. */
  removedCount: number
  /** The baseline never ends but the simulation does. */
  unsticks: boolean
}

function splitOf(row: DebtScheduleRow): AbonoSplit {
  const capital = Math.max(0, row.principal)
  const interest = Math.min(row.payment, row.interest)
  return {
    capital,
    interest,
    unpaid: row.interest - interest,
    payment: row.payment,
    endingBalance: row.endingBalance,
  }
}

/**
 * Reads an extra payment over the schedule the detail chart already shows:
 * it never mutates the debt, it only compares what the original plan pays
 * against the plan with the extra applied up front.
 */
export function abonoSimulation(
  debt: Debt,
  baseline: DebtScheduleResult,
  extraAmount: number,
): AbonoSimulation {
  const baselineMonths = baseline.payoffMonths
  const baselineInterest =
    baselineMonths !== null && Number.isSafeInteger(baseline.totalInterest)
      ? baseline.totalInterest
      : null
  const monthsSaved = baselineMonths === null ? null : 0
  if (baseline.rows.length === 0) {
    return {
      byDate: new Map(),
      baselineMonths,
      simulatedMonths: baselineMonths,
      monthsSaved,
      baselineInterest,
      interestSaved: baselineInterest === null ? null : 0,
      newEndDateISO: null,
      removedCount: 0,
      unsticks: false,
    }
  }

  const total = debtScheduleTotal(debt)
  const extra =
    Number.isFinite(extraAmount) && total > 0
      ? Math.min(Math.max(0, Math.round(extraAmount)), total)
      : 0

  if (extra <= 0) {
    return {
      byDate: new Map(),
      baselineMonths,
      simulatedMonths: baselineMonths,
      monthsSaved,
      baselineInterest,
      interestSaved: baselineInterest === null ? null : 0,
      newEndDateISO: baselineMonths ? (baseline.rows.at(-1)?.dateISO ?? null) : null,
      removedCount: 0,
      unsticks: false,
    }
  }

  // The simulation starts on the first installment of the baseline, so both
  // plans emit the same dates and every row maps by date.
  const simulated = generateDebtSchedule(
    applyPrincipalToDebt(debt, extra),
    baseline.rows[0]!.dateISO,
  )
  const byDate = new Map(simulated.rows.map((row) => [row.dateISO, splitOf(row)]))
  const simulatedMonths = simulated.payoffMonths
  const simulatedInterest =
    simulatedMonths !== null && Number.isSafeInteger(simulated.totalInterest)
      ? simulated.totalInterest
      : null
  return {
    byDate,
    baselineMonths,
    simulatedMonths,
    monthsSaved:
      baselineMonths !== null && simulatedMonths !== null ? baselineMonths - simulatedMonths : null,
    baselineInterest,
    interestSaved:
      baselineInterest !== null && simulatedInterest !== null
        ? baselineInterest - simulatedInterest
        : null,
    newEndDateISO: simulatedMonths === null ? null : (simulated.rows.at(-1)?.dateISO ?? null),
    removedCount: baseline.rows.filter((row) => !byDate.has(row.dateISO)).length,
    unsticks: baselineMonths === null && simulatedMonths !== null,
  }
}

/** Scale of the extra-payment slider: the whole scheduled balance. */
export function abonoSliderMaximum(debt: Debt): number {
  return sliderMaximum(0, debtScheduleTotal(debt))
}

/**
 * Slider stops at which one more installment disappears. Values sit on the
 * drag grid and consecutive stops keep at least ~5% of the track apart, so
 * the drag speaks with a short ladder of ticks (at most 8) instead of a buzz
 * per installment.
 */
export function abonoMilestones(
  debt: Debt,
  baseline: DebtScheduleResult,
  maximum: number,
): number[] {
  const cap = Math.max(0, Math.round(maximum))
  const first = baseline.rows[0]
  if (cap <= 0 || !first) return []
  // Same readable increments the slider drags to.
  const step = 10 ** Math.max(0, Math.floor(Math.log10(cap / 100)))
  const stride = Math.max(step, Math.round((cap * 0.05) / step) * step)
  const startISO = first.dateISO
  const removedAt = (amount: number) => {
    const simulated = generateDebtSchedule(
      applyPrincipalToDebt(debt, Math.min(amount, cap)),
      startISO,
    )
    return baseline.rows.length - simulated.rows.length
  }
  const milestones: number[] = []
  let previousRemoved = 0
  let cursor = stride
  while (cursor < cap && milestones.length < 8) {
    if (removedAt(cursor) > previousRemoved) {
      milestones.push(cursor)
      previousRemoved = removedAt(cursor)
    }
    cursor += stride
  }
  const last = milestones.at(-1) ?? 0
  if (milestones.length < 8 && removedAt(cap) > previousRemoved && cap - last >= stride) {
    milestones.push(cap)
  }
  return milestones
}

/** One selection tick when a drag crosses any milestone, in either direction. */
export function abonoCrossesMilestone(
  milestones: readonly number[],
  previous: number,
  next: number,
): boolean {
  if (previous === next) return false
  const low = Math.min(previous, next)
  const high = Math.max(previous, next)
  return milestones.some((milestone) => milestone > low && milestone <= high)
}
