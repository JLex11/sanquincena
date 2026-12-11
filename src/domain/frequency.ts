import { clampDayOfMonth, formatSpanishDate } from './format'
import type { MovementFrequency, MovementRule } from './types'

/** Payment days used by a semimonthly rule when the user has not set them. */
export const SEMIMONTHLY_DEFAULT_DAYS: readonly [number, number] = [15, 30]

const SHORT_MONTHS = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
] as const

/** Clamps a payment day to the 1..31 range; invalid input falls back to 1. */
export function clampPaymentDay(day: number): number {
  if (!Number.isFinite(day)) return 1
  return Math.min(Math.max(Math.trunc(day), 1), 31)
}

/**
 * Reads an optional payment day typed by the user. Empty or invalid input
 * returns undefined so a missing second day can mean "monthly" instead of
 * silently falling back to 30.
 */
export function parsePaymentDayInput(text: string): number | undefined {
  const digits = text.replace(/[^0-9]/g, '')
  if (digits === '') return undefined
  const value = Number.parseInt(digits, 10)
  if (!Number.isInteger(value) || value < 1 || value > 31) return undefined
  return value
}

/** Deduplicated, ascending payment days from the two onboarding fields. */
export function paymentDaysFromInput(dayOne: string, dayTwo: string): number[] {
  return Array.from(
    new Set(
      [parsePaymentDayInput(dayOne), parsePaymentDayInput(dayTwo)].filter(
        (day): day is number => day !== undefined,
      ),
    ),
  ).sort((a, b) => a - b)
}

export type PaymentSchedule =
  | { frequency: 'monthly'; dayOfMonth: number }
  | { frequency: 'semimonthly'; semimonthlyDays: [number, number] }

/**
 * Maps the chosen payment days to a salary rule frequency. One day means the
 * user is paid once a month; two days mean twice a month. Extra days are
 * ignored because a salary rule only supports those two shapes.
 */
export function paymentScheduleForDays(days: readonly number[]): PaymentSchedule | undefined {
  const valid = Array.from(
    new Set(
      days
        .filter((day) => Number.isInteger(day) && day >= 1 && day <= 31)
        .map((day) => Math.trunc(day)),
    ),
  ).sort((a, b) => a - b)
  if (valid.length === 0) return undefined
  if (valid.length === 1) return { frequency: 'monthly', dayOfMonth: valid[0]! }
  return { frequency: 'semimonthly', semimonthlyDays: [valid[0]!, valid[1]!] }
}

/** Short preview of the schedule the user is about to create. */
export function describePaymentDays(days: readonly number[]): string {
  const schedule = paymentScheduleForDays(days)
  if (schedule === undefined) return 'Sin día de pago'
  if (schedule.frequency === 'monthly') return `Mensual · Día ${schedule.dayOfMonth}`
  return `Quincenal · Días ${schedule.semimonthlyDays[0]} y ${schedule.semimonthlyDays[1]}`
}

/**
 * Two ascending payment days for a semimonthly rule. Equal days are allowed
 * when reading legacy data; the schedule deduplicates the occurrences.
 */
export function normalizeSemimonthlyDays(
  days?: readonly [number, number] | null,
): [number, number] {
  const first = days?.[0] === undefined ? SEMIMONTHLY_DEFAULT_DAYS[0] : clampPaymentDay(days[0])
  const second = days?.[1] === undefined ? SEMIMONTHLY_DEFAULT_DAYS[1] : clampPaymentDay(days[1])
  return first <= second ? [first, second] : [second, first]
}

export function semimonthlyDaysFor(rule: Pick<MovementRule, 'semimonthlyDays'>): [number, number] {
  return normalizeSemimonthlyDays(rule.semimonthlyDays)
}

/** Capitalized name used in detail rows, list rows and pickers. */
export const FREQUENCY_LABELS: Record<MovementFrequency, string> = {
  once: 'Única',
  weekly: 'Semanal',
  semimonthly: 'Quincenal',
  biweekly: 'Cada 14 días',
  monthly: 'Mensual',
  semiannual: 'Semestral',
  annual: 'Anual',
  monthly_buffer: 'Colchón mensual',
}

/** Lowercase name used inline in assistant cards and sentences. */
export const FREQUENCY_SHORT_LABELS: Record<MovementFrequency, string> = {
  once: 'única',
  weekly: 'semanal',
  semimonthly: 'quincenal',
  biweekly: 'cada 14 días',
  monthly: 'mensual',
  semiannual: 'semestral',
  annual: 'anual',
  monthly_buffer: 'colchón',
}

/** One-line explanation shown under the frequency option. */
export const FREQUENCY_DETAILS: Record<MovementFrequency, string> = {
  once: 'No se repite',
  weekly: 'Cada 7 días',
  semimonthly: 'Dos veces al mes',
  biweekly: 'Cada 14 días',
  monthly: 'Cada mes',
  semiannual: 'Cada 6 meses',
  annual: 'Cada año',
  monthly_buffer: 'Gasto variable',
}

export function frequencyLabel(frequency: MovementFrequency): string {
  return FREQUENCY_LABELS[frequency]
}

export function frequencyShortLabel(frequency: MovementFrequency): string {
  return FREQUENCY_SHORT_LABELS[frequency]
}

export function frequencyDetail(frequency: MovementFrequency): string {
  return FREQUENCY_DETAILS[frequency]
}

function semimonthlyDaysLabel(rule: MovementRule): string {
  const [first, second] = semimonthlyDaysFor(rule)
  return first === second ? `Día ${first}` : `Días ${first} y ${second}`
}

/**
 * Single source of truth for how a rule repeats in list rows and detail
 * screens, e.g. "Quincenal · Días 15 y 30".
 */
export function describeRuleSchedule(rule: MovementRule): string {
  switch (rule.frequency) {
    case 'once':
      return `Única · ${formatSpanishDate(rule.startDateISO, 'short')}`
    case 'weekly':
      return `Semanal · ${formatSpanishDate(rule.startDateISO, 'short')}`
    case 'biweekly':
      return `Cada 14 días · ${formatSpanishDate(rule.startDateISO, 'short')}`
    case 'semimonthly':
      return `Quincenal · ${semimonthlyDaysLabel(rule)}`
    case 'monthly':
      return `Mensual · Día ${rule.dayOfMonth ?? 1}`
    case 'semiannual': {
      const [first, second] = rule.semiannualMonths ?? [6, 12]
      const firstName = SHORT_MONTHS[first - 1] ?? 'Jun'
      const secondName = SHORT_MONTHS[second - 1] ?? 'Dic'
      return `Semestral · ${firstName} y ${secondName}`
    }
    case 'annual': {
      const [year, month, day] = rule.startDateISO.split('-').map(Number)
      const effectiveISO = clampDayOfMonth(year!, month!, rule.dayOfMonth ?? day!)
      return `Anual · ${formatSpanishDate(effectiveISO, 'short')}`
    }
    case 'monthly_buffer':
      return `Colchón mensual · Día ${rule.dayOfMonth ?? 20}`
  }
}
