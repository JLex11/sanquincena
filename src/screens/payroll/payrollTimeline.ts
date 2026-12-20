import { addDaysISO, daysBetweenISO } from '../../domain/format'
import { currentPayrollPayouts } from '../../domain/payroll/calculate'
import { yearFromISO, yearPeriod } from '../../domain/payroll/periods'
import type { PayrollInputs } from '../../domain/payroll/types'

export function payrollTimeline(inputs: PayrollInputs, offset?: number) {
  const { startISO, endISO } = yearPeriod(yearFromISO(inputs.asOfISO))
  const maxDay = daysBetweenISO(startISO, endISO)
  const today = daysBetweenISO(startISO, inputs.asOfISO)
  const day = Math.max(0, Math.min(maxDay, Math.round(offset ?? today)))
  const dateISO = addDaysISO(startISO, day)
  const payouts = Object.values(currentPayrollPayouts(inputs, dateISO))
  return {
    day,
    today,
    maxDay,
    dateISO,
    employmentStartISO: inputs.employmentStartISO,
    payouts,
    accrued: payouts.reduce((sum, payout) => sum + payout.accruedToDate, 0),
    projected: payouts.reduce((sum, payout) => sum + payout.amount, 0),
  }
}
