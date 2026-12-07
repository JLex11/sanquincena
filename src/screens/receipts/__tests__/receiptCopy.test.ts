import { describe, expect, test } from 'bun:test'
import type { ReceiptReviewReason, ReceiptSource } from '../../../domain/receipt/types'
import type { ReceiptStatus } from '../../../storage/receiptRepository'
import { receiptReasonCopy, receiptSourceLabel, receiptStatusLabel } from '../receiptCopy'

const SOURCE_LABELS: Record<ReceiptSource, string> = {
  document_scanner: 'Escaneado',
  photo_picker: 'Galería',
  camera: 'Cámara',
  clipboard: 'Portapapeles',
  share: 'Compartido',
}

const STATUS_LABELS: Record<ReceiptStatus, string> = {
  queued: 'En cola',
  processing: 'Procesando',
  review: 'Por revisar',
  registered: 'Registrado',
  ignored: 'Ignorado',
  failed: 'Error',
}

const REASONS: ReceiptReviewReason[] = [
  'total_missing',
  'total_ambiguous',
  'ambiguous_amount',
  'date_missing',
  'merchant_missing',
  'low_confidence',
  'foreign_currency',
  'direction_unknown',
  'card_payment',
  'external_transfer',
  'future_date',
  'not_receipt',
  'duplicate_suspected',
  'multiple_transactions',
]

describe('receiptCopy', () => {
  test('labels every receipt source', () => {
    for (const [source, label] of Object.entries(SOURCE_LABELS)) {
      expect(receiptSourceLabel(source as ReceiptSource)).toBe(label)
    }
  })

  test('labels a shared receipt as "Compartido"', () => {
    expect(receiptSourceLabel('share')).toBe('Compartido')
  })

  test('labels every receipt status', () => {
    for (const [status, label] of Object.entries(STATUS_LABELS)) {
      expect(receiptStatusLabel(status as ReceiptStatus)).toBe(label)
    }
  })

  test('every review reason has copy and falls back to a generic message', () => {
    const fallback = receiptReasonCopy(undefined)
    expect(fallback).toBe('Revisa los datos antes de registrar.')
    for (const reason of REASONS) {
      const copy = receiptReasonCopy(reason)
      expect(copy.length).toBeGreaterThan(10)
      expect(copy).not.toBe(fallback)
    }
  })

  test('describes a suspected duplicate', () => {
    expect(receiptReasonCopy('duplicate_suspected')).toContain('duplicado')
  })
})
