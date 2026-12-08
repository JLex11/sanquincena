/**
 * Colombian overtime and surcharge math, current to the 42-hour workweek that
 * took effect on 2026-07-15 (Ley 2101 de 2021) and the Ley 2466 de 2025 rates.
 *
 * A "recargo" only pays the surcharge because the ordinary hour is already in
 * the monthly salary. An extra hour or a Sunday/holiday hour pays the full hour
 * plus its surcharge.
 */

export type HourKind =
  | 'extra_day'
  | 'extra_night'
  | 'sunday_day'
  | 'sunday_night'
  | 'extra_sunday_day'
  | 'extra_sunday_night'
  | 'night_surcharge'

export interface HourRate {
  kind: HourKind
  label: string
  /** Surcharge over the ordinary hour as a fraction: 0.35 = 35%. */
  surcharge: number
  /** Full hour is paid on top of the monthly salary (extra or Sunday/holiday). */
  paysFullHour: boolean
}

/**
 * Rates in force from 2026-07-01 (Sunday/holiday 90%) with the night window
 * 19:00–06:00 and the exclusive 25/75 overtime surcharges from art. 168 CST.
 */
export const HOUR_RATES: readonly HourRate[] = [
  { kind: 'extra_day', label: 'Hora extra diurna', surcharge: 0.25, paysFullHour: true },
  { kind: 'extra_night', label: 'Hora extra nocturna', surcharge: 0.75, paysFullHour: true },
  { kind: 'sunday_day', label: 'Domingo o festivo diurno', surcharge: 0.9, paysFullHour: true },
  {
    kind: 'sunday_night',
    label: 'Domingo o festivo nocturno',
    surcharge: 0.9 + 0.35,
    paysFullHour: true,
  },
  {
    kind: 'extra_sunday_day',
    label: 'Extra diurna en domingo o festivo',
    surcharge: 0.9 + 0.25,
    paysFullHour: true,
  },
  {
    kind: 'extra_sunday_night',
    label: 'Extra nocturna en domingo o festivo',
    surcharge: 0.9 + 0.75,
    paysFullHour: true,
  },
  {
    kind: 'night_surcharge',
    label: 'Recargo nocturno (jornada normal)',
    surcharge: 0.35,
    paysFullHour: false,
  },
]

export interface WeeklySchedule {
  weeklyHours: number
  monthlyHours: number
  /** ISO date from which this maximum applies, or null for the original 48h. */
  sinceISO: string | null
  label: string
}

/** Monthly divisor follows the Ministry criterion: weekly hours / 6 * 30. */
export const WEEKLY_SCHEDULES: readonly WeeklySchedule[] = [
  { weeklyHours: 42, monthlyHours: 210, sinceISO: '2026-07-15', label: '42 h (2026)' },
  { weeklyHours: 44, monthlyHours: 220, sinceISO: '2025-07-15', label: '44 h (2025)' },
  { weeklyHours: 46, monthlyHours: 230, sinceISO: '2024-07-15', label: '46 h (2024)' },
  { weeklyHours: 47, monthlyHours: 235, sinceISO: '2023-07-15', label: '47 h (2023)' },
  { weeklyHours: 48, monthlyHours: 240, sinceISO: null, label: '48 h (antes)' },
]

export const MAX_WEEKLY_EXTRA_HOURS = 12

export function monthlyHoursForWeekly(weeklyHours: number): number {
  if (!Number.isFinite(weeklyHours) || weeklyHours <= 0) return 0
  return Math.round((weeklyHours / 6) * 30)
}

/** Value of one ordinary hour, rounded to COP. */
export function ordinaryHourValue(monthlySalary: number, monthlyHours: number): number {
  if (!Number.isFinite(monthlySalary) || !Number.isFinite(monthlyHours)) return 0
  if (monthlySalary <= 0 || monthlyHours <= 0) return 0
  return Math.round(monthlySalary / monthlyHours)
}

export interface OvertimeInput {
  monthlySalary: number
  monthlyHours: number
  hours: Partial<Record<HourKind, number>>
}

export interface OvertimeLine {
  kind: HourKind
  label: string
  hours: number
  /** Surcharge fraction over the ordinary hour. */
  surcharge: number
  /** Multiplier applied to the ordinary hour, e.g. 1.25 or 0.35. */
  multiplier: number
  /** COP paid for each hour of this kind. */
  hourlyPay: number
  /** COP paid for all hours of this kind. */
  total: number
}

export interface OvertimeResult {
  ordinaryHour: number
  lines: OvertimeLine[]
  total: number
  totalHours: number
  /** Extra hours only, used to warn past the 12h/week cap. */
  extraHours: number
  exceedsWeeklyCap: boolean
}

const EXTRA_KINDS: ReadonlySet<HourKind> = new Set([
  'extra_day',
  'extra_night',
  'extra_sunday_day',
  'extra_sunday_night',
])

function sanitizeHours(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0
  return Math.max(0, value)
}

/**
 * Computes each line independently. Ordinary night hours only add the 35%
 * surcharge; extra and Sunday/holiday hours add the full hour plus their rate.
 */
export function calculateOvertime(input: OvertimeInput): OvertimeResult {
  const ordinaryHour = ordinaryHourValue(input.monthlySalary, input.monthlyHours)
  const lines: OvertimeLine[] = []
  let total = 0
  let totalHours = 0
  let extraHours = 0

  for (const rate of HOUR_RATES) {
    const hours = sanitizeHours(input.hours[rate.kind])
    if (hours <= 0) continue
    const multiplier = rate.paysFullHour ? 1 + rate.surcharge : rate.surcharge
    const hourlyPay = Math.round(ordinaryHour * multiplier)
    const lineTotal = Math.round(hourlyPay * hours)
    lines.push({
      kind: rate.kind,
      label: rate.label,
      hours,
      surcharge: rate.surcharge,
      multiplier,
      hourlyPay,
      total: lineTotal,
    })
    total += lineTotal
    totalHours += hours
    if (EXTRA_KINDS.has(rate.kind)) extraHours += hours
  }

  return {
    ordinaryHour,
    lines,
    total,
    totalHours,
    extraHours,
    exceedsWeeklyCap: extraHours > MAX_WEEKLY_EXTRA_HOURS,
  }
}
