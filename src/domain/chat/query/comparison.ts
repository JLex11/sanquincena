import {
  addDaysISO,
  clampDayOfMonth,
  daysBetweenISO,
  daysInMonth,
  formatSpanishDate,
} from '../../format'
import type { QueryPeriod } from './types'

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

interface ISODateParts {
  year: number
  month: number
  day: number
}

function parseISODate(dateISO: string): ISODateParts | null {
  if (typeof dateISO !== 'string') return null
  const match = ISO_DATE_RE.exec(dateISO)
  if (!match) return null

  const year = Number.parseInt(match[1] ?? '', 10)
  const month = Number.parseInt(match[2] ?? '', 10)
  const day = Number.parseInt(match[3] ?? '', 10)
  if (!Number.isInteger(year) || year < 1 || year > 9999) return null
  if (!Number.isInteger(month) || month < 1 || month > 12) return null

  try {
    if (!Number.isInteger(day) || day < 1 || day > daysInMonth(year, month)) return null
  } catch {
    return null
  }
  return { year, month, day }
}

function makeISO(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || year < 1 || year > 9999) return null
  if (!Number.isInteger(month) || month < 1 || month > 12) return null
  try {
    return clampDayOfMonth(year, month, day)
  } catch {
    return null
  }
}

function shiftMonth(dateISO: string, delta: number): string | null {
  const parts = parseISODate(dateISO)
  if (!parts) return null
  const index = parts.year * 12 + (parts.month - 1) + delta
  const year = Math.floor(index / 12)
  const month = (index % 12) + 1
  return makeISO(year, month, parts.day)
}

function shiftYear(dateISO: string, delta: number): string | null {
  const parts = parseISODate(dateISO)
  if (!parts) return null
  return makeISO(parts.year + delta, parts.month, parts.day)
}

function endOfMonthISO(dateISO: string): string | null {
  const parts = parseISODate(dateISO)
  if (!parts) return null
  return makeISO(parts.year, parts.month, daysInMonth(parts.year, parts.month))
}

function shortMonthName(dateISO: string): string {
  return (formatSpanishDate(dateISO, 'short').split(' ')[1] ?? '').toLowerCase()
}

function fullMonthName(dateISO: string): string {
  return formatSpanishDate(dateISO, 'monthYear').split(' ')[0] ?? ''
}

function buildPreviousPeriod(
  startISO: string | null,
  endISO: string | null,
  todayISO: string,
): QueryPeriod | null {
  if (startISO === null || endISO === null) return null
  if (!parseISODate(startISO) || !parseISODate(endISO)) return null
  if (startISO > endISO) return null
  return {
    id: 'custom',
    startISO,
    endISO,
    label: rangeLabel(startISO, endISO, todayISO),
    direction: 'past',
  }
}

/**
 * Human label for a date range. A complete calendar month becomes its Spanish
 * month name; anything else uses a compact "1–4 nov" / "1 nov – 5 dic" form.
 */
export function rangeLabel(startISO: string, endISO: string, todayISO: string): string {
  const start = parseISODate(startISO)
  const end = parseISODate(endISO)
  const today = parseISODate(todayISO)
  if (!start || !end || !today) return ''
  if (startISO > endISO) return ''

  if (start.year === end.year && start.month === end.month) {
    const maxDay = daysInMonth(start.year, start.month)
    if (start.day === 1 && end.day === maxDay) {
      const monthName = fullMonthName(startISO)
      return start.year === today.year ? monthName : `${monthName} ${start.year}`
    }
    const days = start.day === end.day ? `${start.day}` : `${start.day}–${end.day}`
    const base = `${days} ${shortMonthName(startISO)}`
    return start.year === today.year ? base : `${base} ${start.year}`
  }

  const crossesYear = start.year !== end.year
  const showStartYear = crossesYear || start.year !== today.year
  const showEndYear = crossesYear || end.year !== today.year
  const left = `${start.day} ${shortMonthName(startISO)}${showStartYear ? ` ${start.year}` : ''}`
  const right = `${end.day} ${shortMonthName(endISO)}${showEndYear ? ` ${end.year}` : ''}`
  return `${left} – ${right}`
}

