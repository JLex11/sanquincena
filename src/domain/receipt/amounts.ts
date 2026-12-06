import { parseCopAmount } from '../inbox/amounts'
import { foldLine, repairNumericOcr } from './text'
import type { ReceiptCurrency } from './types'

export interface LineAmount {
  value: number
  raw: string
  hasCurrency: boolean
  index: number
}

export interface TotalSelection {
  value: number
  lineIndex: number
  hasCurrency: boolean
  label: string
  ambiguous: boolean
  currency: ReceiptCurrency
}

const EXCLUDED_TOTAL_LABELS =
  /\b(subt[o0]tal|t[o0]tal\s+(?:iva|impuesto|impuestos|base|descuento|ahorro|exento|gravado|items|art[ií]culos|unidades|peso|kilos?|propina|efectivo|tarjeta|cambio|recibido))\b/

const TOTAL_LABELS: ReadonlyArray<{ match: RegExp; score: number; label: string }> = [
  // «TOTAL NETO» / «NETO A PAGAR» are the amount actually charged. They must
  // outrank a bare «TOTAL», which many receipts also use for tax tables
  // ("TOTAL BASE IVA INC") and for the gross amount before discounts.
  {
    match: /\bt[o0]tal\s+net[o0]\b|\bnet[o0]\s+(?:a\s+pagar|t[o0]tal)\b/,
    score: 8,
    label: 'total neto',
  },
  { match: /\b(v[ae]lor\s+net[o0]|v[ae]lor\s+a\s+pagar)\b/, score: 6, label: 'valor neto' },
  { match: /\bt[o0]tal\s+a\s+pagar\b|\bgran\s+t[o0]tal\b/, score: 6, label: 'total a pagar' },
  {
    match: /\b(v[ae]lor\s+t[o0]tal|m[o0]nt[o0]\s+t[o0]tal|imp[o0]rte\s+t[o0]tal)\b/,
    score: 5,
    label: 'valor total',
  },
  {
    match: /\bt[o0]tal\s+pagado\b|\bt[o0]tal\s+c[o0]mpra\b|\bt[o0]tal\s+venta\b/,
    score: 5,
    label: 'total',
  },
  { match: /\bt[o0]tal\b/, score: 4, label: 'total' },
]

const FALLBACK_EXCLUDED =
  /\b(subtotal|iva|impuesto|base|descuento|propina|cambio|efectivo|recibido|ahorro|exento|gravado|bruto|nit|tel|c[eé]l|telefono|fecha|hora|cuenta|tarjeta|aprob|autoriz|documento|factura|resoluci[oó]n|cufe|caja|vendedor|cliente|direcci[oó]n|items?|cantidad|unidades?|galones?|litros?|kilos?|peso|valor\s+unitario|vr\s+unitario)\b/i

function normalizeAmountSeparators(raw: string): string {
  let value = raw
  if (/^\d{1,3}(?:\.\d{3})+\.\d{2}$/.test(value)) {
    value = value.replace(/\.(?=\d{2}$)/, ',')
  } else if (/^\d{1,3}(?:,\d{3})+,\d{2}$/.test(value)) {
    value = value.replace(/,(?=\d{2}$)/, '.')
  }
  return value
}

export function extractLineAmounts(line: string): LineAmount[] {
  const repaired = repairNumericOcr(line)
  const amounts: LineAmount[] = []

  for (const match of repaired.matchAll(/(\d[\d.,]*)/g)) {
    const rawInMatch = match[1]
    if (rawInMatch === undefined) continue
    const raw = normalizeAmountSeparators(rawInMatch.replace(/[.,]+$/, ''))
    if (!/\d/.test(raw)) continue

    const start = match.index ?? 0
    const end = start + match[0].length
    const after = repaired.slice(end, end + 4)
    if (/^\s*(%|cuotas?|meses|d[ií]as?)\b/i.test(after)) continue

    const before = repaired.slice(Math.max(0, start - 8), start)
    const hasCurrency = /\$|\b(?:cop|usd|eur|col\$)\b/i.test(before) || /\$/.test(line)

    const value = parseCopAmount(raw)
    if (value === null) continue
    amounts.push({ value, raw, hasCurrency, index: start })
  }

  return amounts
}

