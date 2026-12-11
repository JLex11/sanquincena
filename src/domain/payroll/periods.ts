import { daysInMonth } from '../format'
import type { PayrollPayoutConcept, PayrollPeriod } from './types'

export function yearFromISO(dateISO: string): number {
  return Number(dateISO.slice(0, 4))
}

export function semesterPeriod(year: number, semester: 1 | 2): PayrollPeriod {
  if (semester === 1) {
    return { year, startISO: `${year}-01-01`, endISO: `${year}-06-30`, totalDays: 180 }
  }
  return { year, startISO: `${year}-07-01`, endISO: `${year}-12-31`, totalDays: 180 }
}

export function yearPeriod(year: number): PayrollPeriod {
  return { year, startISO: `${year}-01-01`, endISO: `${year}-12-31`, totalDays: 360 }
}

/**
 * Number of labor days worked inside a period. The Colombian labor year uses
 * 360 days and each semester 180, so full calendar semesters are capped even in
 * leap years. Partial periods use actual calendar days from the employment start.
 */
function maxISO(a: string, b: string): string {
  return a < b ? b : a
}

function minISO(a: string, b: string): string {
  return a < b ? a : b
}

/**
 * Labor days with the Colombian 360-day convention: every full month counts as
 * 30 days. A partial month counts its calendar days, capped at 30. This avoids
 * overstating benefits for mid-month or mid-semester hires in 31-day months.
 */
export function laborDaysBetween(startISO: string, endISO: string): number {
  if (startISO > endISO) return 0
  const startYear = Number(startISO.slice(0, 4))
  const startMonth = Number(startISO.slice(5, 7))
  const startDay = Number(startISO.slice(8, 10))
  const endYear = Number(endISO.slice(0, 4))
  const endMonth = Number(endISO.slice(5, 7))
  const endDay = Number(endISO.slice(8, 10))

  // Closed form of the month loop: a partial first month, then every full
  // intermediate month counts exactly 30, then a partial last month.
  const startMonthDays = daysInMonth(startYear, startMonth)
  const endMonthDays = daysInMonth(endYear, endMonth)
  const monthSpan = (endYear - startYear) * 12 + (endMonth - startMonth)

  if (monthSpan === 0) {
    const isFullMonth = startDay === 1 && endDay === startMonthDays
    return isFullMonth ? 30 : Math.min(30, endDay - startDay + 1)
  }

  const firstMonthDays = startDay === 1 ? 30 : Math.min(30, startMonthDays - startDay + 1)
  const lastMonthDays = endDay === endMonthDays ? 30 : Math.min(30, endDay)
  return firstMonthDays + (monthSpan - 1) * 30 + lastMonthDays
}

export function workedDays(input: {
  period: PayrollPeriod
  employmentStartISO: string
  asOfISO: string
}): number {
  const start = maxISO(input.period.startISO, input.employmentStartISO)
  const end = minISO(input.asOfISO, input.period.endISO)
  if (start > end) return 0
  const laborDays = laborDaysBetween(start, end)
  return Math.min(input.period.totalDays, laborDays)
}

export interface PayrollPayoutPeriod {
  concept: PayrollPayoutConcept
  periodKey: string
  label: string
  accrual: PayrollPeriod
  payDateISO: string
}

/**
 * Calendar for each concept. Cesantías and their interest accrue during the
 * year and are paid the following January/February.
 */
export function payoutPeriodFor(concept: PayrollPayoutConcept, year: number): PayrollPayoutPeriod {
  switch (concept) {
    case 'prima_junio':
      return {
        concept,
        periodKey: `prima-junio-${year}`,
        label: `Prima de junio ${year}`,
        accrual: semesterPeriod(year, 1),
        payDateISO: `${year}-06-30`,
      }
    case 'prima_diciembre':
      return {
        concept,
        periodKey: `prima-diciembre-${year}`,
        label: `Prima de diciembre ${year}`,
        accrual: semesterPeriod(year, 2),
        payDateISO: `${year}-12-20`,
      }
    case 'cesantias':
      return {
        concept,
        periodKey: `cesantias-${year}`,
        label: `Cesantías ${year}`,
        accrual: yearPeriod(year),
        payDateISO: `${year + 1}-02-14`,
      }
    case 'intereses':
      return {
        concept,
        periodKey: `intereses-${year}`,
        label: `Intereses de cesantías ${year}`,
        accrual: yearPeriod(year),
        payDateISO: `${year + 1}-01-31`,
      }
  }
}

/** The semester a date belongs to. */
export function semesterForDate(dateISO: string): 1 | 2 {
  return Number(dateISO.slice(5, 7)) <= 6 ? 1 : 2
}
