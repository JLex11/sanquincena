import { reverseDebtInstallment } from './debtPayment'
import { findOpenDebtPayment, reversedLedgerIds } from './ledger'
import type { FinancialState, LedgerEntry } from './types'

export function debtGroupForEntry(state: FinancialState, ref: string | LedgerEntry) {
  const entry = typeof ref === 'string' ? state.ledger?.find((e) => e.id === ref) : ref
  if (entry?.kind !== 'debt_payment' || !entry.sourceRecordId) return
  return state.debts
    .find((d) => d.id === entry.sourceId)
    ?.payments?.find((p) => p.id === entry.sourceRecordId)?.bankGroupId
}

export function allDebtGroupPayments(state: FinancialState, groupId: string) {
  return state.debts.flatMap((debt) =>
    (debt.payments ?? [])
      .filter((payment) => payment.bankGroupId === groupId)
      .map((payment) => ({ debtId: debt.id, payment })),
  )
}

export function debtGroupPayments(state: FinancialState, groupId: string) {
  return allDebtGroupPayments(state, groupId).filter((row) => !row.payment.reversed)
}

// The inbox receipt and learned associations keep their original ledger IDs.
export function currentDebtEntries(state: FinancialState, ids: readonly string[]) {
  const groupId = ids[0] && debtGroupForEntry(state, ids[0])
  if (!groupId) return
  const entries = debtGroupEntries(state, groupId)
  if (
    !entries ||
    ids.length !== entries.original.length ||
    !entries.original.every((e) => ids.includes(e.id))
  )
    return
  return entries.current
}

function debtGroupEntries(state: FinancialState, groupId: string) {
  const rows = allDebtGroupPayments(state, groupId)
  const active = rows.filter((r) => !r.payment.reversed)
  const revision = active[0]?.payment.bankRevision ?? 0
  const original: LedgerEntry[] = []
  const current: LedgerEntry[] = []
  const indexed = new Map(rows.map((row) => [row.payment.id, row]))
  const reversed = reversedLedgerIds(state)
  if (
    !active.length ||
    new Set(active.map((r) => r.debtId)).size !== active.length ||
    indexed.size !== rows.length
  )
    return
  for (const entry of state.ledger ?? []) {
    if (entry.kind !== 'debt_payment' || !entry.sourceRecordId) continue
    const row = indexed.get(entry.sourceRecordId)
    if (!row) {
      if (
        entry.sourceRecordId.startsWith(`${groupId}:`) &&
        /^(?:r\d+:)?\d+$/.test(entry.sourceRecordId.slice(groupId.length + 1))
      )
        return
      continue
    }
    const { payment, debtId } = row
    if (
      debtId !== entry.sourceId ||
      !!payment.reversed !== reversed.has(entry.id) ||
      (payment.reversed && (payment.bankRevision ?? 0) >= revision) ||
      payment.payment !== -entry.amount ||
      payment.paidDateISO !== entry.effectiveDateISO
    )
      return
    if (!payment.bankRevision) original.push(entry)
    if (!payment.reversed) {
      if ((payment.bankRevision ?? 0) !== revision) return
      current.push(entry)
    }
    indexed.delete(payment.id)
  }
  const total = (entries: LedgerEntry[]) => entries.reduce((sum, e) => sum + e.amount, 0)
  if (indexed.size || original.length < 2 || total(original) !== total(current)) return
  return { original, current }
}

/** Only publish the resulting state if every installment can still be undone. */
export function undoDebtPayment(
  state: FinancialState,
  debtId: string,
  today: string,
  paymentId?: string,
  entryIds?: readonly string[],
  correcting = false,
): ReturnType<typeof reverseDebtInstallment> {
  const groupId =
    paymentId &&
    state.debts.find((debt) => debt.id === debtId)?.payments?.find((p) => p.id === paymentId)
      ?.bankGroupId
  const invalid = { ok: false as const, error: 'El reparto cambió. Revisa los pagos en Deudas.' }
  if (!groupId) return entryIds ? invalid : reverseDebtInstallment(state, debtId, today, paymentId)
  const parts = debtGroupPayments(state, groupId)
  if (
    !parts.some((row) => row.debtId === debtId && row.payment.id === paymentId) ||
    !debtGroupEntries(state, groupId) ||
    (entryIds !== undefined && (!Array.isArray(entryIds) || entryIds.length !== parts.length))
  )
    return invalid
  let next = state
  for (const part of parts) {
    const entry = findOpenDebtPayment(state, part.debtId, part.payment.id)
    if (!entry || (entryIds && !entryIds.includes(entry.id))) return invalid
    const result = reverseDebtInstallment(
      next,
      part.debtId,
      today,
      part.payment.id,
      groupId,
      correcting,
    )
    if (!result.ok) return result
    next = result.state
  }
  return { ok: true, state: next }
}
