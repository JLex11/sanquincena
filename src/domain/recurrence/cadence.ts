import type { MovementFrequency } from '../types'
import type { RecurrenceCadence } from './types'

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const MONTHLY_JITTER_DAYS = 3
const DAY_CADENCE_JITTER_DAYS = 1
const MIN_OCCURRENCES = 3
const MAX_MISSED_SLOTS = 1
const CADENCE_PRIORITY: readonly RecurrenceCadence[] = [
  'monthly',
  'semiannual',
  'biweekly',
  'weekly',
]

export interface RecurrenceISODate {
  year: number
  month: number
  day: number
}

export interface CadenceFit {
  cadence: RecurrenceCadence
  /** 0..1, higher means the dates stay close to their expected slot. */
  regularity: number
  /** 0..1, share of cadence slots inside the series that have an occurrence. */
  coverage: number
  expectedOccurrences: number
  medianGapDays: number
  /** Best day-of-month anchor for monthly and semiannual fits. */
  anchorDay?: number
}

export interface NextCadenceDateInput {
  cadence: RecurrenceCadence
  firstDateISO: string
  lastDateISO: string
  todayISO: string
  anchorDay?: number
}

export function cadenceToFrequency(cadence: RecurrenceCadence): MovementFrequency {
  switch (cadence) {
    case 'weekly':
      return 'weekly'
    case 'biweekly':
      return 'biweekly'
    case 'monthly':
      return 'monthly'
    case 'semiannual':
      return 'semiannual'
  }
}

export function frequencyToCadence(frequency: MovementFrequency): RecurrenceCadence | null {
  switch (frequency) {
    case 'weekly':
      return 'weekly'
    case 'biweekly':
      return 'biweekly'
    case 'monthly':
      return 'monthly'
    case 'semiannual':
      return 'semiannual'
    default:
      return null
  }
}

export function recurrenceCadenceLabel(cadence: RecurrenceCadence): string {
  switch (cadence) {
    case 'weekly':
      return 'cada semana'
    case 'biweekly':
      return 'cada quincena'
    case 'monthly':
      return 'cada mes'
    case 'semiannual':
      return 'cada 6 meses'
  }
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

function pad4(value: number): string {
  if (value < 10) return `000${value}`
  if (value < 100) return `00${value}`
  if (value < 1000) return `0${value}`
  return String(value)
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
}

function daysInMonth(year: number, month1to12: number): number {
  if (month1to12 === 2) return isLeapYear(year) ? 29 : 28
  if (month1to12 === 4 || month1to12 === 6 || month1to12 === 9 || month1to12 === 11) return 30
  return 31
}

/** Days since 1970-01-01 in the proleptic Gregorian calendar. */
function dayNumber(year: number, month1to12: number, day: number): number {
  const adjustedYear = month1to12 <= 2 ? year - 1 : year
  const era = Math.floor(adjustedYear / 400)
  const yearOfEra = adjustedYear - era * 400
  const dayOfYear = Math.floor((153 * (month1to12 + (month1to12 > 2 ? -3 : 9)) + 2) / 5) + day - 1
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear
  return era * 146097 + dayOfEra - 719468
}

function partsFromDayNumber(value: number): RecurrenceISODate {
  const shifted = value + 719468
  const era = Math.floor(shifted / 146097)
  const dayOfEra = shifted - era * 146097
  const yearOfEra = Math.floor(
    (dayOfEra -
      Math.floor(dayOfEra / 1460) +
      Math.floor(dayOfEra / 36524) -
      Math.floor(dayOfEra / 146096)) /
      365,
  )
  const year = yearOfEra + era * 400
  const dayOfYear =
    dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100))
  const monthPart = Math.floor((5 * dayOfYear + 2) / 153)
  const day = dayOfYear - Math.floor((153 * monthPart + 2) / 5) + 1
  const month = monthPart + (monthPart < 10 ? 3 : -9)
  return { year: year + (month <= 2 ? 1 : 0), month, day }
}

export function parseISODateSafe(dateISO: string): RecurrenceISODate | null {
  if (typeof dateISO !== 'string') return null
  const match = ISO_DATE_RE.exec(dateISO)
  if (match === null) return null
  const year = Number.parseInt(match[1]!, 10)
  const month = Number.parseInt(match[2]!, 10)
  const day = Number.parseInt(match[3]!, 10)
  if (month < 1 || month > 12 || day < 1) return null
  if (day > daysInMonth(year, month)) return null
  return { year, month, day }
}

export function isValidISODate(dateISO: string): boolean {
  return parseISODateSafe(dateISO) !== null
}

