import {
  addDaysISO,
  clampDayOfMonth,
  daysBetweenISO,
  formatCOP,
  formatSpanishDate,
} from '../format'
import { resolvePayrollParameters } from '../payroll/parameters'
import type { Reminder } from '../reminders'
import type { FinancialState } from '../types'
import { calculateEmployeePeriodPay } from './calculate'
import { businessPayrollProjectedEvents } from './projection'
import { getBusinessPayrollState } from './types'

export interface BusinessPayrollReminderInput {
  state: FinancialState
  todayISO: string
  enabled: boolean
  hideAmounts: boolean
  businessName?: string
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

function nextPilaDueDateISO(dueDay: number, todayISO: string): string {
  const [year, month] = todayISO.split('-').map(Number)
  const thisMonth = clampDayOfMonth(year!, month!, dueDay)
  if (thisMonth >= todayISO) return thisMonth
  const nextYear = month === 12 ? year! + 1 : year!
  const nextMonth = month === 12 ? 1 : month! + 1
  return clampDayOfMonth(nextYear, nextMonth, dueDay)
}

function computePreviousMonthPilaTotal(state: FinancialState, pilaDueISO: string): number {
  const payroll = getBusinessPayrollState(state)
  const activeLabor = payroll.employees.filter((emp) => emp.active && emp.contractKind === 'labor')
  if (activeLabor.length === 0) return 0

  const [dueYear, dueMonth] = pilaDueISO.split('-').map(Number)
  const prevYear = dueMonth === 1 ? dueYear! - 1 : dueYear!
  const prevMonth = dueMonth === 1 ? 12 : dueMonth! - 1
  const prevPrefix = `${prevYear}-${pad2(prevMonth)}`
  const { parameters } = resolvePayrollParameters(prevYear, state.payroll?.parametersOverrides)

  let total = 0
  for (const employee of activeLabor) {
    const prevMonthNovelties = payroll.novelties
      .filter((item) => item.employeeId === employee.id && item.periodKey.startsWith(prevPrefix))
      .map((item) => ({ ...item, periodKey: `${prevPrefix}:M` }))
    const breakdown = calculateEmployeePeriodPay(
      employee,
      { periodKey: `${prevPrefix}:M`, periodFraction: 1 },
      prevMonthNovelties,
      parameters,
      payroll.settings,
    )
    total += breakdown.employerPila.total + breakdown.legalDeductions
  }
  return total
}

/**
 * Builds native reminders for business payroll runs and monthly PILA due dates.
 * Kept pure so ReminderSync can merge it with the personal reminder plan.
 */
export function buildBusinessPayrollReminders(input: BusinessPayrollReminderInput): Reminder[] {
  const { state, todayISO, enabled, hideAmounts, businessName } = input
  if (!enabled || !state.initialized) return []

  const trimmedName = businessName?.trim() ?? ''
  const prefix = trimmedName.length > 0 ? `${trimmedName} · ` : ''
  const reminders: Reminder[] = []

  const windowStartISO = addDaysISO(todayISO, -30)
  const windowEndISO = addDaysISO(todayISO, 7)
  const grouped = new Map<string, { total: number; count: number }>()

  for (const event of businessPayrollProjectedEvents(state, windowStartISO, windowEndISO)) {
    if (!event.key.startsWith('bpayroll:')) continue
    const existing = grouped.get(event.dateISO)
    if (existing) {
      existing.total += event.amount
      existing.count += 1
    } else {
      grouped.set(event.dateISO, { total: event.amount, count: 1 })
    }
  }

  for (const [dateISO, { total, count }] of [...grouped.entries()].sort(([a], [b]) =>
    a < b ? -1 : 1,
  )) {
    const late = dateISO < todayISO
    const isToday = dateISO === todayISO
    const daysAway = daysBetweenISO(todayISO, dateISO)
    // biome-ignore lint/complexity/useMathMinMax: ISO dates compare as strings; Math.max would coerce them to NaN
    const reminderDate = addDaysISO(dateISO, -1) >= todayISO ? addDaysISO(dateISO, -1) : todayISO
    const title = late
      ? `${prefix}Nómina atrasada`
      : isToday
        ? `${prefix}Hoy pagas nómina`
        : daysAway === 1
          ? `${prefix}Mañana pagas nómina`
          : `${prefix}Próxima nómina`
    const peopleLabel = count === 1 ? '1 persona' : `${count} personas`
    const body = hideAmounts
      ? 'Revisa la corrida en Nómina y equipo.'
      : `${peopleLabel} · ${formatCOP(total)}. Revisa la corrida.`
    reminders.push({
      id: `bpayroll_due:${dateISO}`,
      kind: 'payment_due',
      dateISO: reminderDate,
      title,
      body,
      deepLink: 'business:payroll',
      ...(hideAmounts ? {} : { amount: total }),
      ...(late || isToday ? { urgency: 'high' as const } : {}),
    })
  }

  const payroll = getBusinessPayrollState(state)
  const pilaDueISO = nextPilaDueDateISO(payroll.settings.pilaDueDay, todayISO)
  const daysUntilPila = daysBetweenISO(todayISO, pilaDueISO)
  if (daysUntilPila >= 0 && daysUntilPila <= 5) {
    const totalPila = computePreviousMonthPilaTotal(state, pilaDueISO)
    if (totalPila > 0) {
      const warnDateISO = addDaysISO(pilaDueISO, -2)
      // biome-ignore lint/complexity/useMathMinMax: ISO dates compare as strings; Math.max would coerce them to NaN
      const reminderDate = warnDateISO >= todayISO ? warnDateISO : todayISO
      reminders.push({
        id: `bpila_due:${pilaDueISO}`,
        kind: 'payment_due',
        dateISO: reminderDate,
        title: `${prefix}${daysUntilPila === 0 ? 'Hoy vence tu PILA' : 'Pronto vence tu PILA'}`,
        body: hideAmounts
          ? 'Revisa el cálculo de PILA en Nómina y equipo.'
          : `Estimado ${formatCOP(totalPila)} · vence el ${formatSpanishDate(pilaDueISO, 'medium')}.`,
        deepLink: 'business:payroll',
        ...(hideAmounts ? {} : { amount: totalPila }),
        ...(daysUntilPila === 0 ? { urgency: 'high' as const } : {}),
      })
    }
  }

  return reminders.sort((a, b) => (a.dateISO < b.dateISO ? -1 : a.dateISO > b.dateISO ? 1 : 0))
}
