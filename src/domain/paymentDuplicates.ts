import { stripAccents } from './chat/normalize'
import { ledgerEntriesOverlappingRange, ledgerPrimaryPocketId, reversedLedgerIds } from './ledger'
import { editableLedgerPayments } from './recordedEdit'
import type { FinancialState, LedgerEntry, MovementRule } from './types'

export function alreadyRecorded(
  state: FinancialState,
  input: Pick<MovementRule, 'title' | 'amount' | 'kind' | 'pocketId'>,
  dateISO: string,
) {
  if (!Number.isFinite(input.amount) || input.amount <= 0) return
  const amount = input.kind === 'expense' ? -input.amount : input.amount
  const name = input.title.trim().toLowerCase()
  const reversed = reversedLedgerIds(state)
  return ledgerEntriesOverlappingRange(state, dateISO, dateISO).find((entry) => {
    const key = entry.occurrenceKey
    if (
      !key ||
      entry.kind !== 'rule_payment' ||
      entry.amount !== amount ||
      reversed.has(entry.id) ||
      !state.paidOccurrenceKeys[key] ||
      state.paidOccurrencePartials?.[key]?.length
    )
      return false
    const pocket = ledgerPrimaryPocketId(entry) ?? state.paidOccurrenceSnapshots?.[key]?.pocketId
    return pocket === input.pocketId && (!name || entry.title.trim().toLowerCase() === name)
  })
}

interface Candidate {
  id: string
  key: string
  title: string
  dateISO: string
  once: boolean
}

/** The newest receipt comes first. Matching payments are suggestions, never an instruction to erase. */
export function duplicatePaymentGroups(
  state: FinancialState,
  todayISO: string,
  adjustment?: { pocketId: string; delta: number; earliest: string },
) {
  const groups = new Map<string, Candidate[]>()
  const include = (entry: LedgerEntry) =>
    entry.cashAffected &&
    entry.amount !== 0 &&
    entry.effectiveDateISO <= todayISO &&
    (!adjustment ||
      (entry.effectiveDateISO >= adjustment.earliest &&
        entry.amount === -adjustment.delta &&
        entry.pocketDeltas[adjustment.pocketId] === entry.amount))
  for (const { payment, rule, key } of editableLedgerPayments(state, include)) {
    const { effectiveDateISO: dateISO, amount } = payment
    const once = rule.frequency === 'once'
    if (adjustment && !once) continue
    const name = stripAccents(rule.title).trim().toLowerCase().replace(/\s+/g, ' ')
    if (!name) continue
    const identity = JSON.stringify([dateISO, rule.pocketId, amount, name])
    const group = groups.get(identity) ?? []
    group.push({ id: payment.id, key, title: rule.title, dateISO, once })
    groups.set(identity, group)
  }
  // Two scheduled occurrences may legitimately be settled on the same day.
  return [...groups.values()].filter((group) => group.length > 1 && group.some((item) => item.once))
}

export function paymentDuplicates(state: FinancialState, todayISO: string): string[][] {
  return duplicatePaymentGroups(state, todayISO).map((group) => group.map((item) => item.id))
}
