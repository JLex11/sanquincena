export interface FormatCopOptions {
  signed?: boolean
  compact?: boolean
}

export type SpanishDateStyle = 'short' | 'medium' | 'monthYear'

const MS_PER_DAY = 86_400_000
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

const SHORT_MONTHS_ES = [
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

const FULL_MONTHS_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function pad4(n: number): string {
  if (n < 10) return `000${n}`
  if (n < 100) return `00${n}`
  if (n < 1000) return `0${n}`
  return String(n)
}

function utcDateFromParts(year: number, month1to12: number, day: number): Date {
  const d = new Date(0)
  d.setUTCFullYear(year, month1to12 - 1, day)
  return d
}

function formatThousandsDigits(digits: string): string {
  if (digits.length <= 3) return digits
  // Manual grouping avoids a regex replace on every rendered amount.
  const firstGroup = digits.length % 3 || 3
  let out = digits.slice(0, firstGroup)
  for (let index = firstGroup; index < digits.length; index += 3) {
    out += `.${digits.slice(index, index + 3)}`
  }
  return out
}

export function formatCOP(amount: number, options?: FormatCopOptions): string {
  const finite = Number.isFinite(amount) ? amount : 0
  const rounded = Math.round(finite)
  const normalized = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded

  const sign = normalized < 0 ? '-' : options?.signed && normalized > 0 ? '+' : ''
  const abs = Math.abs(normalized)

  if (options?.compact) {
    if (abs >= 1_000_000_000) {
      const billions = (abs / 1_000_000_000).toFixed(1).replace(/\.0$/, '').replace('.', ',')
      return `${sign}$${billions}MM`
    }
    if (abs >= 1_000_000) {
      const millionsNum = Number((abs / 1_000_000).toFixed(1))
      if (millionsNum >= 1000) {
        return `${sign}$1MM`
      }
      const millions = millionsNum.toFixed(1).replace(/\.0$/, '').replace('.', ',')
      return `${sign}$${millions}M`
    }
    if (abs >= 1_000) {
      const thousands = Math.round(abs / 1_000)
      if (thousands >= 1_000) {
        return `${sign}$1M`
      }
      return `${sign}$${thousands}K`
    }
    return `${sign}$${abs}`
  }

  return `${sign}$${formatThousandsDigits(String(abs))}`
}

export function applyCopTextEdit(
  previousText: string,
  proposedText: string,
  maxDigits = 12,
): string {
  if (proposedText === '') return ''

  const safeMaxDigits = Math.max(1, Math.trunc(maxDigits))
  const prevDigits = previousText.replace(/\D/g, '')
  let nextDigits = proposedText.replace(/\D/g, '')

  // When backspacing immediately after a '.' separator, the native edit removes '.'
  // without removing a digit; drop the digit preceding that '.' so deletion never stalls.
  if (
    proposedText.length === previousText.length - 1 &&
    prevDigits.length > 0 &&
    nextDigits === prevDigits
  ) {
    let diffIdx = 0
    while (diffIdx < proposedText.length && previousText[diffIdx] === proposedText[diffIdx]) {
      diffIdx += 1
    }
    if (previousText[diffIdx] === '.') {
      const digitsBeforeDot = previousText.slice(0, diffIdx).replace(/\D/g, '').length
      if (digitsBeforeDot > 0) {
        nextDigits = prevDigits.slice(0, digitsBeforeDot - 1) + prevDigits.slice(digitsBeforeDot)
      }
    }
  }

  if (nextDigits === '') return ''

  const collapsed = nextDigits.replace(/^0+(?=\d)/, '')
  if (collapsed.length === 0) return ''

  if (prevDigits.length >= safeMaxDigits && collapsed.length > safeMaxDigits) {
    return previousText
  }

  const capped = collapsed.slice(0, safeMaxDigits)
  return formatThousandsDigits(capped)
}

export function parseCopDigits(formatted: string): number {
  const digits = formatted.replace(/\D/g, '')
  if (digits === '') return 0
  const parsed = Number.parseInt(digits, 10)
  return Number.isFinite(parsed) ? parsed : 0
}

export function daysInMonth(year: number, month1to12: number): number {
  if (!Number.isInteger(year) || year < 1 || year > 9999) {
    throw new RangeError(`Invalid year: ${year}`)
  }
  if (!Number.isInteger(month1to12) || month1to12 < 1 || month1to12 > 12) {
    throw new RangeError(`Invalid month (1-12): ${month1to12}`)
  }
  const d = new Date(0)
  d.setUTCFullYear(year, month1to12, 0)
  return d.getUTCDate()
}

function parseISOParts(dateISO: string): {
  year: number
  month: number
  day: number
} {
  const match = ISO_DATE_RE.exec(dateISO)
  if (!match) {
    throw new RangeError(`Invalid ISO date "${dateISO}". Expected YYYY-MM-DD.`)
  }
  const year = Number.parseInt(match[1], 10)
  const month = Number.parseInt(match[2], 10)
  const day = Number.parseInt(match[3], 10)

  if (month < 1 || month > 12) {
    throw new RangeError(`Invalid month in ISO date "${dateISO}".`)
  }
  const maxDay = daysInMonth(year, month)
  if (day < 1 || day > maxDay) {
    throw new RangeError(`Invalid day in ISO date "${dateISO}".`)
  }
  return { year, month, day }
}

export function todayISODate(now: Date = new Date()): string {
  if (Number.isNaN(now.getTime())) {
    throw new RangeError('Invalid Date passed to todayISODate.')
  }
  return `${pad4(now.getFullYear())}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
}

export function addDaysISO(dateISO: string, days: number): string {
  if (!Number.isFinite(days)) {
    throw new RangeError(`Invalid days delta: ${days}`)
  }
  const { year, month, day } = parseISOParts(dateISO)
  const d = utcDateFromParts(year, month, day + Math.trunc(days))
  return `${pad4(d.getUTCFullYear())}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`
}

export function daysBetweenISO(startISO: string, endISO: string): number {
  const start = parseISOParts(startISO)
  const end = parseISOParts(endISO)
  const startMs = utcDateFromParts(start.year, start.month, start.day).getTime()
  const endMs = utcDateFromParts(end.year, end.month, end.day).getTime()
  const diff = Math.round((endMs - startMs) / MS_PER_DAY)
  return Object.is(diff, -0) ? 0 : diff
}

export function clampDayOfMonth(year: number, month1to12: number, day: number): string {
  if (!Number.isFinite(day)) {
    throw new RangeError(`Invalid day: ${day}`)
  }
  const maxDay = daysInMonth(year, month1to12)
  const clamped = Math.min(Math.max(Math.trunc(day), 1), maxDay)
  return `${pad4(year)}-${pad2(month1to12)}-${pad2(clamped)}`
}

export function formatSpanishDate(dateISO: string, style: SpanishDateStyle = 'medium'): string {
  const { year, month, day } = parseISOParts(dateISO)
  if (style === 'short') {
    return `${pad2(day)} ${SHORT_MONTHS_ES[month - 1]}`
  }
  if (style === 'monthYear') {
    return `${FULL_MONTHS_ES[month - 1]} ${year}`
  }
  return `${day} ${SHORT_MONTHS_ES[month - 1]} ${year}`
}
/** Number of calendar days from a date up to the same date next year. */
export function daysInTwelveMonthHorizon(startDateISO: string): number {
  daysBetweenISO(startDateISO, startDateISO)
  const [year, month, day] = startDateISO.split('-').map(Number)
  const nextYear = clampDayOfMonth(year! + 1, month!, day!)
  return daysBetweenISO(startDateISO, nextYear)
}
