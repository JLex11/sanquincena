import { isValidISODateInput } from '../../components/ui/formSanitizers'
import { formatSpanishDate } from '../../domain/format'
import { nextRuleOccurrence, ruleOccurrenceDatesBetween } from '../../domain/ruleSchedule'
import type { MovementRule } from '../../domain/types'

type Schedule = Pick<
  MovementRule,
  | 'frequency'
  | 'startDateISO'
  | 'endDateISO'
  | 'dayOfMonth'
  | 'semimonthlyDays'
  | 'semiannualMonths'
>
type Issues = Partial<Record<'start' | 'end' | 'day' | 'semimonthlyDays', string>>

export function isValidPaymentDay(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 31
}

/** A partial edit must never reach the calendar math or produce a misleading preview. */
export function reviewMovementSchedule(
  schedule: Schedule,
  todayISO: string,
): { issues: Issues; preview: string | null } {
  const { frequency, startDateISO: start, endDateISO: end, dayOfMonth, semimonthlyDays } = schedule
  const issues: Issues = {}
  if (!isValidISODateInput(start)) issues.start = 'Selecciona una fecha inicial válida.'
  if (frequency === 'once') return { issues, preview: null }
  if (end && (!isValidISODateInput(end) || (!issues.start && end < start)))
    issues.end = 'La fecha final debe ser igual o posterior a la inicial.'
  if (dayOfMonth !== undefined && !isValidPaymentDay(dayOfMonth))
    issues.day = 'El día del mes debe estar entre 1 y 31.'
  if (
    semimonthlyDays &&
    (!semimonthlyDays.every(isValidPaymentDay) || semimonthlyDays[0] === semimonthlyDays[1])
  )
    issues.semimonthlyDays = 'Elige dos días distintos entre 1 y 31.'
  if (Object.keys(issues).length) return { issues, preview: null }
  const rule: MovementRule = {
    ...schedule,
    id: 'preview',
    title: '',
    category: '',
    kind: 'expense',
    active: true,
    amount: 1,
    pocketId: 'operating',
  }
  const from = start > todayISO ? start : todayISO
  const next = nextRuleOccurrence(rule, from)
  if (!next) return { issues, preview: 'Sin próximas fechas en este periodo.' }
  const count = end ? ruleOccurrenceDatesBetween(rule, from, end).length : undefined
  return {
    issues,
    preview: `Próxima: ${formatSpanishDate(next, 'short')}${count === undefined ? '' : ` · ${count} ${count === 1 ? 'vez' : 'veces'} hasta el fin`}`,
  }
}
