import type { SettlementDraft, SettlementReview } from '../../domain/chat/settlement'
import { reviewSettlement } from '../../domain/chat/settlementReview'
import type { FinancialState } from '../../domain/types'
import { findChatSettlementDuplicate } from '../../state/chatSettlement'

export function reviewChatSettlement(
  draft: SettlementDraft,
  state: FinancialState,
  todayISO: string,
): SettlementReview {
  const review = reviewSettlement(draft, state, todayISO)
  const order = review.order
  if (!order) return review
  const duplicate = findChatSettlementDuplicate(state, order)
  if (!duplicate) return review
  const source =
    duplicate.sourceKind === 'receipt'
      ? 'un comprobante'
      : duplicate.sourceKind === 'inbox'
        ? 'el Buzón'
        : 'el Asistente'
  return {
    ...review,
    warning: [
      review.warning,
      `Hay un registro similar desde ${source}. Comprueba que sea otra operación.`,
    ]
      .filter(Boolean)
      .join(' '),
  }
}
