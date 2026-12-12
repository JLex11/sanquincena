import type { TransactionDirection, TransactionType } from './types'

export interface DirectionResult {
  type: TransactionType
  direction: TransactionDirection
  explicit: boolean
  isInstallment: boolean
  installmentsCount?: number
}

const CARD_PAYMENT_RE =
  /\b(?:pago|pagaste|abono|abonaste)\s+(?:de\s+|a\s+)?(?:tu\s+|la\s+)?tarjeta\b[^\n]{0,40}\bcredito\b|\b(?:pago|pagaste|abono|abonaste)\b[^\n]{0,40}?\b(?:a|de)\s+(?:tu\s+|la\s+)?tarjeta\b[^\n]{0,40}\bcredito\b|\bpago\s+tc\b|\babono\s+a\s+tarjeta\b|\babono(?:ste)?\b[^\n]{0,20}\btarjeta\b|\bpago\s+a\s+(?:tu\s+|la\s+)?tarjeta\b|\bpaid\b[^\n]{0,40}\bcredit card\b|\bpayment\b[^\n]{0,40}\bcredit card\b/
const REFUND_RE = /\b(reverso|reversion|devolucion|anulacion|reembolso|refund|refunded)\b/
const WITHDRAWAL_RE = /\b(retiraste|retiro)\b/
const TRANSFER_OUT_STRONG_RE =
  /\b(transferiste|transferencia enviada|enviaste|enviaste a|envio realizado|enviado a|transferencia exitosa|valor\s+enviado|monto\s+debitado)\b/
const TRANSFER_OUT_CONTEXT_RE = /\b(producto destino|valor de la transferencia)\b/
const TRANSFER_IN_RE =
  /\b(transferencia recibida|recibiste\s+(?:una\s+)?transferencia|transferencia\s+exitosa[^\n]{0,80}\brecibiste\b|te\s+(?:envio|enviamos|transfirio|consignaron))\b/
const INCOME_RE =
  /\b(recibiste un pago|recibiste|te (?:abonamos|abonaron|consignamos|consignaron)|consignacion|abono|nomina|salario|ingreso|pago recibido)\b/
const PURCHASE_RE =
  /\b(compraste|compra|consumo|pagaste|pago en|pago de|pago exitoso|suscripcion|recarga|paid|payment|purchase)\b/
const INSTALLMENT_RE = /\bcuotas?\b/
const INSTALLMENTS_COUNT_RE = /\b(?:(?:a|en)\s+)?(\d{1,3})\s+cuotas?\b|\bcuotas\s*:\s*(\d{1,3})\b/

function extractInstallmentsCount(text: string): number | undefined {
  const match = INSTALLMENTS_COUNT_RE.exec(text)
  if (match === null) return undefined
  const raw = match[1] ?? match[2]
  if (raw === undefined) return undefined
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 120) return undefined
  return parsed
}

function result(
  type: TransactionType,
  explicit: boolean,
  isInstallment: boolean,
  installmentsCount?: number,
): DirectionResult {
  return {
    type,
    direction:
      type === 'income' || type === 'transfer_in' || type === 'refund' ? 'income' : 'expense',
    explicit,
    isInstallment,
    ...(installmentsCount !== undefined ? { installmentsCount } : {}),
  }
}

/**
 * Order matters: a card payment is not a purchase, a refund is not an expense,
 * and "recibiste un pago" is income even though it contains the word "pago".
 */
export function detectDirection(text: string): DirectionResult | null {
  const isInstallment = INSTALLMENT_RE.test(text)
  const installmentsCount = isInstallment ? extractInstallmentsCount(text) : undefined

  if (CARD_PAYMENT_RE.test(text))
    return result('card_payment', true, isInstallment, installmentsCount)
  if (REFUND_RE.test(text)) return result('refund', true, isInstallment, installmentsCount)
  if (WITHDRAWAL_RE.test(text)) return result('withdrawal', true, isInstallment, installmentsCount)
  if (TRANSFER_IN_RE.test(text))
    return result('transfer_in', true, isInstallment, installmentsCount)
  // Strong outbound verbs beat generic income nouns such as «abono».
  if (TRANSFER_OUT_STRONG_RE.test(text))
    return result('transfer_out', true, isInstallment, installmentsCount)
  if (INCOME_RE.test(text)) return result('income', true, isInstallment, installmentsCount)
  if (TRANSFER_OUT_CONTEXT_RE.test(text))
    return result('transfer_out', true, isInstallment, installmentsCount)
  if (PURCHASE_RE.test(text)) return result('purchase', true, isInstallment, installmentsCount)

  if (/\b(?:en|at)\s+[a-z0-9]/.test(text)) {
    return result('purchase', false, isInstallment, installmentsCount)
  }

  return null
}
