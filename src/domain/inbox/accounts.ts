import { spanForMatch } from './spans'
import type { TextSpan } from './types'

const CREDIT_RE = /(?:t\.?\s*cred(?:ito)?|tarjeta\s+de\s+credito|tc)\b[^\d*]{0,20}\*\s*(\d{4})\b/
const DEBIT_RE = /(?:t\.?\s*deb(?:ito)?|tarjeta\s+de\s+debito|td)\b[^\d*]{0,20}\*\s*(\d{4})\b/
const SOURCE_RE =
  /(?:desde\s+tu\s+cuenta|con\s+tu\s+cuenta|en\s+tu\s+cuenta|tu\s+cuenta)\s*\*?\s*(\d{4,})\b/
const COUNTERPARTY_RE = /a\s+la\s+cuenta\s*\*?\s*(\d{4,})\b/
// Wallet-style masks use bullets ("•••• 1234") instead of asterisks.
const ACCOUNT_MASK_RE = /[•·●*]+\s*\d{4,}/g
const FALLBACK_CARD_RE = /(?:[•·●*]+\s*|(?:ending|terminada?|termina)\s+(?:in|en)\s+)(\d{4})\b/

export type AccountLast4Provenance = 'credit' | 'debit' | 'account' | 'masked'

export interface AccountExtraction {
  accountLast4?: string
  accountLast4Provenance?: AccountLast4Provenance
  counterpartyAccount?: string
  cardKind?: 'debit' | 'credit'
  masks: TextSpan[]
}

function spansOf(text: string, regex: RegExp): TextSpan[] {
  const spans: TextSpan[] = []
  for (const match of text.matchAll(regex)) {
    const start = match.index ?? 0
    spans.push({ start, end: start + match[0].length })
  }
  return spans
}

export function extractAccounts(text: string): AccountExtraction {
  const masks = spansOf(text, ACCOUNT_MASK_RE)
  const credit = CREDIT_RE.exec(text)
  const debit = DEBIT_RE.exec(text)
  const source = SOURCE_RE.exec(text)
  const counterparty = COUNTERPARTY_RE.exec(text)

  let cardKind: 'debit' | 'credit' | undefined
  let accountLast4: string | undefined
  let accountLast4Provenance: AccountLast4Provenance | undefined

  if (credit?.[1]) {
    cardKind = 'credit'
    accountLast4 = credit[1]
    accountLast4Provenance = 'credit'
    masks.push(spanForMatch(credit, credit[1]))
  } else if (debit?.[1]) {
    cardKind = 'debit'
    accountLast4 = debit[1]
    accountLast4Provenance = 'debit'
    masks.push(spanForMatch(debit, debit[1]))
  }

  if (source?.[1]) {
    accountLast4 = source[1].slice(-4)
    accountLast4Provenance = 'account'
    masks.push(spanForMatch(source, source[1]))
  }

  if (!accountLast4) {
    const fallback = FALLBACK_CARD_RE.exec(text)
    if (fallback?.[1]) {
      accountLast4 = fallback[1]
      accountLast4Provenance = 'masked'
      masks.push(spanForMatch(fallback, fallback[1]))
    }
  }

  if (counterparty?.[1]) {
    masks.push(spanForMatch(counterparty, counterparty[1]))
  }

  return {
    ...(accountLast4 !== undefined ? { accountLast4 } : {}),
    ...(accountLast4Provenance !== undefined ? { accountLast4Provenance } : {}),
    ...(counterparty?.[1] !== undefined ? { counterpartyAccount: counterparty[1] } : {}),
    ...(cardKind !== undefined ? { cardKind } : {}),
    masks,
  }
}
