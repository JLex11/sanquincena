import { parseCopAmount } from './amounts'
import { spanForMatch } from './spans'
import type { TextSpan } from './types'

const BALANCE_RE =
  /\b(?:saldo(?:\s+disponible)?|nuevo\s+saldo|disponible|cupo(?:\s+disponible)?|cupo\s+total)\b[^0-9]{0,24}(?:cop\s?|\$\s?)?(\d[\d.,]*)/g

export interface BalanceExtraction {
  balanceAfter?: number
  span?: TextSpan
  masks: TextSpan[]
}

export function extractBalance(text: string): BalanceExtraction {
  const match = BALANCE_RE.exec(text)
  if (!match?.[1]) return { masks: [] }

  const value = match[1]
  const amount = parseCopAmount(value)
  const span = spanForMatch(match, value)
  const masks: TextSpan[] = [{ start: match.index ?? 0, end: (match.index ?? 0) + match[0].length }]

  return {
    ...(amount !== null ? { balanceAfter: amount } : {}),
    span,
    masks,
  }
}
