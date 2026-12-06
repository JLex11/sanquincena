import { foldLine } from './text'

export type DocumentClass = 'receipt' | 'bank' | 'unknown'

const RECEIPT_SIGNALS: ReadonlyArray<{ match: RegExp; score: number }> = [
  { match: /\bfactura\b/, score: 2 },
  { match: /\bnit\b/, score: 2 },
  { match: /\bcufe\b/, score: 2 },
  { match: /\b(resolucion|dian)\b/, score: 1 },
  { match: /\biva\b/, score: 1 },
  { match: /\bsubtotal\b/, score: 1 },
  { match: /\btotal\b/, score: 1 },
  { match: /\b(vendedor|caja|cajero)\b/, score: 1 },
  { match: /\bpropina\b/, score: 1 },
  { match: /\b(factura\s+electronica|documento\s+equivalente)\b/, score: 1 },
]

const BANK_SIGNALS: ReadonlyArray<{ match: RegExp; score: number }> = [
  { match: /\b(bancolombia|nequi|daviplata|davivienda|bbva|banco\s+de\s+bogota)\b/, score: 2 },
  { match: /\b(enviaste|enviaste\s+un\s+pago|transferiste)\b/, score: 2 },
  { match: /\b(recibiste|recibiste\s+un\s+pago|te\s+consignaron)\b/, score: 2 },
  { match: /\b(transferencia|transaccion)\b/, score: 1 },
  { match: /\b(comprobante\s+de\s+pago|comprobante\s+de\s+transferencia)\b/, score: 2 },
  { match: /\b(cuenta\s+(?:de\s+ahorros|de\s+corriente|ahorros)|saldo\s+disponible)\b/, score: 1 },
  { match: /\b(te\s+(?:envio|enviamos|transfirio)|transacciones)\b/, score: 2 },
  { match: /\b(destino|origen|llave|bre-b)\b/, score: 1 },
  { match: /\b(codigo\s+de\s+transaccion|numero\s+de\s+aprobacion)\b/, score: 1 },
  { match: /\b(envio\s+realizado|enviado\s+a|transferencia\s+exitosa|pago\s+exitoso)\b/, score: 2 },
  {
    match: /\b(valor\s+(?:de\s+la\s+transferencia|del\s+pago)|producto\s+(?:destino|origen))\b/,
    score: 2,
  },
  { match: /\b(a\s+quien\s+le\s+llego\s+la\s+plata|de\s+donde\s+salio\s+la\s+plata)\b/, score: 2 },
  { match: /\b(detalle\s+del\s+movimiento|numero\s+nequi)\b/, score: 1 },
]

function score(text: string, signals: ReadonlyArray<{ match: RegExp; score: number }>): number {
  return signals.reduce((total, signal) => total + (signal.match.test(text) ? signal.score : 0), 0)
}

/**
 * Decides whether OCR text looks like a purchase receipt, a bank transfer
 * screenshot, or neither. Bank wins ties so a bank receipt never becomes a
 * silent purchase.
 */
export function classifyDocument(lines: readonly string[], foldedText?: string): DocumentClass {
  const folded = foldedText ?? foldLine(lines.join('\n'))
  const receipt = score(folded, RECEIPT_SIGNALS)
  const bank = score(folded, BANK_SIGNALS)

  if (bank >= 2 && bank >= receipt) return 'bank'
  if (receipt >= 2) return 'receipt'
  return 'unknown'
}
