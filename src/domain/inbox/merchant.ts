import { spanForMatch } from './spans'
import type { TextSpan, TransactionType } from './types'

export interface MerchantExtraction {
  merchant?: string
  concept?: string
  payer?: string
  location?: string
  span?: TextSpan
}

const PURCHASE_RE = /\ben\s+([^\n]+?)(?=\s+con\s+|\s+el\s+|\s+ref\b|\s+saldo\b|\s+cupo\b|[.,;]|$)/i
const INCOME_RE = /\brecibiste un pago de\s+(.+?)\s+de\s+(.+?)\s+por\b/i
const INCOME_FALLBACK_RE = /\brecibiste .*?\bde\s+(.+?)(?=\s+por\b|[.,;]|$)/i
const WITHDRAWAL_RE = /\bcorresponsal\s+(.+?)(?=\s+en\s+[a-z]+\s*,|\s+el\s+|[.,;]|$)/i

function clean(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  const cleaned = value
    .replace(/\b(?:dlo|payu|merpag|sq|k)\s*\*/gi, '')
    // Keep '#' out of a regex literal: TypeScript's scanner hangs on it.
    // biome-ignore lint/complexity/useRegexLiterals: the rule would reintroduce the hang.
    .replace(new RegExp('[#*]\\s*\\d{4,}', 'g'), '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,;:-]+|[\s.,;:-]+$/g, '')
    .trim()
  if (cleaned === '' || /^\d+$/.test(cleaned)) return undefined
  return cleaned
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
      const payer = clean(original.slice(payerSpan.start, payerSpan.end))
      return {
        ...(concept ? { concept } : {}),
        ...(payer ? { payer: payer, span: payerSpan } : {}),
      }
    }

    const fallback = INCOME_FALLBACK_RE.exec(folded)
    if (fallback?.[1]) {
      const span = spanForMatch(fallback, fallback[1])
      const payer = clean(original.slice(span.start, span.end))
      if (payer) return { payer, span }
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