/** The comparable period immediately before the given one, or null when unknown. */
export function previousPeriodFor(period: QueryPeriod, todayISO: string): QueryPeriod | null {
  const start = parseISODate(period.startISO)
  const end = parseISODate(period.endISO)
  if (!start || !end || !parseISODate(todayISO)) return null
  if (period.startISO > period.endISO) return null
  if (period.id === 'all_time') return null

  let startISO: string | null
  let endISO: string | null

  switch (period.id) {
    case 'this_month':
      startISO = shiftMonth(period.startISO, -1)
      endISO = shiftMonth(period.endISO, -1)
      break
    case 'last_month': {
      const previousStart = shiftMonth(period.startISO, -1)
      startISO = previousStart === null ? null : `${previousStart.slice(0, 7)}-01`
      endISO = previousStart === null ? null : endOfMonthISO(previousStart)
      break
    }
    case 'this_week':
    case 'last_week':
      startISO = addDaysISO(period.startISO, -7)
      endISO = addDaysISO(period.endISO, -7)
      break
    case 'today':
    case 'yesterday':
      startISO = addDaysISO(period.startISO, -1)
      endISO = addDaysISO(period.endISO, -1)
      break
    case 'this_year':
    case 'last_year':
      startISO = shiftYear(period.startISO, -1)
      endISO = shiftYear(period.endISO, -1)
      break
    case 'this_semimonth':
    case 'last_semimonth': {
      // Mirror the adjacent half-month: 1-15 <-> previous 16-end and back.
      if (start.day === 1) {
        const previousStart = shiftMonth(period.startISO, -1)
        startISO = previousStart === null ? null : previousStart.slice(0, 7) + '-16'
        endISO = previousStart === null ? null : endOfMonthISO(previousStart)
      } else {
        startISO = period.startISO.slice(0, 7) + '-01'
        endISO = period.startISO.slice(0, 7) + '-15'
      }
      break
    }
    case 'month_before_last': {
      const previousStart = shiftMonth(period.startISO, -1)
      startISO = previousStart === null ? null : previousStart.slice(0, 7) + '-01'
      endISO = previousStart === null ? null : endOfMonthISO(previousStart)
      break
    }
    case 'weekend':
    case 'last_weekend':
      startISO = addDaysISO(period.startISO, -7)
      endISO = addDaysISO(period.endISO, -7)
      break
    case 'next_month': {
      const previousStart = shiftMonth(period.startISO, -1)
      startISO = previousStart === null ? null : previousStart.slice(0, 7) + '-01'
      endISO = previousStart === null ? null : endOfMonthISO(previousStart)
      break
    }
    case 'next_week':
      startISO = addDaysISO(period.startISO, -7)
      endISO = addDaysISO(period.endISO, -7)
      break
    default: {
      // Custom, next_7_days, next_30_days and any future window: mirror the
      // same length right before the range starts.
      const length = daysBetweenISO(period.startISO, period.endISO) + 1
      endISO = addDaysISO(period.startISO, -1)
      startISO = addDaysISO(period.startISO, -length)
      break
    }
  }

  return buildPreviousPeriod(startISO, endISO, todayISO)
}

/** The same calendar range one year earlier, clamping leap days and month ends. */
export function samePeriodLastYearPeriod(period: QueryPeriod): QueryPeriod | null {
  if (!parseISODate(period.startISO) || !parseISODate(period.endISO)) return null
  if (period.startISO > period.endISO) return null

  const startISO = shiftYear(period.startISO, -1)
  const endISO = shiftYear(period.endISO, -1)
  if (startISO === null || endISO === null) return null
  if (startISO > endISO) return null

  // Reference one year ahead of the shifted range, so the label always carries
  // the earlier year instead of looking like the current one.
  const referenceISO = shiftYear(startISO, 1) ?? endISO
  return {
    id: 'custom',
    startISO,
    endISO,
    label: rangeLabel(startISO, endISO, referenceISO),
    direction: 'past',
  }
}

export function comparisonPeriodFor(
  period: QueryPeriod,
  todayISO: string,
  mode: 'previous_period' | 'same_period_last_year',
): QueryPeriod | null {
  if (mode === 'same_period_last_year') {
    const previous = samePeriodLastYearPeriod(period)
    if (previous === null) return null
    return { ...previous, label: rangeLabel(previous.startISO, previous.endISO, todayISO) }
  }
  return previousPeriodFor(period, todayISO)
}
