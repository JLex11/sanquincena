import type { ChatAnswer, QueryReferenceKind, QuerySpec } from '../../domain/chat/query/types'
import type { ChatReceipt } from '../../domain/chat/receipt'
import type { MovementCardModel } from '../../domain/chat/session'
import type { ChatCardFlight } from './components/chatLayout'

/** One row of the live conversation. Persisted form lives in domain/chat/session. */
/** A read-only block of an archived conversation shown above the active one. */
export interface ChatHistoryBlock {
  id: string
  updatedAtISO: string
  turns: AssistantTurn[]
}

export type AssistantTurn =
  | { id: string; kind: 'user'; text: string }
  | {
      id: string
      kind: 'receipt'
      receipt: ChatReceipt
      label: string
      undone: boolean
      /** Loaded from the archive: the card is a record, not an action. */
      historical?: boolean
      /** Answer card refreshed after marking this receipt's occurrence paid. */
      refreshTurnId?: string
      /** Preview position when the receipt replaced it; drives the entry flight. */
      enterFrom?: ChatCardFlight
      /** Movement content kept from the preview so the receipt renders the same card. */
      movement?: MovementCardModel
    }
  | {
      id: string
      kind: 'answer'
      answer: ChatAnswer
      query: QuerySpec
      queryText: string
      /** Store revision used to compute this frozen answer. */
      stateRevision: number
      /** Triage snapshot revision for inbox/receipts answers; absent for money answers. */
      triageRevision?: string
      /** How this answer referred to an earlier query, when it did. */
      reference?: QueryReferenceKind
    }
  | {
      id: string
      kind: 'note'
      tone?: 'neutral' | 'warning' | 'error'
      title: string
      body: string
      /** A failed registration can be retried from this note (in-memory only). */
      retryable?: boolean
    }
  | {
      id: string
      kind: 'receipts'
      /** Queue items attached in this turn; the card reads their live state. */
      itemIds: string[]
    }
