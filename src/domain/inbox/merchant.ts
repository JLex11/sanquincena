import { spanForMatch } from './spans'
import type { TextSpan, TransactionType } from './types'

export interface MerchantExtraction {
  merchant?: string
  concept?: string
  payer?: string
  location?: string
  span?: TextSpan
}

// "El" and "del" also belong to names such as Café El Triángulo and María del Pilar.
const PURCHASE_RE =
  /\b(?:en|at)\s+([^\n]+?)(?=\s+con\s+|\s+using\s+|\s+with\s+|\s+el\s+(?:\d|dia\b|pasado\b|lunes|martes|miercoles|jueves|viernes|sabado|domingo)|\s+por\b|\s+ref\b|\s+saldo\b|\s+cupo\b|[.,;]|$)/i
const INCOME_RE = /\brecibiste un pago de\s+(.+?)\s+de\s+(.+?)\s+por\b/i
const INCOME_FALLBACK_RE =
  /\brecibiste .*?\bde\s+(?!(?:cop\s*)?[$\d])(.+?)(?=\s+por\b|\s+(?:el|del)\s+(?:\d|dia\b|pasado\b|lunes|martes|miercoles|jueves|viernes|sabado|domingo)|\s+(?:en|a) tu cuenta\b|\s+(?:desde|de) (?:la )?(?:cuenta|cta)\b|\s+\d{1,2}[/-]|[.,;]|$)/i
const WITHDRAWAL_RE = /\bcorresponsal\s+(.+?)(?=\s+en\s+[a-z]+\s*,|\s+el\s+|[.,;]|$)/i
const TRANSFER_DESTINATION_RES = [
  /^\s*enviado a\s*\n\s*([^\n]+)/im,
  /^\s*producto destino\s*\n\s*([^\n]+)/im,
  /^\s*para\s*\n\s*([^\n]+)/im,
] as const

// Keep the destination span separate from dates, account numbers and bank footers.
const INLINE_DESTINATION =
  /\b(?:enviaste|transferiste|transferencia exitosa por)[ \t]+(?:cop[ \t]*)?\$?[ \t]*\d[\d.,]*[ \t]+(?:desde tu (?:cuenta|cta) [*x]*\d{4,16}[ \t]+)?(?:a|hacia)[ \t]+([a-z][a-z'’ \t-]{1,79}?)(?=[.,;\r\n]|[ \t]+(?:el \d|a las |desde |saldo\b|ref\b|si no\b)|$)/g
const ACCOUNT_DESTINATION =
  /^(?:(?:la|tu|una|su|el) )?(?:cuenta|cta|celular|numero|llave|tarjeta|las)\b/

function clean(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  const cleaned = value
    .replace(/\b(?:dlo|payu|merpag|sq|k)\s*[*]/gi, '')
    .replace(/[\x23*]\s*\d{4,}/g, '')
    .replace(/\s+(?:COP|\$)\s*[\d.,]+.*$/i, '')
    .replace(/^(?:COP|\$)\s*[\d.,]+.*$/i, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,;:-]+|[\s.,;:-]+$/g, '')
    .trim()
  if (cleaned === '' || /^\d+$/.test(cleaned)) return undefined
  if (!/[a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]/.test(cleaned)) return undefined
  // Masked counterparties often read O as zero: «EX0***» means «EXO***».
  return cleaned.includes('*') ? cleaned.replace(/(?<=[A-Z*])0(?=[A-Z*])/g, 'O') : cleaned
}

/**
 * Extracts the party that gives the movement its title: the merchant for a
 * purchase, the payer for income, the branch for a withdrawal. The folded text
 * supplies spans; the original body supplies the casing the bank used.
 */
export function extractMerchant(
  original: string,
  folded: string,
  type: TransactionType,
): MerchantExtraction {
  if (type === 'purchase' || type === 'refund') {
    const match = PURCHASE_RE.exec(folded)
    if (match?.[1]) {
      const span = spanForMatch(match, match[1])
      const merchant = clean(original.slice(span.start, span.end))
      if (merchant) return { merchant, span }
    }
    return {}
  }

  if (type === 'income' || type === 'transfer_in') {
    const match = INCOME_RE.exec(folded)
    if (match?.[1] && match[2]) {
      const conceptSpan = spanForMatch(match, match[1])
      const payerSpan = spanForMatch(match, match[2])
      const concept = clean(original.slice(conceptSpan.start, conceptSpan.end))
      const payer = ACCOUNT_DESTINATION.test(match[2])
        ? undefined
        : clean(original.slice(payerSpan.start, payerSpan.end))
      return {
        ...(concept ? { concept } : {}),
        ...(payer ? { payer: payer, span: payerSpan } : {}),
      }
    }

    const fallback = INCOME_FALLBACK_RE.exec(folded)
    if (fallback?.[1] && !ACCOUNT_DESTINATION.test(fallback[1])) {
      const span = spanForMatch(fallback, fallback[1])
      const payer = clean(original.slice(span.start, span.end))
      if (payer) return { payer, span }
    }
    return {}
  }

  if (type === 'transfer_out') {
    for (const pattern of TRANSFER_DESTINATION_RES) {
      const match = pattern.exec(original)
      if (match?.[1]) {
        const span = spanForMatch(match, match[1])
        const merchant = clean(original.slice(span.start, span.end))
        if (merchant) return { merchant, span }
      }
    }
    const matches = [...folded.matchAll(INLINE_DESTINATION)]
    const match = matches[0]
    if (matches.length === 1 && match?.[1] && !ACCOUNT_DESTINATION.test(match[1])) {
      const end = match.index + match[0].length
      const span = { start: end - match[1].length, end }
      const merchant = clean(original.slice(span.start, span.end))
      if (merchant) return { merchant, span }
    }
    return {}
  }

  if (type === 'withdrawal') {
    const match = WITHDRAWAL_RE.exec(folded)
    if (match?.[1]) {
      const span = spanForMatch(match, match[1])
      const location = clean(original.slice(span.start, span.end))
      if (location) return { location, span }
    }
    return {}
  }

  return {}
}
