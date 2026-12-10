import { isMasked } from './spans'
import type { TextSpan } from './types'

export interface AmountToken {
  raw: string
  value: number
  span: TextSpan
  hasCurrency: boolean
}

export interface AmountSelection {
  token: AmountToken
  ambiguous: boolean
  hasAnchor: boolean
}

const AMOUNT_RE = /(?:(cop)\s?|(\$)\s?)?(\d[\d.,]*)/gi
const ANCHOR_RE =
  /\b(por|valor|monto|total|compraste|compra|pagaste|pago|enviaste|envio|recibiste|retiro|retiraste|abono|consignacion|transferencia|transferiste|nomina|salario|paid|payment)\b/g

/**
 * Parses a COP amount that may use either Colombian (1.234.567,89) or US
 * (1,234,567.89) separators. The chat parser assumes comma is always decimal,
 * which turns $30,000 into 30 and $1,750,000.00 into 2.
 */
export function parseCopAmount(raw: string): number | null {
  const stripped = raw
    .replace(/COP/gi, '')
    .replace(/\$/g, '')
    .replace(/\s+/g, '')
    .replace(/[^\d.,]/g, '')

  if (!/\d/.test(stripped)) return null

  const lastDot = stripped.lastIndexOf('.')
  const lastComma = stripped.lastIndexOf(',')
  let value: number

  if (lastDot >= 0 && lastComma >= 0) {
    const decimalSep = lastDot > lastComma ? '.' : ','
    const thousandsSep = decimalSep === '.' ? ',' : '.'
    const normalized = stripped.split(thousandsSep).join('').replace(decimalSep, '.')
    value = Number(normalized)
  } else {
    const sep = lastDot >= 0 ? '.' : lastComma >= 0 ? ',' : null
    if (sep === null) {
      value = Number(stripped)
    } else {
      const parts = stripped.split(sep)
      const allThousands = parts.length > 1 && parts.slice(1).every((part) => part.length === 3)
      if (allThousands) {
        value = Number(parts.join(''))
      } else if (parts.length === 2 && parts[1] !== undefined && parts[1].length <= 2) {
        value = Number(parts.join('.'))
      } else {
        value = Number(parts.join(''))
      }
    }
  }

  if (!Number.isFinite(value) || value <= 0) return null
  return Math.round(value)
}

export function findAmountTokens(text: string, masks: readonly TextSpan[]): AmountToken[] {
  const tokens: AmountToken[] = []

  for (const match of text.matchAll(AMOUNT_RE)) {
    const raw = match[3]
    if (raw === undefined) continue

    const start = (match.index ?? 0) + match[0].lastIndexOf(raw)
    const span: TextSpan = { start, end: start + raw.length }
    if (isMasked(span, masks)) continue

    const value = parseCopAmount(raw)
    if (value === null) continue

    tokens.push({
      raw,
      value,
      span,
      hasCurrency: match[1] !== undefined || match[2] !== undefined,
    })
  }

  return tokens
}

function anchorBefore(text: string, index: number): number | null {
  const windowStart = Math.max(0, index - 80)
  const window = text.slice(windowStart, index)
  let lastEnd: number | null = null
  for (const match of window.matchAll(ANCHOR_RE)) {
    lastEnd = windowStart + (match.index ?? 0) + match[0].length
  }
  return lastEnd
}

interface ScoredToken {
  token: AmountToken
  score: number
  strongAnchor: boolean
}

/**
 * Chooses the transaction amount. Currency-prefixed tokens win; bare numbers
 * need a nearby amount anchor and a plausible value. Dates, phones and account
 * numbers should already be masked by the caller.
 */
export function selectAmount(tokens: readonly AmountToken[], text: string): AmountSelection | null {
  const scored: ScoredToken[] = []

  for (const token of tokens) {
    const after = text.slice(token.span.end, token.span.end + 14)
    const before = text.slice(Math.max(0, token.span.start - 20), token.span.start)
    const followedByNonAmount = /^\s*(%|cuotas?|meses|dias?)\b/.test(after)
    const precededByNonAmount =
      /\b(calle|carrera|cl|kr|av|avenida|tel|cel|telefono|ref|aprob|autoriz)\s*$/.test(before)
    const looksLikeYear = !token.hasCurrency && token.value >= 1900 && token.value <= 2100
    const anchorEnd = anchorBefore(text, token.span.start)
    const distance = anchorEnd === null ? null : token.span.start - anchorEnd
    const strongAnchor = distance !== null && distance <= 24
    const tooSmallWithoutContext = !token.hasCurrency && !strongAnchor && token.value < 1000

    if (followedByNonAmount || precededByNonAmount || looksLikeYear || tooSmallWithoutContext) {
      continue
    }

    const proximity = distance === null ? 0 : Math.max(0, 2 - distance / 30)
    const score = (token.hasCurrency ? 4 : 0) + (strongAnchor ? 3 : 0) + proximity
    scored.push({ token, score, strongAnchor })
  }

  if (scored.length === 0) return null

  scored.sort(
    (left, right) => right.score - left.score || left.token.span.start - right.token.span.start,
  )
  const top = scored[0]
  if (top === undefined) return null

  const second = scored[1]
  const ambiguous =
    (!top.token.hasCurrency && !top.strongAnchor) ||
    (second !== undefined && second.score === top.score && second.token.value !== top.token.value)

  return { token: top.token, ambiguous, hasAnchor: top.strongAnchor }
}
