import type { ReceiptReviewReason, ReceiptSource } from '../../domain/receipt/types'
import type { ReceiptStatus } from '../../storage/receiptRepository'

export function receiptSourceLabel(source: ReceiptSource): string {
  switch (source) {
    case 'document_scanner':
      return 'Escaneado'
    case 'photo_picker':
      return 'Galería'
    case 'camera':
      return 'Cámara'
    case 'clipboard':
      return 'Portapapeles'
    case 'share':
      return 'Compartido'
  }
}

export function receiptStatusLabel(status: ReceiptStatus): string {
  switch (status) {
    case 'queued':
      return 'En cola'
    case 'processing':
      return 'Procesando'
    case 'review':
      return 'Por revisar'
    case 'registered':
      return 'Registrado'
    case 'ignored':
      return 'Ignorado'
    case 'failed':
      return 'Error'
  }
}

export function receiptReasonCopy(reason: ReceiptReviewReason | undefined): string {
  switch (reason) {
    case 'total_missing':
      return 'Escribe el total del comprobante.'
    case 'total_ambiguous':
      return 'Hay varios montos. Elige el total.'
    case 'ambiguous_amount':
      return 'Confirma el monto.'
    case 'date_missing':
      return 'Usamos la fecha de la captura.'
    case 'merchant_missing':
      return 'Escribe el nombre del comercio.'
    case 'low_confidence':
      return 'Comprueba los datos con el original.'
    case 'foreign_currency':
      return 'Revisa la moneda y escribe el monto en pesos.'
    case 'direction_unknown':
      return 'Elige si es gasto o ingreso.'
    case 'card_payment':
      return 'Confirma el pago de la tarjeta.'
    case 'external_transfer':
      return 'Revisa la cuenta de destino.'
    case 'future_date':
      return 'Cambia la fecha futura.'
    case 'not_receipt':
      return 'No parece un comprobante de compra o de transferencia.'
    case 'duplicate_suspected':
      return 'Posible duplicado. Revisa si ya lo registraste.'
    case 'multiple_transactions':
      return 'Hay varios movimientos. Revisa cuál quieres registrar.'
    case undefined:
      return 'Revisa los datos antes de registrar.'
  }
}
