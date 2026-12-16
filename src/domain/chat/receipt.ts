import type { PocketId } from '../types'

/**
 * Inverse operation behind a chat receipt. Stored with the conversation so a
 * historical receipt can be recognized without being actionable.
 */
export type ChatUndo =
  | { kind: 'undo_settlement'; id: string }
  | { kind: 'delete_rule'; ruleId: string }
  | { kind: 'unpay_occurrence'; occurrenceKey: string }
  | { kind: 'register_and_pay'; ruleId: string; occurrenceKey: string }
  | { kind: 'uncollect_receivable'; receivableId: string }
  | { kind: 'undo_debt_installment'; debtId: string }
  | { kind: 'reverse_transfer'; from: PocketId; to: PocketId; amount: number }

export interface ChatReceipt {
  /** Record version at confirmation. Older receipts remain readable. */
  movementVersion?: string
  summary: string
  undo: ChatUndo
  /** Frozen when the action succeeds, including names that may later change. */
  operation?: {
    label: string
    amount: number
    title: string
    detail?: string
    positive?: boolean
    destination?: string
  }
  undoneDetail?: string
  /** Rule behind the receipt, so it can offer an edit action while it stands. */
  ruleId?: string
  /** Present on a freshly registered plan that can still be paid from the receipt. */
  markPaid?: { ruleId: string; occurrenceKey: string }
}
