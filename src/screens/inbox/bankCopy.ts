import type {
  RejectReason,
  ReviewReason,
  TransactionDirection,
  TransactionObservation,
  TransactionType,
} from '../../domain/inbox/types'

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
      return 'Hay más de un monto posible. Revisa el mensaje antes de registrar.'
    case 'direction_unknown':
      return 'No pude determinar si es gasto o ingreso.'
    case 'card_payment':
      return 'Pago de tarjeta de crédito: no se registra como gasto para evitar doble conteo.'
    case 'foreign_currency':
      return 'El monto no está en pesos. Revísalo manualmente.'
    case 'missing_merchant':
      return 'Falta el comercio. Revisa el mensaje.'
    case 'installment_amount':
      return 'El monto parece una cuota, no el total de la compra.'
    case 'low_confidence':
      return 'La lectura no es clara. Revisa los datos antes de registrar.'
    case 'external_transfer':
      return 'Transferencia a una cuenta externa. Si es entre tus cuentas, ignórala.'
    case 'future_date':
      return 'La fecha del mensaje es futura. Revísala antes de registrar.'
  }
}

export function cashEffectCopy(
  direction: TransactionDirection | undefined,
  affectsCash: boolean,
): string {
  if (affectsCash) {
    return direction === 'income'
      ? 'Se sumará al bolsillo operativo.'
      : 'Se descontará del bolsillo operativo.'
  }
  return direction === 'income'
    ? 'Solo historial: tu saldo ya está conciliado y no se suma otra vez.'
    : 'Solo historial: tu saldo ya está conciliado y no se descuenta otra vez.'
}

export function registeredCashCopy(
  direction: TransactionDirection | undefined,
  affectsCash: boolean | undefined,
): string {
  if (affectsCash === false) return 'Solo historial: el saldo no cambió.'
  return direction === 'income'
    ? 'Se sumó al bolsillo operativo.'
    : 'Se descontó del bolsillo operativo.'
}

export function accountLabel(observation: TransactionObservation): string | undefined {
  if (observation.accountLast4 === undefined) return undefined
  if (observation.cardKind === 'credit') return `Tarjeta de crédito *${observation.accountLast4}`
  if (observation.cardKind === 'debit') return `Tarjeta débito *${observation.accountLast4}`
  return `Cuenta *${observation.accountLast4}`
}
