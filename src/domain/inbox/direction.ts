import type { TransactionDirection, TransactionType } from './types'

export interface DirectionResult {
  type: TransactionType
  direction: TransactionDirection
  explicit: boolean
  isInstallment: boolean
}

const CARD_PAYMENT_RE =
  /\b(?:pago|pagaste|abono|abonaste)\s+(?:de\s+|a\s+)?(?:tu\s+|la\s+)?tarjeta\b[^\n]{0,40}\bcredito\b|\b(?:pago|pagaste|abono|abonaste)\b[^\n]{0,40}?\b(?:a|de)\s+(?:tu\s+|la\s+)?tarjeta\b[^\n]{0,40}\bcredito\b|\bpago\s+tc\b|\babono\s+a\s+tarjeta\b/
const REFUND_RE = /\b(reverso|reversion|devolucion|anulacion|reembolso)\b/
const WITHDRAWAL_RE = /\b(retiraste|retiro)\b/
const TRANSFER_OUT_RE = /\b(transferiste|transferencia enviada)\b/
const TRANSFER_IN_RE = /\b(transferencia recibida|recibiste una transferencia)\b/
const INCOME_RE =
  /\b(recibiste un pago|recibiste|te consignaron|consignacion|abono|nomina|salario|ingreso|pago recibido)\b/
const PURCHASE_RE = /\b(compraste|compra|consumo|pagaste|pago en|pago de|suscripcion|recarga)\b/
const INSTALLMENT_RE = /\bcuotas?\b/

function result(type: TransactionType, explicit: boolean): DirectionResult {
  return {
    type,
    direction:
      type === 'income' || type === 'transfer_in' || type === 'refund' ? 'income' : 'expense',
    explicit,
    isInstallment: false,
  }
}

/**
 * Order matters: a card payment is not a purchase, a refund is not an expense,
 * and "recibiste un pago" is income even though it contains the word "pago".
 */
export function detectDirection(text: string): DirectionResult | null {
  const isInstallment = INSTALLMENT_RE.test(text)

  if (CARD_PAYMENT_RE.test(text)) return { ...result('card_payment', true), isInstallment }
  if (REFUND_RE.test(text)) return { ...result('refund', true), isInstallment }
  if (WITHDRAWAL_RE.test(text)) return { ...result('withdrawal', true), isInstallment }
  if (TRANSFER_OUT_RE.test(text)) return { ...result('transfer_out', true), isInstallment }
  if (TRANSFER_IN_RE.test(text)) return { ...result('transfer_in', true), isInstallment }
  if (INCOME_RE.test(text)) return { ...result('income', true), isInstallment }
  if (PURCHASE_RE.test(text)) return { ...result('purchase', true), isInstallment }

  if (/\ben\s+[a-z0-9]/.test(text)) {
    return { ...result('purchase', false), isInstallment }
  }

  return null
}
