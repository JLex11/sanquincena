import { resolvePayrollParameters } from '../payroll/parameters'
import { OPERATING_POCKET_ID } from '../pockets'
import type { FinancialState, PocketId } from '../types'
import { calculateEmployeePeriodPay } from './calculate'
import { payrollPayDatesBetween } from './periods'
import { getBusinessPayrollState } from './types'

export interface BusinessPayrollProjectedEvent {
  id: string
  key: string
  dateISO: string
  title: string
  category: string
  amount: number
  pocketId: PocketId
}

function monthDays(year: number, month1: number): number {
  const isLeap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  if (month1 === 2) return isLeap ? 29 : 28
  return month1 === 4 || month1 === 6 || month1 === 9 || month1 === 11 ? 30 : 31
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

export function businessPayrollProjectedEvents(
  state: FinancialState,
  startDateISO: string,
  endDateISO: string,
): BusinessPayrollProjectedEvent[] {
  const payroll = getBusinessPayrollState(state)
  const activeEmployees = payroll.employees.filter((emp) => emp.active)
  if (activeEmployees.length === 0) return []

  const paidSet = new Set(
    payroll.payments
      .filter((item) => !item.reversed)
      .map((item) => `${item.employeeId}:${item.periodKey}`),
  )

  const events: BusinessPayrollProjectedEvent[] = []
  const paramsCache = new Map<number, ReturnType<typeof resolvePayrollParameters>['parameters']>()
  const paramsForYear = (year: number) => {
    let cached = paramsCache.get(year)
    if (!cached) {
      cached = resolvePayrollParameters(year, state.payroll?.parametersOverrides).parameters
      paramsCache.set(year, cached)
    }
    return cached
  }

  for (const employee of activeEmployees) {
    const periods = payrollPayDatesBetween(employee, startDateISO, endDateISO)
    for (const period of periods) {
      if (paidSet.has(`${employee.id}:${period.periodKey}`)) continue
      const year = Number.parseInt(period.payDateISO.slice(0, 4), 10)
      const breakdown = calculateEmployeePeriodPay(
        employee,
        period,
        payroll.novelties,
        paramsForYear(year),
        payroll.settings,
      )
      if (breakdown.netPay <= 0) continue
      const key = `bpayroll:${employee.id}:${period.periodKey}`
      events.push({
        id: key,
        key,
        dateISO: period.payDateISO,
        title: `Nómina · ${employee.name}`,
        category: 'Nómina',
        amount: breakdown.netPay,
        pocketId: employee.pocketId || OPERATING_POCKET_ID,
      })
    }
  }

  if (payroll.settings.includePilaInProjection) {
    const startYear = Number.parseInt(startDateISO.slice(0, 4), 10)
    const startMonth = Number.parseInt(startDateISO.slice(5, 7), 10)
    const endYear = Number.parseInt(endDateISO.slice(0, 4), 10)
    const endMonth = Number.parseInt(endDateISO.slice(5, 7), 10)
    const dueDay = payroll.settings.pilaDueDay

    let y = startYear
    let m = startMonth
    while (y < endYear || (y === endYear && m <= endMonth)) {
      const clampedDay = Math.min(Math.max(1, dueDay), monthDays(y, m))
      const payDateISO = `${y}-${pad2(m)}-${pad2(clampedDay)}`
      if (payDateISO >= startDateISO && payDateISO <= endDateISO) {
        // PILA is paid in arrears (mes vencido): compute contributions from
        // the previous calendar month including its variable novelties.
        const prevMonth = m === 1 ? 12 : m - 1
        const prevYear = m === 1 ? y - 1 : y
        const prevPrefix = `${prevYear}-${pad2(prevMonth)}`
        const prevParams = paramsForYear(prevYear)
        let totalPila = 0
        for (const employee of activeEmployees) {
          if (employee.contractKind !== 'labor') continue
          const prevMonthNovelties = payroll.novelties
            .filter(
              (item) => item.employeeId === employee.id && item.periodKey.startsWith(prevPrefix),
            )
            .map((item) => ({ ...item, periodKey: `${prevPrefix}:M` }))
          const breakdown = calculateEmployeePeriodPay(
            employee,
            { periodKey: `${prevPrefix}:M`, periodFraction: 1 },
            prevMonthNovelties,
            prevParams,
            payroll.settings,
          )
          totalPila += breakdown.employerPila.total + breakdown.legalDeductions
        }
        if (totalPila > 0) {
          const key = `bpila:${prevPrefix}`
          events.push({
            id: key,
            key,
            dateISO: payDateISO,
            title: `Planilla PILA (${prevPrefix})`,
            category: 'Seguridad social',
            amount: totalPila,
            pocketId: OPERATING_POCKET_ID,
          })
        }
      }
      m += 1
      if (m > 12) {
        m = 1
        y += 1
      }
    }
  }

  return events
}
