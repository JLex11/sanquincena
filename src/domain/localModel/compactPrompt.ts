import { parseCopAmount } from '../inbox/amounts'
import { classifyMessage } from '../inbox/classify'
import { foldMessage } from '../inbox/fold'
import { findTotal } from '../receipt/amounts'
import { classifyDocument } from '../receipt/classify'
import type { LocalModelTask } from './contract'

// Only a complete, trailing support sentence. Never strip an actual denial,
// contact details, a URL, the balance or a follow-up message.
const SUPPORT_FOOTER =
  /[.!]\s+si no (?:reconoces (?:este movimiento|esta operacion)|realizaste esta operacion),?\s+(?:avisanos|comunicate con nosotros|contactanos)[.!]?\s*$/

function compactInbox(text: string): string {
  const folded = foldMessage(text)
  const footer = SUPPORT_FOOTER.exec(folded)
  if (!footer) return text
  const end = footer.index + 1
  const message = folded.slice(0, end)
  if (!/(?:\$|\bcop)\s*\d/.test(message) || classifyMessage(message).kind !== 'transaction')
    return text
  return text.slice(0, end)
}

const SUBTOTAL = /^subt[o0]tal(?:\s*:)?(?:\s*\$)?\s*(\d{1,3}(?:[.,]\d{3}){1,3})$/i
const PRODUCT = /^([a-záéíóúüñ ]{1,64})\s+\$\s*(\d{1,3}(?:[.,]\d{3}){1,3})$/i
const MIN_ITEMS = 5
const RESERVED =
  /\b(?:total|subtotal|iva|impuesto|propina|descuento|saldo|efectivo|cambio|vueltas|pago|pagado|tarjeta|anulad[oa]|devolucion|reembolso|cliente|para|de|cuenta|usd|eur|no|importe|valor|transferencia|abono|monto|recibido|retiro|fecha|hora|venta|compra|ahorro|pagar|costo|envio|vendedor|credito|cuotas?|comision|reverso|rechazad[oa]|cancelad[oa]|pendiente|destino|origen|beneficiario|destinatario|remitente|cajero|comprador)\b/

function compactReceipt(text: string): string {
  const newline = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(newline)
  const end = lines.findIndex((line) => SUBTOTAL.test(line.trim()))
  if (end <= MIN_ITEMS) return text
  const total = findTotal(lines, text)
  if (!total || total.ambiguous || total.currency !== 'COP' || end >= total.lineIndex) return text
  if (classifyDocument(lines) === 'bank') return text

  // Drop the middle of a long, contiguous list only when its prices add
  // up to the printed subtotal. Keep examples at both ends for category cues.
  let start = end
  let sum = 0
  while (start > 1) {
    const row = PRODUCT.exec(lines[start - 1]!.trim())
    if (!row || RESERVED.test(foldMessage(row[1]!))) break
    const price = parseCopAmount(row[2]!)
    if (price === null) break
    sum += price
    start--
  }
  const subtotal = parseCopAmount(SUBTOTAL.exec(lines[end]!.trim())![1]!)
  if (end - start < MIN_ITEMS || sum !== subtotal) return text
  lines.splice(start + 1, end - start - 2)
  return lines.join(newline)
}

/** Reduce only the inference copy. Lexical checks, review and feedback use the full source. */
export function compactPrompt(task: LocalModelTask, prompt: string): string {
  if (task === 'CHAT' || !prompt.startsWith(`[${task}] `)) return prompt
  const split = prompt.indexOf('\n')
  if (split < 0) return prompt
  const text = prompt.slice(split + 1)
  const compact = task === 'INBOX' ? compactInbox(text) : compactReceipt(text)
  return compact.length < text.length ? prompt.slice(0, split + 1) + compact : prompt
}
