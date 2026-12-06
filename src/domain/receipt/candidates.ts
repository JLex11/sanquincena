import { extractLineAmounts } from './amounts'

export interface AmountCandidate {
  value: number
  /** Line label such as "TOTAL NETO"; empty when the line has no label. */
  label: string
  /** Higher is more likely to be the amount that was actually paid. */
  score: number
}

/** Header and metadata lines whose numbers are identifiers, not money. */
const IDENTIFIER_LINE =
  /\b(factura|nit|tel[eé]fono|tel|cel(?:ular)?|c[eé]dula|documento|autorizaci[oó]n|aprobaci[oó]n|referencia|cuenta|caja|vendedor|cajero|fecha|hora|vence|vencimiento|plazo|resoluci[oó]n|cufe|terminal|pos)\b/i

const DATE_OR_TIME = /\b(?:\d{1,4}[/-]\d{1,2}[/-]\d{1,4}|\d{1,2}:\d{2}(?::\d{2})?)\b/g

/** Item codes and references, e.g. "ML17-110/70-IZ-S-S99/I". */
const CODE_ONLY_LINE = /^[\sA-Z0-9][A-Z0-9/<>._+-]*\s*$/

const MONEY_LABEL =
  /\b(total(?:\s+neto)?|valor\s+(?:neto|bruto)|subtotal|impuesto|iva|descuento|propina|monto|importe|a\s+pagar|precio|base)\b/i
const STRONG_TOTAL =
  /\b(total(?:\s+neto)?|valor\s+neto|valor\s+a\s+pagar|a\s+pagar|monto|importe)\b/i
const SECONDARY_TOTAL = /\b(valor\s+bruto|subtotal|impuesto|iva|descuento|propina|base)\b/i

function labelFor(line: string, amountIndex: number): string {
  return line
    .slice(0, amountIndex)
    .replace(/[.:\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24)
}

function scoreFor(label: string, amountCount: number, hasCurrency: boolean): number {
  // "I.V.A" and "T.O.T.A.L" arrive with dots between letters; strip them so
  // the same labels match on every receipt format.
  const folded = label.replace(/\./g, '')
  let score = 0
  if (STRONG_TOTAL.test(folded)) score += 4
  else if (SECONDARY_TOTAL.test(folded)) score += 2
  else if (label !== '') score += 1
  if (/^total\b/i.test(folded)) score += 0.2
  if (hasCurrency) score += 1
  if (amountCount === 1) score += 0.5
  return score
}

/**
 * Distinct monetary amounts found in the OCR text, best candidates first.
 * Tapping one fills the amount field; nothing is selected automatically.
 */
export function amountCandidates(
  text: string | undefined,
  options?: { limit?: number },
): AmountCandidate[] {
  if (text === undefined || text.trim() === '') return []
  const limit = Math.max(1, options?.limit ?? 5)
  const byValue = new Map<number, AmountCandidate>()

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+/g, ' ').trim()
    if (line === '') continue
    if (IDENTIFIER_LINE.test(line)) continue
    if (CODE_ONLY_LINE.test(line)) continue

    const withoutDates = line.replace(DATE_OR_TIME, ' ')
    const amounts = extractLineAmounts(withoutDates)
    // A row with two or more numbers is a table row, not one price. This also
    // drops the item list ("1UND 241,300 G 241,300") and tax summaries.
    if (amounts.length !== 1) continue

    const amount = amounts[0]
    if (amount === undefined) continue
    if (amount.value < 1000) continue
    // A lone year is never a COP amount.
    if (amount.value >= 1900 && amount.value <= 2100) continue
    if (amount.raw.replace(/\D/g, '').length >= 12) continue

    const label = labelFor(withoutDates, amount.index)
    const score = scoreFor(label, amounts.length, amount.hasCurrency)
    const existing = byValue.get(amount.value)
    if (
      existing === undefined ||
      score > existing.score ||
      (score === existing.score && label.length > existing.label.length)
    ) {
      byValue.set(amount.value, { value: amount.value, label, score })
    }
  }

  let candidates = [...byValue.values()]
  // When several labelled amounts exist, the unlabelled item prices are noise.
  const labelled = candidates.filter((candidate) =>
    MONEY_LABEL.test(candidate.label.replace(/\./g, '')),
  )
  if (labelled.length >= 2) candidates = labelled

  candidates.sort((left, right) => right.score - left.score || right.value - left.value)
  return candidates.slice(0, limit)
}
