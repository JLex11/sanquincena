import { foldMessage } from './fold'

const BANK_RE =
  /\b(bancolombia|nequi|nu|davivienda|daviplata|bbva|banco de bogota|colpatria|scotiabank|falabella|sistecredito|google wallet|google pay|gpay)\b/
const TRANSACTION_RE =
  /\b(compraste|recibiste|retiraste|transferiste|pagaste|enviaste|pago recibido)\b/
const AMOUNT_RE = /(?:cop|\$)\s?\d|\b\d{1,3}(?:[.,]\d{3})+\b/

/**
 * Cheap guard for the assistant: only bank-shaped text is sent to the bank
 * engine. A normal phrase such as "gasté 50 mil" must keep using the chat
 * parser, and "compraste pan" without an amount must not open a bank card.
 */
export function looksLikeBankMessage(text: string): boolean {
  const folded = foldMessage(text)
  return BANK_RE.test(folded) || (TRANSACTION_RE.test(folded) && AMOUNT_RE.test(folded))
}
