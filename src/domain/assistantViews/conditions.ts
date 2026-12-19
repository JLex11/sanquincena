import type { ChatAnswer } from '../chat/query/types'

type DebtsAnswerData = Extract<ChatAnswer, { kind: 'debts' }>

/** Pure data rule: the debt plan link requires at least one payable balance. */
export function hasPayableDebtBalance(answer: DebtsAnswerData): boolean {
  return answer.rows.some((row) => Number.isFinite(row.balance) && row.balance > 0)
}
