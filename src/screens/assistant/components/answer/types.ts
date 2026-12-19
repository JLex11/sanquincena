import type {
  AnswerEvent,
  AnswerFilter,
  AnswerReceivableRow,
  QuerySpec,
} from '../../../../domain/chat/query/types'

export type AnswerSuggestionHandler = (patch: Partial<QuerySpec>) => void
export type AnswerFilterHandler = (filter: AnswerFilter) => void
export type AnswerMarkPaidHandler = (event: AnswerEvent) => void
export type AnswerCollectReceivableHandler = (row: AnswerReceivableRow) => void
export type AnswerPayDebtHandler = (debtId: string, dateISO: string) => void
export type AnswerOpenInboxHandler = () => void
export type AnswerOpenReceiptsHandler = () => void
export type AnswerOpenReceiptHandler = (itemId: string) => void

export type AnswerUndoReceivableHandler = (receivableId: string) => void
export type AnswerUndoDebtPaymentHandler = () => void

export interface AnswerHandlers {
  onSuggestion?: AnswerSuggestionHandler
  onOpenFilter?: AnswerFilterHandler
  onMarkPaid?: AnswerMarkPaidHandler
  onUndoEventPaid?: AnswerMarkPaidHandler
  /** Keys of events paid inline from this card so they stay checked and can be unchecked to undo. */
  inlinePaidKeys?: Readonly<Record<string, unknown>>
  onCollectReceivable?: AnswerCollectReceivableHandler
  /** Receivables collected inline from this card (keyed by receivableId) so rows stay visible and undoable. */
  inlineCollections?: Readonly<Record<string, { readonly partial: boolean }>>
  onUndoReceivable?: AnswerUndoReceivableHandler
  onPayDebt?: AnswerPayDebtHandler
  /** Last debt installment paid inline from this card so it shows status + Undo in-place. */
  inlineDebtPayment?: { readonly summary: string }
  onUndoDebtPayment?: AnswerUndoDebtPaymentHandler
  onOpenInbox?: AnswerOpenInboxHandler
  onOpenReceipts?: AnswerOpenReceiptsHandler
  onOpenReceipt?: AnswerOpenReceiptHandler
}
