import { parseCopAmount } from '../inbox/amounts'
import { foldLine } from './text'

const STATEMENT_HEADER_RE =
  /\b(resumen|estado\s+de\s+cuenta|extracto|transacci[oó]n(?:es)?|movimientos?)\b/i
const COMPACT_STATEMENT_HEADER_RE =
  /(resumen|estadodecuenta|extracto|transacci[oó]n(?:es)?|movimientos?)/i
const RECEIPT_STRONG_RE =
  /\b(nit|cufe|subtotal|iva|propina|resolucion|dian|documento\s+equivalente|caja|vendedor|cliente|mesa|orden|ticket|recibo)\b/i
const RECEIPT_WEAK_RE = /\bfactura\b/i
const MOVEMENT_VERB_RE =
  /\b(compra|compraste|pago|pagaste|enviaste|transferiste|envio|transferencia|recibiste|retiro|retiraste|abono|consignacion|consumo|transaccion)\b/i
const EXCLUDED_AMOUNT_LABEL_RE =
  /\b(saldo|disponible|cupo|balance|costo|comision|iva|impuesto|propina|total|subtotal|descuento|ahorro)\b/i
const NON_AMOUNT_LABEL_RE =
  /\b(numero|cuenta|nit|telefono|cel|tel|referencia|ref|identificacion|documento|comprobante|autorizacion|aprobacion)\b/i
const DATE_FRAGMENT_RE = /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/g
const DATE_GLOBAL_RE = /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/g
const METADATA_DATE_RE =
  /\b(check[- ]?in|check[- ]?out|vence|vencimiento|vigencia|periodo|limite|fecha\s+de\s+pago|proximo\s+pago)\b/i
const SINGLE_MOVEMENT_AMOUNT_RE =
  /\b(valor\s+(?:enviado|del\s+pago|de\s+la\s+transferencia)|monto\s+(?:enviado|debitado|transferido)|valor\s+debitado|total\s+a\s+pagar)\b/i
const AMOUNT_TOKEN_RE = /(?:(?:cop|\$)\s*)?(\d[\d.,]*)/gi

function amountsInLine(line: string): number[] {
  if (NON_AMOUNT_LABEL_RE.test(line) || EXCLUDED_AMOUNT_LABEL_RE.test(line)) return []
  const withoutDates = line.replace(DATE_FRAGMENT_RE, ' ')
  const values: number[] = []
  for (const match of withoutDates.matchAll(AMOUNT_TOKEN_RE)) {
    const raw = match[1]
    if (raw === undefined) continue
    // A lone four-digit token is almost always a year, not a COP amount.
    if (/^\d{4}$/.test(raw)) continue
    const value = parseCopAmount(raw)
    if (value !== null && value >= 1000) values.push(value)
  }
  return values
}

/**
 * Statement screenshots (bank activity lists, monthly summaries) contain many
 * movements. Registering one guessed amount from them creates a phantom
 * movement, so they are detected before the single-receipt parser runs.
 */
export function looksLikeTransactionList(lines: readonly string[], foldedText?: string): boolean {
  const folded = foldedText ?? foldLine(lines.join('\n'))
  const head = lines.slice(0, 6).join('\n')
  const compactHead = head.replace(/\s+/g, '')
  const statementHeader =
    STATEMENT_HEADER_RE.test(head) || COMPACT_STATEMENT_HEADER_RE.test(compactHead)

  // Strong receipt structure (NIT, IVA, caja…) wins even if the OCR picked a
  // «Resumen» label. «Factura» alone is weak: a bank list can say «Pago factura EPM».
  if (RECEIPT_STRONG_RE.test(folded)) return false
  if (RECEIPT_WEAK_RE.test(folded) && !statementHeader) return false

  const dates = new Set<string>()
  let amountLines = 0
  let standaloneAmountLines = 0
  let movementLines = 0

  for (const line of lines) {
    const amounts = amountsInLine(line)
    if (amounts.length > 0) {
      amountLines += 1
      if (!SINGLE_MOVEMENT_AMOUNT_RE.test(line)) standaloneAmountLines += 1
      if (MOVEMENT_VERB_RE.test(line)) movementLines += 1
    }
    if (METADATA_DATE_RE.test(line)) continue
    for (const match of line.matchAll(DATE_GLOBAL_RE)) {
      dates.add(match[0])
    }
  }

  if (movementLines >= 2 && (statementHeader || dates.size >= 2)) return true
  if (statementHeader && standaloneAmountLines >= 2) return true
  if (dates.size >= 2 && amountLines >= 2) return true
  return false
}
