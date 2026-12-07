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
      return 'No encontramos el total. Escribe el monto antes de registrar.'
    case 'total_ambiguous':
      return 'Hay varios totales posibles. Revisa el monto.'
    case 'ambiguous_amount':
      return 'El monto no es claro. Confírmalo antes de registrar.'
    case 'date_missing':
      return 'No encontramos la fecha. Usamos la fecha de la captura; corrígela si hace falta.'
    case 'merchant_missing':
      return 'No encontramos el comercio. Escribe un nombre para el movimiento.'
    case 'low_confidence':
      return 'La lectura no es suficientemente clara. Revisa los datos.'
    case 'foreign_currency':
      return 'El comprobante parece estar en otra moneda. Revísalo antes de registrar.'
    case 'direction_unknown':
      return 'No sabemos si es un gasto o un ingreso. Elige el tipo.'
    case 'card_payment':
      return 'Es un pago de tarjeta. Confírmalo antes de registrar.'
    case 'external_transfer':
      return 'Es una transferencia a otra cuenta. Revísala antes de registrar.'
    case 'future_date':
      return 'La fecha está en el futuro. Corrígela antes de registrar.'
    case 'not_receipt':
      return 'No parece un comprobante de compra o de transferencia.'
    case 'duplicate_suspected':
      return 'Podría estar duplicado con otro movimiento. Revísalo antes de registrar.'
    case 'multiple_transactions':
      return 'Parece una lista de movimientos. Abre el comprobante de una sola transacción o ajusta el monto.'
    case undefined:
      return 'Revisa los datos antes de registrar.'
  }
}
