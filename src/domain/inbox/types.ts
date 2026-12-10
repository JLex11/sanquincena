import type { MovementDraft } from '../chat/types'

export type IssuerId =
  | 'bancolombia'
  | 'nequi'
  | 'nu'
  | 'daviplata'
  | 'davivienda'
  | 'bogota'
  | 'bbva'
  | 'colpatria'
  | 'falabella'
  | 'sistecredito'
  | 'google_wallet'
  | 'generic'
export type MessageSource = 'notification' | 'paste'
export type TransactionDirection = 'expense' | 'income'
export type Currency = 'COP' | 'USD' | 'EUR' | 'OTHER'

export type TransactionType =
  | 'purchase'
  | 'income'
  | 'withdrawal'
  | 'transfer_out'
  | 'transfer_in'
  | 'card_payment'
  | 'refund'

export interface TextSpan {
  start: number
  end: number
}

export interface MessageEnvelope {
  id: string
  source: MessageSource
  /** Hint provided by the native layer, for example the Android package label. */
  issuerHint?: string
  title?: string
  body: string
  receivedAtISO: string
}

export type EngineWarning =
  | 'amount_ambiguous'
  | 'merchant_missing'
  | 'date_from_received'
  | 'direction_assumed'
  | 'currency_unsupported'
  | 'installment_amount'
  | 'balance_matches_amount'
  | 'external_transfer'

export type RejectReason =
  | 'otp'
  | 'marketing'
  | 'login'
  | 'reminder'
  | 'balance_only'
  | 'statement'
  | 'not_transaction'
  | 'invalid_amount'

export type ReviewReason =
  | 'ambiguous_amount'
  | 'direction_unknown'
  | 'card_payment'
  | 'foreign_currency'
  | 'missing_merchant'
  | 'installment_amount'
  | 'low_confidence'
  | 'external_transfer'
  | 'future_date'

export interface TransactionObservation {
  issuerId: IssuerId
  type: TransactionType
  direction: TransactionDirection
  amount: number
  currency: Currency
  occurredAtISO: string
  dateSource: 'message' | 'received'
  merchant?: string
  concept?: string
  payer?: string
  location?: string
  accountLast4?: string
  /**
   * Where `accountLast4` came from: a credit/debit CARD ending, the user's
   * own ACCOUNT ending ("desde tu cuenta"), or a bare masked number with no
   * label. Only 'account' may identify a pocket; card endings are not
   * account numbers and a bare mask may belong to the counterparty.
   */
  accountLast4Provenance?: 'credit' | 'debit' | 'account' | 'masked'
  counterpartyAccount?: string
  cardKind?: 'debit' | 'credit'
  balanceAfter?: number
  reference?: string
  isInstallment: boolean
  installmentsCount?: number
  confidence: number
  evidence: {
    amount: TextSpan
    merchant?: TextSpan
    date?: TextSpan
    balance?: TextSpan
  }
  warnings: EngineWarning[]
}

export interface IdentityKeys {
  strongKey: string
  softKey: string
}

export type EngineResult =
  | {
      status: 'accepted'
      observation: TransactionObservation
      draft: MovementDraft
      confidence: number
      identity: IdentityKeys
    }
  | {
      status: 'review'
      observation?: TransactionObservation
      draft?: MovementDraft
      reason: ReviewReason
      confidence: number
      identity?: IdentityKeys
    }
  | { status: 'rejected'; reason: RejectReason; confidence: number }

export interface AnalyzeOptions {
  /** Used only to resolve relative dates and an invalid receivedAtISO. */
  todayISO?: string
}
