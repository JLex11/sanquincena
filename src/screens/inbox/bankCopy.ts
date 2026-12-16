import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { InboxRegistration } from '../../domain/inbox/inboxItem'
import { ISSUER_LABELS } from '../../domain/inbox/issuers'
import type {
  EngineResult,
  IssuerId,
  RejectReason,
  ReviewReason,
  TransactionDirection,
  TransactionObservation,
  TransactionType,
} from '../../domain/inbox/types'
import type { MovementRecord } from '../../state/movementRegistry'

/** The inbox and chat can send an ambiguous amount to the editor, never submit it directly. */
export function bankReviewState(result: EngineResult | null | undefined, hasCard: boolean) {
  if (!result || result.status === 'rejected' || result.observation?.currency !== 'COP')
    return 'blocked'
  if (result.observation.type === 'card_payment' ? !hasCard : !result.draft) return 'blocked'
  return result.observation.warnings?.includes('amount_ambiguous') ||
    (result.status === 'review' && result.reason === 'ambiguous_amount')
    ? 'chooseAmount'
    : 'ready'
}

export function duplicateCopy(record: MovementRecord): string {
  const source =
    record.sourceKind === 'receipt'
      ? 'un comprobante'
      : record.sourceKind === 'assistant'
        ? 'el asistente'
        : 'un mensaje bancario'
  return `Ya registraste ${formatCOP(Math.abs(record.amount))} el ${formatSpanishDate(record.occurredAtISO, 'short')} desde ${source}. Regístralo solo si es otro movimiento.`
}

export function issuerLabel(issuerId: IssuerId): string {
  return ISSUER_LABELS[issuerId] ?? 'Banco'
}

export function typeLabel(type: TransactionType): string {
  switch (type) {
    case 'purchase':
      return 'Gasto'
    case 'income':
      return 'Ingreso'
    case 'withdrawal':
      return 'Retiro'
    case 'transfer_out':
      return 'Transferencia enviada'
    case 'transfer_in':
      return 'Transferencia recibida'
    case 'card_payment':
      return 'Pago de tarjeta'
    case 'refund':
      return 'Devolución'
  }
}

export function rejectCopy(reason: RejectReason): string {
  switch (reason) {
    case 'otp':
      return 'Parece un código de verificación. No se registra.'
    case 'marketing':
      return 'Parece publicidad. No se registra.'
    case 'login':
      return 'Parece una alerta de inicio de sesión. No se registra.'
    case 'reminder':
      return 'Parece un recordatorio de pago, no un pago. No se registra.'
    case 'balance_only':
      return 'Solo trae saldo o cupo. No hay una transacción para registrar.'
    case 'statement':
      return 'Parece un extracto o estado de cuenta. No se registra.'
    case 'invalid_amount':
      return 'No pude leer un monto válido.'
    case 'not_transaction':
      return 'No encontré una transacción en el mensaje.'
  }
}

export function reviewCopy(reason: ReviewReason): string {
  switch (reason) {
    case 'ambiguous_amount':
      return 'Hay varios montos. Elige el correcto.'
    case 'direction_unknown':
      return 'Revisa si es gasto o ingreso.'
    case 'card_payment':
      return 'Pago de tarjeta de crédito: no se registra como gasto para evitar doble conteo.'
    case 'foreign_currency':
      return 'El monto no está en pesos. Revísalo manualmente.'
    case 'missing_merchant':
      return 'Falta el comercio. Revisa el mensaje.'
    case 'installment_amount':
      return 'El monto parece una cuota, no el total de la compra.'
    case 'low_confidence':
      return 'Comprueba los datos con el mensaje.'
    case 'external_transfer':
      return 'Transferencia a una cuenta externa. Si es entre tus cuentas, ignórala.'
    case 'future_date':
      return 'Revisa la fecha futura.'
  }
}

/** Short chip label for a review reason; reviewCopy keeps the full sentence. */
export function reviewLabel(reason: ReviewReason): string {
  switch (reason) {
    case 'ambiguous_amount':
      return 'Revisa el monto'
    case 'direction_unknown':
      return '¿Gasto o ingreso?'
    case 'card_payment':
      return 'Pago de tarjeta'
    case 'foreign_currency':
      return 'Otra moneda'
    case 'missing_merchant':
      return 'Falta el comercio'
    case 'installment_amount':
      return 'Monto de cuota'
    case 'low_confidence':
      return 'Revisa los datos'
    case 'external_transfer':
      return 'Cuenta externa'
    case 'future_date':
      return 'Fecha futura'
  }
}

export function cashEffectCopy(
  direction: TransactionDirection | undefined,
  affectsCash: boolean,
  amount: number,
  pocketName?: string,
): string {
  if (affectsCash) {
    if (!Number.isFinite(amount) || amount <= 0)
      return 'Escribe un monto para ver el efecto en tu saldo.'
    const destination = pocketName ? `«${pocketName}»` : undefined
    return direction === 'income'
      ? `Se sumarán ${formatCOP(amount)} ${destination ? `a ${destination}` : 'al bolsillo operativo'}.`
      : `Se descontarán ${formatCOP(amount)} ${destination ? `de ${destination}` : 'del bolsillo operativo'}.`
  }
  return 'Solo se guardará en el historial. Tu saldo no cambiará.'
}

