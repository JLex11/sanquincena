import type { RejectReason } from './types'

export type Classification =
  | { kind: 'transaction'; confidence: number }
  | { kind: 'rejected'; reason: RejectReason; confidence: number }

// Strong verbs describe a completed movement by themselves.
const STRONG_TRANSACTION_RE =
  /\b(compraste|pagaste|retiraste|enviaste|transferiste|recibiste un pago|recibiste|te consignaron|consignacion|abono|reverso|reversion|devolucion|anulacion|reembolso|nomina|salario|recarga|suscripcion|pago recibido|envio realizado|enviado a|transferencia exitosa|pago exitoso|you paid|paid|payment made|refund)\b/
// Weak nouns need a visible amount: "compra por $45.000" is a transaction,
// "aprovecha tu proxima compra" is not.
const WEAK_TRANSACTION_RE =
  /\b(compra|pago|retiro|transferencia|consumo|envio|movimiento|transacciones?|payment|purchase)\b/
const AMOUNT_LIKE_RE = /(?:cop|\$)\s?\d|\b\d{1,3}(?:[.,]\d{3})+\b/
const OTP_RE = /\b(codigo|clave|token|otp|verificacion)\b/
const OTP_CODE_RE = /\b\d{4,8}\b/
const LOGIN_RE = /\b(inicio de sesion|nuevo dispositivo|clave dinamica|ingreso a tu cuenta)\b/
const REMINDER_RE = /\b(recuerda|vence|proximo pago|no olvides|pago programado)\b/
// A promised payout is still an offer, even if it mentions a payment or "en tu app".
const EARNINGS_OFFER_RE =
  /\b(?:genera(?:r)? hasta|gana hasta|puedes (?:ganar|generar)|completa [^.!?\n]{1,65} (?:y|para) (?:gana|ganar|recibe|recibir))\b/
const CREDIT_OFFER_RE = /\b(?:credito|prestamo|cupo) pre[ -]?aprobado (?:de |por )?hasta\b/
const MARKETING_RE =
  /\b(descuento|promocion|aprovecha|beneficio|premio|sorteo|gana|exclusivo|cuotas sin interes)\b|%/
const STATEMENT_RE = /\b(extracto|estado de cuenta)\b/
const BALANCE_ONLY_RE = /\b(saldo|cupo|disponible)\b/

/**
 * Decides whether a bank message is a transaction at all. A strong verb always
 * wins. Weak nouns need an amount. OTP/login/reminder/statement reject before
 * the weak path, so "pago programado por $200.000" never becomes a movement.
 */
export function classifyMessage(text: string): Classification {
  if (STRONG_TRANSACTION_RE.test(text)) {
    return { kind: 'transaction', confidence: 0.9 }
  }

  if (OTP_RE.test(text) && OTP_CODE_RE.test(text)) {
    return { kind: 'rejected', reason: 'otp', confidence: 0.95 }
  }
  if (LOGIN_RE.test(text)) {
    return { kind: 'rejected', reason: 'login', confidence: 0.9 }
  }
  if (STATEMENT_RE.test(text)) {
    return { kind: 'rejected', reason: 'statement', confidence: 0.9 }
  }
  if (REMINDER_RE.test(text)) {
    return { kind: 'rejected', reason: 'reminder', confidence: 0.85 }
  }

  const hasAmount = AMOUNT_LIKE_RE.test(text)
  if (hasAmount && /(?:^|[.!?:]\s*)(?:ya )?te (?:abonamos|abonaron|consignamos)\b/.test(text)) {
    return { kind: 'transaction', confidence: 0.9 }
  }
  if (hasAmount && (EARNINGS_OFFER_RE.test(text) || CREDIT_OFFER_RE.test(text))) {
    return { kind: 'rejected', reason: 'marketing', confidence: 0.85 }
  }
  if (hasAmount && WEAK_TRANSACTION_RE.test(text)) {
    return { kind: 'transaction', confidence: 0.75 }
  }

  if (MARKETING_RE.test(text)) {
    return { kind: 'rejected', reason: 'marketing', confidence: 0.85 }
  }
  if (BALANCE_ONLY_RE.test(text)) {
    return { kind: 'rejected', reason: 'balance_only', confidence: 0.85 }
  }

  // Terse purchase summaries ("$45.000 en TERPEL", "$45,000.00 at STORE") carry
  // no verb; they only reach here after the marketing and balance-only guards.
  if (hasAmount && /\b(en|at)\s+(?!(?:tu|la|nuestra) app\b)[a-z0-9]/.test(text)) {
    return { kind: 'transaction', confidence: 0.7 }
  }

  return { kind: 'rejected', reason: 'not_transaction', confidence: 0.8 }
}
