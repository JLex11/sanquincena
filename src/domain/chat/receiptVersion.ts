import { refundTotals, reversedLedgerIds } from '../ledger'
import type { FinancialState } from '../types'
import type { ChatReceipt } from './receipt'

// Storage may reconstruct objects in another property order. Compare the
// actual record, including the payment id that changes on a correction.
function fields(record: object | undefined) {
  return (
    record &&
    Object.entries(record)
      .filter(([, value]) => value !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  )
}

export function movementReceiptVersion(
  state: FinancialState,
  { undo }: ChatReceipt,
): string | undefined {
  if (
    undo.kind !== 'delete_rule' &&
    undo.kind !== 'register_and_pay' &&
    undo.kind !== 'unpay_occurrence'
  )
    return
  const key = undo.kind === 'delete_rule' ? undefined : undo.occurrenceKey
  const ruleId = undo.kind === 'unpay_occurrence' ? undo.occurrenceKey.slice(0, -11) : undo.ruleId
  const rule = state.rules.find((item) => item.id === ruleId)
  if (!rule) return
  const deletesRule = undo.kind !== 'unpay_occurrence'
  const version: unknown[] = [fields(rule)]
  if (key) {
    if (!state.paidOccurrenceKeys[key] || key.slice(0, -11) !== ruleId) return
    version.push(
      fields(state.paidOccurrenceSnapshots?.[key]),
      fields(state.paidOccurrenceAdjustments?.[key]),
      state.paidOccurrencePartials?.[key]?.length ?? 0,
      fields(state.exceptions[key]),
    )
  }

  // Undoing a registration also removes its schedule. Later payments or
  // exceptions on other dates must therefore protect the whole plan.
  if (
    deletesRule &&
    (Object.values(state.exceptions).some((e) => e.ruleId === ruleId && e.key !== key) ||
      Object.keys(state.paidOccurrenceKeys).some(
        (other) =>
          other !== key && state.paidOccurrenceKeys[other] && other.slice(0, -11) === ruleId,
      ))
  )
    return
  const refunds = refundTotals(state)
  const reversed = reversedLedgerIds(state)
  let lastPayment: string | undefined
  for (const entry of state.ledger ?? []) {
    if (!entry.occurrenceKey) continue
    if (entry.occurrenceKey !== key) {
      if (deletesRule && entry.occurrenceKey.slice(0, -11) === ruleId) return
      continue
    }
    if (refunds.has(entry.id)) return
    if (entry.kind === 'rule_payment' && !reversed.has(entry.id)) lastPayment = entry.id
  }
  if (key && !lastPayment) return
  if (lastPayment) version.push(lastPayment)
  return JSON.stringify(version)
}

export function isMovementReceiptCurrent(state: FinancialState, receipt: ChatReceipt): boolean {
  const kind = receipt.undo.kind
  if (kind !== 'delete_rule' && kind !== 'register_and_pay' && kind !== 'unpay_occurrence')
    return true
  return (
    !!receipt.movementVersion && receipt.movementVersion === movementReceiptVersion(state, receipt)
  )
}
