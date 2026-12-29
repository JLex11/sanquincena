import { recordExtraDebtPaymentInState } from './debtPayment'
import { appendLedgerEntry } from './ledger'
import { applyPocketDeltas, OPERATING_POCKET_ID, operatingPocket } from './pockets'
import { createPocketTransfer } from './pocketTransfer'
import type { FinancialState } from './types'

export type IncomeAllocationInput = {
  dateISO: string
  debt?: { debtId: string; amount: number }
  goal?: { goalId: string; amount: number }
} & (
  | { source?: 'income'; amount: number; title?: string; category?: string }
  | { source: 'operating' }
)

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
 * Only new income credits the operating pocket. Both sources apply the debt
 * payment and goal transfer together or reject the whole allocation.
 */
export function applyIncomeAllocation(
  state: FinancialState,
  input: IncomeAllocationInput,
  ids: IncomeAllocationIds,
): IncomeAllocationResult {
  const existing = input.source === 'operating'
  const amount = existing ? operatingPocket(state).balance : Math.round(input.amount)
  if (!existing && (!Number.isFinite(amount) || amount <= 0)) {
    return { ok: false, error: 'El ingreso debe ser mayor a $0.' }
  }
  const debtAmount = Math.round(input.debt?.amount ?? 0)
  const goalAmount = Math.round(input.goal?.amount ?? 0)
  if (![debtAmount, goalAmount].every((value) => Number.isSafeInteger(value) && value >= 0)) {
    return { ok: false, error: 'Revisa los montos del reparto.' }
  }
  if (existing && debtAmount + goalAmount === 0) {
    return { ok: false, error: 'Ingresa un abono o un aporte para repartir tu saldo.' }
  }
  if (debtAmount + goalAmount > amount) {
    if (existing) return { ok: false, error: 'El saldo de la cuenta operativa es insuficiente.' }
    return { ok: false, error: 'Lo que quieres repartir supera el ingreso.' }
  }

  let next = state
  if (!existing) {
    next = {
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
  }

  let appliedDebt = 0
  if (debtAmount > 0) {
    if (input.debt === undefined) {
      return { ok: false, error: 'Elige la deuda que quieres abonar.' }
    }
    const debt = next.debts.find((item) => item.id === input.debt!.debtId)
    if (!debt?.active || debt.balance <= 0) {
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
      income: existing ? 0 : amount,
      debt: appliedDebt,
      goal: appliedGoal,
      kept: amount - appliedDebt - appliedGoal,
    },
  }
}
