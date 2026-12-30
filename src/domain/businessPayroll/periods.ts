import { addDaysISO, daysBetweenISO } from '../format'
import type { Employee, EmployeePayFrequency } from './types'

export interface PayrollPeriodDescriptor {
  periodKey: string
  label: string
  payDateISO: string
  /** Fraction of a monthly salary paid in this period (1, 0.5, 14/30, 7/30). */
  periodFraction: number
}

const MONTH_SHORT = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
] as const

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

function monthLabel(year: number, month1: number): string {
  return `${MONTH_SHORT[month1 - 1] ?? ''} ${year}`
}

function monthDays(year: number, month1: number): number {
  const isLeap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  if (month1 === 2) return isLeap ? 29 : 28
  return month1 === 4 || month1 === 6 || month1 === 9 || month1 === 11 ? 30 : 31
}

function formatDateISO(year: number, month1: number, day: number): string {
  const clamped = Math.min(Math.max(1, day), monthDays(year, month1))
  return `${year}-${pad2(month1)}-${pad2(clamped)}`
}

function parseYM(dateISO: string): { year: number; month: number; day: number } {
  const parts = dateISO.split('-')
  return {
    year: Number.parseInt(parts[0] ?? '2026', 10),
    month: Number.parseInt(parts[1] ?? '1', 10),
    day: Number.parseInt(parts[2] ?? '1', 10),
  }
}

function clampPayDay(day: number): number {
  if (!Number.isFinite(day)) return 1
  return Math.min(31, Math.max(1, Math.trunc(day)))
}

export function normalizePayDays(frequency: EmployeePayFrequency, payDays?: number[]): number[] {
  if (frequency === 'monthly') {
    return [clampPayDay(payDays?.[0] ?? 30)]
  }
  if (frequency === 'semimonthly') {
    const unique = Array.from(new Set((payDays ?? [15, 30]).map(clampPayDay))).sort((a, b) => a - b)
    if (unique.length >= 2) return [unique[0]!, unique[1]!]
    const first = unique[0] ?? 15
    return first === 15 ? [15, 30] : first < 16 ? [first, first + 15] : [first - 15, first]
  }
  return []
}

export function payrollPeriodForDate(
  frequency: EmployeePayFrequency,
  payDays: number[] | undefined,
  _startDateISO: string,
  dateISO: string,
): PayrollPeriodDescriptor {
  const { year, month, day } = parseYM(dateISO)
  const ym = `${year}-${pad2(month)}`
  if (frequency === 'monthly') {
    const targetDay = normalizePayDays('monthly', payDays)[0]!
    return {
      periodKey: `${ym}:M`,
      label: `Mes · ${monthLabel(year, month)}`,
      payDateISO: formatDateISO(year, month, targetDay),
      periodFraction: 1,
    }
  }
  if (frequency === 'semimonthly') {
    const [d1, d2] = normalizePayDays('semimonthly', payDays)
    const isFirstHalf = day <= d1!
    return {
      periodKey: `${ym}:${isFirstHalf ? 'Q1' : 'Q2'}`,
      label: `${isFirstHalf ? '1.ª quincena' : '2.ª quincena'} · ${monthLabel(year, month)}`,
      payDateISO: formatDateISO(year, month, isFirstHalf ? d1! : d2!),
      periodFraction: 0.5,
    }
  }
  if (frequency === 'biweekly') {
    return {
      periodKey: `${dateISO}:BW`,
      label: `Catorcena · ${dateISO}`,
      payDateISO: dateISO,
      periodFraction: 14 / 30,
    }
  }
  return {
    periodKey: `${dateISO}:W`,
    label: `Semana · ${dateISO}`,
    payDateISO: dateISO,
    periodFraction: 7 / 30,
  }
}

export function employeePeriodForDate(
  employee: Employee,
  anchorDateISO: string,
): PayrollPeriodDescriptor {
  if (employee.payFrequency === 'monthly' || employee.payFrequency === 'semimonthly') {
    return payrollPeriodForDate(
      employee.payFrequency,
      employee.payDays,
      employee.startDateISO,
      anchorDateISO,
    )
  }
  const stepDays = employee.payFrequency === 'biweekly' ? 14 : 7
  if (anchorDateISO <= employee.startDateISO) {
    return payrollPeriodForDate(
      employee.payFrequency,
      employee.payDays,
      employee.startDateISO,
      employee.startDateISO,
    )
  }
  const diff = daysBetweenISO(employee.startDateISO, anchorDateISO)
  const completedSteps = Math.floor(diff / stepDays)
  const alignedDateISO = addDaysISO(employee.startDateISO, completedSteps * stepDays)
  return payrollPeriodForDate(
    employee.payFrequency,
    employee.payDays,
    employee.startDateISO,
    alignedDateISO,
  )
}