export function findCurrency(text: string, foldedText?: string): ReceiptCurrency {
  const folded = foldedText ?? foldLine(text)
  if (/\busd\b|\bus\$|usd\s*\d|\$\s*usd/.test(folded)) return 'USD'
  if (/\beur\b|€/.test(folded)) return 'EUR'
  return 'COP'
}

function labelScore(folded: string): { score: number; label: string } | null {
  if (EXCLUDED_TOTAL_LABELS.test(folded)) return null
  for (const candidate of TOTAL_LABELS) {
    if (candidate.match.test(folded)) return { score: candidate.score, label: candidate.label }
  }
  return null
}

function isAmountOnly(line: string): boolean {
  const repaired = repairNumericOcr(line).trim()
  return /^[\s$]*(?:cop|usd|col\$)?\s*[\d.,]+[\s$]*$/i.test(repaired)
}

function plausible(value: number, labeled: boolean): boolean {
  if (value < (labeled ? 1 : 500)) return false
  if (value > 100_000_000) return false
  if (!labeled && value >= 1900 && value <= 2100) return false
  return true
}

export function findTotal(
  lines: readonly string[],
  text: string,
  foldedText?: string,
  foldedLines?: readonly string[],
): TotalSelection | null {
  const currency = findCurrency(text, foldedText)
  const candidates: Array<TotalSelection & { score: number }> = []

  lines.forEach((line, index) => {
    const folded = foldedLines?.[index] ?? foldLine(line)
    const label = labelScore(folded)
    if (label === null) return

    let amounts = extractLineAmounts(line)
    if (amounts.length === 0 && index + 1 < lines.length && isAmountOnly(lines[index + 1] ?? '')) {
      amounts = extractLineAmounts(lines[index + 1] ?? '')
    }
    if (amounts.length === 0 && index > 0 && isAmountOnly(lines[index - 1] ?? '')) {
      amounts = extractLineAmounts(lines[index - 1] ?? '')
    }
    // Tax/detail rows such as "TOTAL 214.370,00 40.730,00" are table rows,
    // not a single total. They used to win because they sit at the bottom.
    if (amounts.length > 1) return

    for (const amount of amounts) {
      if (!plausible(amount.value, true)) continue
      const bottomBonus = lines.length > 1 ? (index / (lines.length - 1)) * 0.8 : 0
      candidates.push({
        value: amount.value,
        lineIndex: index,
        hasCurrency: amount.hasCurrency,
        label: label.label,
        ambiguous: false,
        currency,
        score: label.score + (amount.hasCurrency ? 0.5 : 0) + bottomBonus,
      })
    }
  })

  if (candidates.length === 0) return findFallbackTotal(lines, currency, foldedLines)

  // Several lines that repeat the same value (net total, net value, card
  // charge) are strong evidence that it is the amount actually paid.
  const occurrences = new Map<number, number>()
  for (const candidate of candidates) {
    occurrences.set(candidate.value, (occurrences.get(candidate.value) ?? 0) + 1)
  }
  for (const candidate of candidates) {
    const repeats = (occurrences.get(candidate.value) ?? 1) - 1
    candidate.score += Math.min(0.9, repeats * 0.3)
  }

  candidates.sort((left, right) => right.score - left.score)
  const top = candidates[0]
  if (top === undefined) return null
  const second = candidates[1]
  const ambiguous =
    second !== undefined && second.value !== top.value && Math.abs(second.score - top.score) < 0.6

  const { score: _score, ...selection } = top
  return { ...selection, ambiguous }
}

function findFallbackTotal(
  lines: readonly string[],
  currency: ReceiptCurrency,
  foldedLines?: readonly string[],
): TotalSelection | null {
  const candidates: Array<{ value: number; lineIndex: number; hasCurrency: boolean }> = []

  lines.forEach((line, index) => {
    if (FALLBACK_EXCLUDED.test(foldedLines?.[index] ?? foldLine(line))) return
    for (const amount of extractLineAmounts(line)) {
      if (!plausible(amount.value, false)) continue
      candidates.push({ value: amount.value, lineIndex: index, hasCurrency: amount.hasCurrency })
    }
  })

  candidates.sort((left, right) => right.value - left.value)
  const chosen = candidates[0]
  if (chosen === undefined) return null
  return {
    value: chosen.value,
    lineIndex: chosen.lineIndex,
    hasCurrency: chosen.hasCurrency,
    label: 'sin etiqueta',
    ambiguous: true,
    currency,
  }
}
