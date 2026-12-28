import type { LedgerEntry } from '../../domain/types'

export interface AllocationDraft {
  amount: number
  dateISO: string
  debtId: string
  debtAmount: number
  goalId: string
  goalAmount: number
}

/** Same amount and effective date are only a clue, never proof of duplication. */
export function possibleRecordedIncome(
  ledger: readonly LedgerEntry[],
  amount: number,
  dateISO: string,
): LedgerEntry[] {
  if (!Number.isFinite(amount) || amount <= 0) return []
  const reversed = new Set(
    ledger
      .filter((entry) => entry.kind === 'rule_payment_reversal' && entry.reversesId)
      .map((entry) => entry.reversesId),
  )
  return ledger.filter(
    (entry) =>
      entry.kind === 'rule_payment' &&
      entry.amount === Math.round(amount) &&
      entry.effectiveDateISO === dateISO &&
      !reversed.has(entry.id),
  )
}

/** Bind the acknowledgement to both the draft and the currently matching entries. */
export function allocationConfirmationKey(
  draft: AllocationDraft,
  matches: readonly LedgerEntry[],
): string | undefined {
  if (!matches.length) return undefined
  return JSON.stringify([
    draft.amount,
    draft.dateISO,
    draft.debtId,
    draft.debtAmount,
    draft.goalId,
    draft.goalAmount,
    matches.map((entry) => entry.id).sort(),
  ])
}

export function allocationConfirmationDecision(
  currentKey: string | undefined,
  acknowledgedKey: string | undefined,
): 'warn' | 'proceed' {
  return currentKey !== undefined && currentKey !== acknowledgedKey ? 'warn' : 'proceed'
}
