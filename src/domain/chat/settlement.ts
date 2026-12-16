import type { FinancialState } from '../types'

export interface SettlementDraft {
  direction: 'collect' | 'pay'
  party?: string
  cardOnly?: boolean
  mode?: 'installment' | 'full' | 'half' | 'extra' | 'minimum' | 'statement'
  amount?: number
  dateISO: string
  pocketId?: string
  affectsCash: boolean
  targetId?: string
  /** An installment selected from a previous answer cannot roll over to the next one. */
  expectedDueDateISO?: string
  refreshTurnId?: string
  allocations?: SettlementPart[]
  extraIncome?: number
  independent?: boolean
  issue?: string
}
export interface SettlementPart {
  id: string
  amount: number
}
export interface SettlementOrder {
  direction: SettlementDraft['direction']
  parts: SettlementPart[]
  extraIncome?: number
  extraPrincipal?: boolean
  dateISO: string
  pocketId: string
  affectsCash: boolean
}
export type SettlementResult =
  | { ok: false; error: string }
  | { ok: true; state: FinancialState; principal: number; interest: number; remaining: number }
export interface SettlementReview {
  title: string
  prompt?: string
  choices: { label: string; patch: Partial<SettlementDraft> }[]
  /** Editable distribution across accounts of the same party. */
  rows?: { id: string; label: string; balance: number; amount: number }[]
  order?: SettlementOrder
  before?: number
  remaining?: number
  interest?: number
  principal?: number
  warning?: string
}
