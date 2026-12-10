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

export interface AnswerHandlers {
  onSuggestion?: AnswerSuggestionHandler
  onOpenFilter?: AnswerFilterHandler
  onMarkPaid?: AnswerMarkPaidHandler
  onCollectReceivable?: AnswerCollectReceivableHandler
  onPayDebt?: AnswerPayDebtHandler
  onOpenInbox?: AnswerOpenInboxHandler
  onOpenReceipts?: AnswerOpenReceiptsHandler
  onOpenReceipt?: AnswerOpenReceiptHandler
}
