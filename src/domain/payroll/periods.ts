import { daysBetweenISO, daysInMonth } from '../format'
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

function monthStartISO(year: number, month: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`
}

function monthEndISO(year: number, month: number): string {
  const day = daysInMonth(year, month)
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/**
 * Labor days with the Colombian 360-day convention: every full month counts as
 * 30 days. A partial month counts its calendar days, capped at 30. This avoids
 * overstating benefits for mid-month or mid-semester hires in 31-day months.
 */
function laborDaysBetween(startISO: string, endISO: string): number {
  if (startISO > endISO) return 0
  const startYear = Number(startISO.slice(0, 4))
  const startMonth = Number(startISO.slice(5, 7))
  const endYear = Number(endISO.slice(0, 4))
  const endMonth = Number(endISO.slice(5, 7))
  let total = 0
  let year = startYear
  let month = startMonth
  while (year * 12 + month <= endYear * 12 + endMonth) {
    const monthStart = monthStartISO(year, month)
    const monthEnd = monthEndISO(year, month)
    const segmentStart = maxISO(startISO, monthStart)
    const segmentEnd = minISO(endISO, monthEnd)
    if (segmentStart <= segmentEnd) {
      const isFullMonth = segmentStart === monthStart && segmentEnd === monthEnd
      const days = daysBetweenISO(segmentStart, segmentEnd) + 1
      total += isFullMonth ? 30 : Math.min(30, days)
    }
    month += 1
    if (month > 12) {
      month = 1
      year += 1
    }
  }
  return total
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
