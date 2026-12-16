import { spanForMatch } from './spans'
import type { TextSpan, TransactionType } from './types'

const CREDIT_RE = /(?:t\.?\s*cred(?:ito)?|tarjeta\s+de\s+credito|tc)\b[^\d*]{0,20}\*\s*(\d{4})\b/
const DEBIT_RE = /(?:t\.?\s*deb(?:ito)?|tarjeta\s+de\s+debito|td)\b[^\d*]{0,20}\*\s*(\d{4})\b/
const SOURCE_RE =
  /(?:desde\s+tu\s+cuenta|con\s+tu\s+cuenta|en\s+tu\s+cuenta|tu\s+cuenta)\s*\*?\s*(\d{4,})\b/
const OTHER_ACCOUNT_RE = /\b(a|desde|de)\s+(?:la\s+)?(?:cuenta|cta)\s*[*•·●]*\s*(\d{4,})\b/g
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

export function extractAccounts(text: string, type?: TransactionType): AccountExtraction {
  const masks = spansOf(text, ACCOUNT_MASK_RE)
  const credit = CREDIT_RE.exec(text)
  const debit = DEBIT_RE.exec(text)
  const source = SOURCE_RE.exec(text)
  const counterparties = new Set<string>()
  for (const match of text.matchAll(OTHER_ACCOUNT_RE)) {
    const digits = match[2]!
    masks.push(spanForMatch(match, digits))
    if (match[1] === 'a' ? type === 'transfer_out' : type === 'transfer_in' || type === 'income')
      counterparties.add(digits)
  }
  const [counterparty] = counterparties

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

  return {
    ...(accountLast4 !== undefined ? { accountLast4 } : {}),
    ...(accountLast4Provenance !== undefined ? { accountLast4Provenance } : {}),
    ...(counterparties.size === 1 && counterparty !== source?.[1]
      ? { counterpartyAccount: counterparty }
      : {}),
    ...(cardKind !== undefined ? { cardKind } : {}),
    masks,
  }
}
