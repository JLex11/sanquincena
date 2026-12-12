import { foldMessage } from '../inbox/fold'
import { extractMerchant as bankMerchant } from '../inbox/merchant'
import type { TransactionType } from '../inbox/types'
import { classifyDocument } from '../receipt/classify'
import { extractMerchant as receiptMerchant } from '../receipt/merchant'
import { splitLines } from '../receipt/text'

function literalSpan(
  text: string,
  folded: string,
  name: string,
  receipt: boolean,
): string | undefined {
  const needle = foldMessage(name.trim())
  if (!/\p{L}/u.test(needle) || /[\r\n]/.test(needle)) return undefined
  for (let i = folded.indexOf(needle); i !== -1; i = folded.indexOf(needle, i + 1)) {
    const end = i + needle.length
    if (!/[\p{L}\p{N}]/u.test((folded[i - 1] ?? '') + (folded[end] ?? ''))) {
      const before = folded.slice(folded.lastIndexOf('\n', i) + 1, i)
      if (/^\s*(?:cliente|cajero|atendido por|comprador)\b/.test(before)) continue
      if (receipt && /^[ \t]+(?:\$|cop\s*\d|\d{1,3}[.,]\d{3})/.test(folded.slice(end))) continue
      return text.slice(i, end)
    }
  }
  return undefined
}

// Expand partial predictions only when the source has an identifiable name field.
export function literalName(
  source: 'INBOX' | 'RECEIPT',
  text: string,
  type: TransactionType,
  proposed: string | undefined,
  base: string | undefined,
): string | undefined {
  if (!proposed) return base
  const folded = foldMessage(text)
  if (type === 'transfer_out') {
    const recipient = bankMerchant(text, folded, type).merchant
    if (recipient) return recipient
  }
  const literal = literalSpan(text, folded, proposed, source === 'RECEIPT')
  if (literal) {
    const prefix = `${foldMessage(literal)} `
    if (type === 'transfer_in' || type === 'income') {
      const sender = bankMerchant(text, folded, type).payer
      if (sender && foldMessage(sender).startsWith(prefix)) return sender
    }
    if (source === 'RECEIPT' && type === 'purchase') {
      const lines = splitLines(text)
      const header = receiptMerchant(lines, undefined)
      if (
        header.lineIndex === 0 &&
        header.merchant &&
        foldMessage(header.merchant).startsWith(prefix) &&
        /^factura\b/i.test(lines[1] ?? '')
      )
        return header.merchant
    }
    // Keep model display casing without discarding diacritics in the source.
    const lower = literal.toLowerCase()
    return foldMessage(literal) !== lower && lower !== proposed.toLowerCase() ? literal : proposed
  }
  if (base) return base
  if (source === 'RECEIPT') {
    const lines = splitLines(text)
    if (classifyDocument(lines, folded) !== 'bank')
      return receiptMerchant(lines, undefined).merchant
  }
  const party = bankMerchant(text, folded, type)
  return party.merchant ?? party.payer ?? party.location
}
