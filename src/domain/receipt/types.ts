import type { MovementDraft } from '../chat/types'

export type ReceiptSource = 'document_scanner' | 'photo_picker' | 'camera' | 'clipboard' | 'share'

export type ReceiptKind =
  | 'purchase'
  | 'income'
  | 'refund'
  | 'transfer_out'
  | 'card_payment'
  | 'withdrawal'

export type ReceiptCurrency = 'COP' | 'USD' | 'EUR' | 'OTHER'

export type ReceiptWarning =
  | 'amount_without_separators'
  | 'date_ambiguous'
  | 'date_from_received'
  | 'foreign_currency'
  | 'merchant_missing'
  | 'ocr_noise'
  | 'possible_duplicate'
  | 'total_ambiguous'

export type ReceiptReviewReason =
  | 'total_missing'
  | 'total_ambiguous'
  | 'ambiguous_amount'
  | 'date_missing'
  | 'merchant_missing'
  | 'low_confidence'
  | 'foreign_currency'
  | 'direction_unknown'
  | 'card_payment'
  | 'external_transfer'
  | 'future_date'
  | 'not_receipt'
  | 'duplicate_suspected'
  | 'multiple_transactions'

export type ReceiptRejectReason = 'not_receipt' | 'no_amount' | 'empty'

export interface ReceiptObservation {
  kind: ReceiptKind
  direction: 'expense' | 'income'
  amount?: number
  currency: ReceiptCurrency
  occurredAtISO: string
  dateSource: 'document' | 'received'
  merchant?: string
  nit?: string
  paymentMethod?: string
  cardLast4?: string
  /**
   * Last 4 digits explicitly labelled as the user's ACCOUNT ("cuenta/cta …")
   * on the receipt — the only ending allowed to preselect a pocket. A bare
   * masked number or a card ending does not fill this field.
   */
  accountLast4?: string
  category?: string
  confidence: number
  evidence: {
    totalLineIndex?: number
    dateLineIndex?: number
    merchantLineIndex?: number
  }
  warnings: ReceiptWarning[]
}

export interface ReceiptIdentity {
  strongKey: string
  softKey: string
}

export interface ReceiptAnalyzeInput {
  text: string
  receivedAtISO: string
  todayISO: string
  source?: ReceiptSource
}

export type ReceiptAnalysis =
  | {
      status: 'accepted'
      observation: ReceiptObservation & { amount: number }
      draft: MovementDraft
      confidence: number
      identity: ReceiptIdentity
    }
  | {
      status: 'review'
      observation?: ReceiptObservation
      draft?: MovementDraft
      reason: ReceiptReviewReason
      confidence: number
      identity?: ReceiptIdentity
    }
  | {
      status: 'rejected'
      reason: ReceiptRejectReason
      confidence: number
    }

export interface ReceiptDuplicate {
  kind: 'receipt' | 'inbox' | 'ledger'
  id: string
}