export function addDaysISO(dateISO: string, days: number): string | null {
  const parsed = parseISODateSafe(dateISO)
  if (parsed === null || !Number.isFinite(days)) return null
  const next = partsFromDayNumber(
    dayNumber(parsed.year, parsed.month, parsed.day) + Math.trunc(days),
  )
  return `${pad4(next.year)}-${pad2(next.month)}-${pad2(next.day)}`
}

export function daysBetweenISO(startISO: string, endISO: string): number | null {
  const start = parseISODateSafe(startISO)
  const end = parseISODateSafe(endISO)
  if (start === null || end === null) return null
  return dayNumber(end.year, end.month, end.day) - dayNumber(start.year, start.month, start.day)
}

export function clampISODay(year: number, month1to12: number, day: number): string {
  const maxDay = daysInMonth(year, month1to12)
  const safeDay = Number.isFinite(day) ? Math.trunc(day) : 1
  const clamped = Math.min(Math.max(safeDay, 1), maxDay)
  return `${pad4(year)}-${pad2(month1to12)}-${pad2(clamped)}`
}

function monthIndex(date: RecurrenceISODate): number {
  return date.year * 12 + (date.month - 1)
}

function partsFromMonthIndex(index: number): { year: number; month: number } {
  const year = Math.floor(index / 12)
  return { year, month: index - year * 12 + 1 }
}

