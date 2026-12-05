import { parseDates } from '../chat/dates'
import { daysInMonth } from '../format'
import type { TextSpan } from './types'

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const TIME_RE = /\b([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?\b/g

export interface DateExtraction {
  dateISO: string
  source: 'message' | 'received'
  span?: TextSpan
  masks: TextSpan[]
}

export function isValidISODate(value: string): boolean {
  const match = ISO_DATE_RE.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false
  if (month < 1 || month > 12 || day < 1) return false
  return day <= daysInMonth(year, month)
}

function timeMasks(text: string): TextSpan[] {
  const masks: TextSpan[] = []
  for (const match of text.matchAll(TIME_RE)) {
    const start = match.index ?? 0
    masks.push({ start, end: start + match[0].length })
  }
  return masks
}

/**
 * Reuses the chat date parser on the folded original text. It works here only
 * because the fold preserves / and -, unlike chat/normalize.ts.
 */
export function extractMessageDate(text: string, fallbackISO: string): DateExtraction {
  const masks = timeMasks(text)
  const exact = parseDates(text, fallbackISO).filter((date) => date.precision === 'exact')
  const chosen = exact[0]

  if (chosen && isValidISODate(chosen.dateISO)) {
    const span: TextSpan = { start: chosen.start, end: chosen.end }
    return {
      dateISO: chosen.dateISO,
      source: 'message',
      span,
      masks: [...masks, span],
    }
  }

  return {
    dateISO: isValidISODate(fallbackISO) ? fallbackISO : '1970-01-01',
    source: 'received',
    masks,
  }
}