export function currentPayrollPeriod(
  payCycleDays: readonly number[] | undefined,
  todayISO: string,
): PayrollPeriodDescriptor {
  const { year, month, day } = parseYM(todayISO)
  const normalized =
    payCycleDays && payCycleDays.length > 0
      ? Array.from(new Set(payCycleDays.map(clampPayDay))).sort((a, b) => a - b)
      : [15, 30]
  if (normalized.length === 1) {
    return payrollPeriodForDate('monthly', normalized, todayISO, todayISO)
  }
  const [d1, d2] = [normalized[0]!, normalized[1]!]
  if (day > d2) {
    const nextYear = month === 12 ? year + 1 : year
    const nextMonth = month === 12 ? 1 : month + 1
    const nextYm = `${nextYear}-${pad2(nextMonth)}`
    return {
      periodKey: `${nextYm}:Q1`,
      label: `1.ª quincena · ${monthLabel(nextYear, nextMonth)}`,
      payDateISO: formatDateISO(nextYear, nextMonth, d1),
      periodFraction: 0.5,
    }
  }
  const isFirstHalf = day <= d1
  const ym = `${year}-${pad2(month)}`
  return {
    periodKey: `${ym}:${isFirstHalf ? 'Q1' : 'Q2'}`,
    label: `${isFirstHalf ? '1.ª quincena' : '2.ª quincena'} · ${monthLabel(year, month)}`,
    payDateISO: formatDateISO(year, month, isFirstHalf ? d1 : d2),
    periodFraction: 0.5,
  }
}

export function payrollPayDatesBetween(
  employee: Employee,
  fromISO: string,
  toISO: string,
): PayrollPeriodDescriptor[] {
  if (fromISO > toISO) return []
  const effectiveFrom = employee.startDateISO > fromISO ? employee.startDateISO : fromISO
  if (effectiveFrom > toISO) return []
  const out: PayrollPeriodDescriptor[] = []
  if (employee.payFrequency === 'monthly' || employee.payFrequency === 'semimonthly') {
    const start = parseYM(effectiveFrom)
    const end = parseYM(toISO)
    const days = normalizePayDays(employee.payFrequency, employee.payDays)
    let y = start.year
    let m = start.month
    while (y < end.year || (y === end.year && m <= end.month)) {
      const ym = `${y}-${pad2(m)}`
      if (employee.payFrequency === 'monthly') {
        const payDateISO = formatDateISO(y, m, days[0]!)
        if (payDateISO >= effectiveFrom && payDateISO <= toISO) {
          out.push({
            periodKey: `${ym}:M`,
            label: `Mes · ${monthLabel(y, m)}`,
            payDateISO,
            periodFraction: 1,
          })
        }
      } else {
        const [d1, d2] = days
        const date1 = formatDateISO(y, m, d1!)
        if (date1 >= effectiveFrom && date1 <= toISO) {
          out.push({
            periodKey: `${ym}:Q1`,
            label: `1.ª quincena · ${monthLabel(y, m)}`,
            payDateISO: date1,
            periodFraction: 0.5,
          })
        }
        const date2 = formatDateISO(y, m, d2!)
        if (date2 >= effectiveFrom && date2 <= toISO) {
          out.push({
            periodKey: `${ym}:Q2`,
            label: `2.ª quincena · ${monthLabel(y, m)}`,
            payDateISO: date2,
            periodFraction: 0.5,
          })
        }
      }
      m += 1
      if (m > 12) {
        m = 1
        y += 1
      }
    }
    return out
  }
  const stepDays = employee.payFrequency === 'biweekly' ? 14 : 7
  const diff = daysBetweenISO(employee.startDateISO, effectiveFrom)
  const cycles = diff > 0 ? Math.ceil(diff / stepDays) : 0
  let cursor = addDaysISO(employee.startDateISO, cycles * stepDays)
  while (cursor <= toISO) {
    if (cursor >= effectiveFrom) {
      out.push(
        payrollPeriodForDate(
          employee.payFrequency,
          employee.payDays,
          employee.startDateISO,
          cursor,
        ),
      )
    }
    cursor = addDaysISO(cursor, stepDays)
  }
  return out
}