export function medianNumber(values: readonly number[]): number {
  const finite = values
    .filter((value) => Number.isFinite(value))
    .sort((left, right) => left - right)
  if (finite.length === 0) return 0
  const middle = Math.floor(finite.length / 2)
  if (finite.length % 2 === 1) return finite[middle]!
  return (finite[middle - 1]! + finite[middle]!) / 2
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

/**
 * Next date strictly after the last occurrence, rolled forward so it is never
 * before today. Weekly and biweekly cadences step from the last payment, which
 * absorbs accumulated jitter; monthly cadences keep a stable day-of-month.
 */
export function nextCadenceDateISO(input: NextCadenceDateInput): string | undefined {
  const last = parseISODateSafe(input.lastDateISO)
  if (last === null) return undefined
  const first = parseISODateSafe(input.firstDateISO) ?? last
  const todayISO = isValidISODate(input.todayISO) ? input.todayISO : input.lastDateISO

  if (input.cadence === 'weekly' || input.cadence === 'biweekly') {
    const step = input.cadence === 'weekly' ? 7 : 14
    let candidate = addDaysISO(input.lastDateISO, step)
    let guard = 0
    while (candidate !== null && (candidate <= input.lastDateISO || candidate < todayISO)) {
      candidate = addDaysISO(candidate, step)
      guard += 1
      if (guard > 10_000) return undefined
    }
    return candidate ?? undefined
  }

  const anchorDay = Number.isFinite(input.anchorDay ?? Number.NaN)
    ? Math.trunc(input.anchorDay!)
    : last.day
  const firstMonth = monthIndex(first)
  const lastMonth = monthIndex(last)
  const stepMonths = input.cadence === 'monthly' ? 1 : 6

  let month = input.cadence === 'monthly' ? lastMonth + 1 : firstMonth + 6
  if (input.cadence === 'semiannual') {
    const elapsed = Math.floor((lastMonth - firstMonth) / 6) + 1
    month = firstMonth + Math.max(1, elapsed) * 6
  }

  for (let guard = 0; guard < 600; guard += 1) {
    const parts = partsFromMonthIndex(month)
    const candidate = clampISODay(parts.year, parts.month, anchorDay)
    if (candidate > input.lastDateISO && candidate >= todayISO) return candidate
    month += stepMonths
  }
  return undefined
}

function dayGapFit(
  dates: readonly string[],
  cadence: RecurrenceCadence,
  stepDays: number,
): CadenceFit | null {
  const gaps: number[] = []
  let expectedOccurrences = 1
  let missedSlots = 0
  let normalizedError = 0

  for (let index = 1; index < dates.length; index += 1) {
    const gap = daysBetweenISO(dates[index - 1]!, dates[index]!)
    if (gap === null || gap <= 0) return null
    gaps.push(gap)

    const slots = Math.round(gap / stepDays)
    if (slots < 1 || slots > 1 + MAX_MISSED_SLOTS) return null
    if (slots === 2) {
      missedSlots += 1
      if (missedSlots > MAX_MISSED_SLOTS) return null
    }

    const allowed = DAY_CADENCE_JITTER_DAYS * slots
    const error = Math.abs(gap - slots * stepDays)
    if (error > allowed) return null
    normalizedError += error / allowed
    expectedOccurrences += slots
  }

  return {
    cadence,
    regularity: round3(clamp01(1 - normalizedError / gaps.length)),
    coverage: round3(clamp01(dates.length / expectedOccurrences)),
    expectedOccurrences,
    medianGapDays: round1(medianNumber(gaps)),
  }
}

function monthFit(dates: readonly string[], cadence: RecurrenceCadence): CadenceFit | null {
  const stepMonths = cadence === 'monthly' ? 1 : 6
  const parsed = dates.map(parseISODateSafe)
  if (parsed.some((date) => date === null)) return null

  const first = parsed[0]!
  const last = parsed[parsed.length - 1]!
  const firstMonth = monthIndex(first)
  const lastMonth = monthIndex(last)
  const maxK = Math.ceil((lastMonth - firstMonth) / stepMonths) + 1

  const monthIndexes: number[] = []
  const dayNumbers: number[] = []
  for (const date of parsed) {
    monthIndexes.push(monthIndex(date!))
    dayNumbers.push(dayNumber(date!.year, date!.month, date!.day))
  }

  let best: { anchorDay: number; expected: number; error: number } | null = null

  for (let anchorDay = 1; anchorDay <= 31; anchorDay += 1) {
    let lastK = Number.NEGATIVE_INFINITY
    let error = 0
    let firstUsedK = 0
    let lastUsedK = 0
    let matched = 0

    for (let index = 0; index < dates.length; index += 1) {
      // Only the slot in the date's own month and its two neighbours can be
      // within the jitter window; scanning every historical slot was O(n^2).
      const approximateK = Math.round((monthIndexes[index]! - firstMonth) / stepMonths)
      const firstCandidate = Math.max(-1, approximateK - 1)
      const lastCandidate = Math.min(maxK, approximateK + 1)
      let bestK = Number.NaN
      let bestDelta = Number.POSITIVE_INFINITY

      for (let k = firstCandidate; k <= lastCandidate; k += 1) {
        if (k <= lastK) continue
        const parts = partsFromMonthIndex(firstMonth + k * stepMonths)
        const slotDay = Math.min(anchorDay, daysInMonth(parts.year, parts.month))
        const delta = Math.abs(dayNumber(parts.year, parts.month, slotDay) - dayNumbers[index]!)
        if (delta > MONTHLY_JITTER_DAYS) continue
        if (delta < bestDelta || (delta === bestDelta && k < bestK)) {
          bestDelta = delta
          bestK = k
        }
      }

      if (Number.isNaN(bestK)) break
      lastK = bestK
      error += bestDelta
      matched += 1
      if (matched === 1) firstUsedK = bestK
      lastUsedK = bestK
    }

    if (matched !== dates.length) continue
    const expected = lastUsedK - firstUsedK + 1
    if (expected < dates.length || expected - dates.length > MAX_MISSED_SLOTS) continue

    const candidate = { anchorDay, expected, error }
    if (
      best === null ||
      candidate.expected < best.expected ||
      (candidate.expected === best.expected && candidate.error < best.error) ||
      (candidate.expected === best.expected &&
        candidate.error === best.error &&
        candidate.anchorDay < best.anchorDay)
    ) {
      best = candidate
    }
  }

  if (best === null) return null

  const gaps: number[] = []
  for (let index = 1; index < dayNumbers.length; index += 1) {
    const gap = dayNumbers[index]! - dayNumbers[index - 1]!
    if (gap <= 0) return null
    gaps.push(gap)
  }

  return {
    cadence,
    regularity: round3(clamp01(1 - best.error / (MONTHLY_JITTER_DAYS * dates.length))),
    coverage: round3(clamp01(dates.length / best.expected)),
    expectedOccurrences: best.expected,
    medianGapDays: round1(medianNumber(gaps)),
    anchorDay: best.anchorDay,
  }
}

/**
 * Picks the strongest cadence the dates support. Fewer than three occurrences
 * never produce a fit, and at most one missed slot is tolerated.
 */
export function inferCadence(datesInput: readonly string[]): CadenceFit | null {
  const dates = [...new Set(datesInput.filter(isValidISODate))].sort()
  if (dates.length < MIN_OCCURRENCES) return null

  const fits = [
    monthFit(dates, 'monthly'),
    monthFit(dates, 'semiannual'),
    dayGapFit(dates, 'biweekly', 14),
    dayGapFit(dates, 'weekly', 7),
  ].filter((fit): fit is CadenceFit => fit !== null)

  if (fits.length === 0) return null

  fits.sort((left, right) => {
    const leftScore = left.coverage * 0.4 + left.regularity * 0.6
    const rightScore = right.coverage * 0.4 + right.regularity * 0.6
    if (rightScore !== leftScore) return rightScore - leftScore
    return CADENCE_PRIORITY.indexOf(left.cadence) - CADENCE_PRIORITY.indexOf(right.cadence)
  })

  return fits[0]!
}