export function registerLabel(
  direction: TransactionDirection | undefined,
  affectsCash: boolean,
  cardPurchase: boolean,
  cardPayment: boolean,
  receivableCollection?: { settled: boolean },
) {
  if (cardPurchase) return 'Cargar a tarjeta'
  if (cardPayment) return 'Registrar pago'
  if (receivableCollection !== undefined) {
    return receivableCollection.settled ? 'Marcar cobrado' : 'Registrar abono'
  }
  if (!affectsCash) return 'Solo historial'
  return direction === 'income' ? 'Registrar ingreso' : 'Registrar y pagar'
}

export function receivableCollectionEffectCopy(
  debtor: string,
  appliedAmount: number,
  remainingAfter: number,
  affectsCash: boolean,
  pocketName?: string,
): string {
  const destination = pocketName ? `«${pocketName}»` : 'tu bolsillo operativo'
  const progress =
    remainingAfter === 0
      ? `Salda lo de ${debtor} (${formatCOP(appliedAmount)})`
      : `Abona ${formatCOP(appliedAmount)} a ${debtor} (quedarán ${formatCOP(remainingAfter)})`
  return affectsCash ? `${progress} y suma a ${destination}.` : `${progress} sin cambiar tu saldo.`
}

export function installmentsLabel(count: number): string {
  return count === 1 ? '1 cuota' : `${count} cuotas`
}

export function cardPurchaseEffectCopy(cardName: string, installmentsTotal: number): string {
  return `Se cargará a ${cardName} (${installmentsLabel(installmentsTotal)}). No descuenta del bolsillo operativo hoy.`
}

export function cardPaymentEffectCopy(cardName: string, affectsCash: boolean): string {
  return affectsCash
    ? `Aplicará el pago a ${cardName} y lo descontará del bolsillo operativo.`
    : `Aplicará el pago a ${cardName} sin tocar el bolsillo operativo.`
}

export function unmatchedCardPaymentCopy(): string {
  return 'No encontramos una tarjeta de crédito que coincida. Agrega los últimos 4 dígitos en Deudas para confirmar este pago.'
}

export function registeredCashCopy(
  direction: TransactionDirection | undefined,
  affectsCash: boolean | undefined,
  registrationKind?: InboxRegistration['kind'],
  pocketName?: string,
): string {
  if (registrationKind === 'collection_link') return 'Cobro vinculado · saldo sin cambios'
  if (registrationKind === 'card_purchase') {
    return 'Registrado en tarjeta de crédito. El saldo operativo no cambió.'
  }
  if (registrationKind === 'card_payment') {
    return affectsCash === false
      ? 'Pago aplicado a la tarjeta (solo historial).'
      : 'Pago aplicado a la tarjeta y descontado del bolsillo operativo.'
  }
  if (registrationKind === 'receivable_collection') {
    const destination = pocketName !== undefined ? `a «${pocketName}»` : 'al bolsillo operativo'
    return affectsCash === false
      ? 'Abono aplicado a cuenta por cobrar (solo historial).'
      : `Abono aplicado a cuenta por cobrar y sumado ${destination}.`
  }
  if (affectsCash === false) return 'Solo historial: el saldo no cambió.'
  const destination = pocketName !== undefined ? `a «${pocketName}»` : 'al bolsillo operativo'
  return direction === 'income' ? `Se sumó ${destination}.` : `Se descontó ${destination}.`
}

/** Short registered-state caption; registeredCashCopy keeps the full sentence. */
export function registeredEffectLabel(
  direction: TransactionDirection | undefined,
  affectsCash: boolean | undefined,
  registrationKind?: InboxRegistration['kind'],
  pocketName?: string,
): string {
  if (registrationKind === 'collection_link') return 'Cobro vinculado · saldo sin cambios'
  if (registrationKind === 'card_purchase') return 'Cargado a la tarjeta'
  if (registrationKind === 'card_payment') {
    return affectsCash === false ? 'Pago aplicado · solo historial' : 'Pago aplicado'
  }
  if (registrationKind === 'receivable_collection') {
    if (affectsCash === false) return 'Cobro aplicado · solo historial'
    return pocketName !== undefined ? `Cobro aplicado · ${pocketName}` : 'Cobro aplicado'
  }
  if (affectsCash === false) return 'Solo historial'
  if (pocketName !== undefined) {
    return direction === 'income' ? `Sumado a ${pocketName}` : `Descontado de ${pocketName}`
  }
  return direction === 'income' ? 'Sumado al operativo' : 'Descontado del operativo'
}

export function accountLabel(observation: TransactionObservation): string | undefined {
  if (observation.accountLast4 === undefined) return undefined
  if (observation.cardKind === 'credit') return `Tarjeta de crédito *${observation.accountLast4}`
  if (observation.cardKind === 'debit') return `Tarjeta débito *${observation.accountLast4}`
  return `Cuenta *${observation.accountLast4}`
}
