import { recordExtraDebtPaymentInState } from './debtPayment'
import { appendLedgerEntry } from './ledger'
import { applyPocketDeltas, OPERATING_POCKET_ID } from './pockets'
import { createPocketTransfer } from './pocketTransfer'
import type { FinancialState } from './types'

export interface IncomeAllocationInput {
  amount: number
  dateISO: string
  /** Label stored in the ledger, e.g. "Prima" or "Ingreso extra". */
  title?: string
  category?: string
  debt?: { debtId: string; amount: number }
  goal?: { goalId: string; amount: number }
}

export interface IncomeAllocationApplied {
  income: number
  debt: number
  goal: number
  /** Money that stays in the operating pocket. */
  kept: number
}

export type IncomeAllocationResult =
  | { ok: true; state: FinancialState; applied: IncomeAllocationApplied }
  | { ok: false; error: string }

export interface IncomeAllocationIds {
  debtRecordId: string
  transferId: string
}

/**
 * One atomic income event: the money lands in the operating pocket, then pays
 * a debt and/or contributes to a goal. Any invalid target rejects the whole
 * allocation, so the ledger never records a half-applied plan.
 */
export function applyIncomeAllocation(
  state: FinancialState,
  input: IncomeAllocationInput,
  ids: IncomeAllocationIds,
): IncomeAllocationResult {
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    return { ok: false, error: 'El ingreso debe ser mayor a $0.' }
  }
  const amount = Math.round(input.amount)
  const debtAmount = Math.max(0, Math.round(input.debt?.amount ?? 0))
  const goalAmount = Math.max(0, Math.round(input.goal?.amount ?? 0))
  if (debtAmount + goalAmount > amount) {
    return { ok: false, error: 'Lo que quieres repartir supera el ingreso.' }
  }

  let next: FinancialState = {
    ...state,
    initialized: true,
    pockets: applyPocketDeltas(state.pockets, { [OPERATING_POCKET_ID]: amount }),
  }
  next = appendLedgerEntry(next, {
    kind: 'rule_payment',
    effectiveDateISO: input.dateISO,
    recordedDateISO: input.dateISO,
    amount,
    pocketDeltas: { [OPERATING_POCKET_ID]: amount },
    cashAffected: true,
    title: input.title?.trim() || 'Ingreso extra',
    category: input.category?.trim() || 'Ingresos',
  })

  let appliedDebt = 0
  if (debtAmount > 0) {
    if (input.debt === undefined) {
      return { ok: false, error: 'Elige la deuda que quieres abonar.' }
    }
    const debt = next.debts.find((item) => item.id === input.debt!.debtId)
    if (!debt || !debt.active || debt.balance <= 0) {
      return { ok: false, error: 'La deuda elegida no está activa.' }
    }
    const result = recordExtraDebtPaymentInState(
      next,
      debt.id,
      debtAmount,
      input.dateISO,
      ids.debtRecordId,
      true,
    )
    if (result.ok === false) return result
    next = result.state
    appliedDebt = result.record.amount
  }

  let appliedGoal = 0
  if (goalAmount > 0) {
    if (input.goal === undefined) {
      return { ok: false, error: 'Elige la meta que quieres alimentar.' }
    }
    const goal = (next.goals ?? []).find(
      (item) => item.id === input.goal!.goalId && item.status === 'active',
    )
    if (goal === undefined) {
      return { ok: false, error: 'La meta elegida no está activa.' }
    }
    const transfer = createPocketTransfer(
      next,
      {
        from: OPERATING_POCKET_ID,
        to: goal.pocketId,
        amount: goalAmount,
        dateISO: input.dateISO,
        note: `Meta: ${goal.title}`,
      },
      ids.transferId,
      input.dateISO,
    )
    if (transfer.ok === false) return { ok: false, error: transfer.error }
    next = transfer.state
    appliedGoal = goalAmount
  }

  return {
    ok: true,
    state: next,
    applied: {
      income: amount,
      debt: appliedDebt,
      goal: appliedGoal,
      kept: amount - appliedDebt - appliedGoal,
    },
  }
}
