import { appendLedgerEntry, findOpenOccurrencePayment } from './ledger'
import { applyPocketDeltas } from './pockets'
import type { FinancialState, PocketDeltas, PocketId, TimelineEvent } from './types'

function ruleIdFromOccurrenceKey(key: string): string | undefined {
  if (key.length < 12 || key[key.length - 11] !== ':') return undefined
  return key.slice(0, -11)
}

/**
 * Changes the cash balance only for payments recorded since reconciliation.
 * Every transition also appends an immutable ledger entry, so deleting the
 * rule later never erases what actually moved.
 */
export function setOccurrencePaid(
  state: FinancialState,
  key: string,
  paid: boolean,
  event?: TimelineEvent,
  affectBalance = true,
  todayISO: string = event?.scheduledDateISO ?? state.anchorDateISO,
): FinancialState {
  const wasPaid = state.paidOccurrenceKeys[key] === true
  if (paid === wasPaid) return state
  if (paid && (event?.source !== 'rule' || event.skipped)) return state

  const paidOccurrenceKeys = { ...state.paidOccurrenceKeys }
  const paidOccurrenceAdjustments = { ...state.paidOccurrenceAdjustments }
  const paidOccurrenceSnapshots = { ...state.paidOccurrenceSnapshots }
  const ruleId = ruleIdFromOccurrenceKey(key)
  let adjustment = 0
  let pocketId: PocketId = 'operating'

  if (paid && event) {
    paidOccurrenceKeys[key] = true
    adjustment = affectBalance ? event.amount : 0
    pocketId = event.pocketId
    paidOccurrenceAdjustments[key] = { pocketId, amount: adjustment }
    paidOccurrenceSnapshots[key] = {
      title: event.title,
      category: event.category,
      kind: event.kind === 'income' ? 'income' : 'expense',
      amount: event.amount,
      pocketId: event.pocketId,
      scheduledDateISO: event.scheduledDateISO,
      paidAtISO: todayISO,
    }
  } else {
    const recorded = paidOccurrenceAdjustments[key]
    const snapshot = paidOccurrenceSnapshots[key]
    delete paidOccurrenceKeys[key]
    if (recorded) {
      adjustment = -recorded.amount
      pocketId = recorded.pocketId
    } else if (snapshot) {
      pocketId = snapshot.pocketId
    }
    delete paidOccurrenceAdjustments[key]
    delete paidOccurrenceSnapshots[key]

    if (recorded || snapshot) {
      const reversal = findOpenOccurrencePayment(state, key)
      const deltas: PocketDeltas = adjustment !== 0 ? { [pocketId]: adjustment } : {}
      const next: FinancialState = {
        ...state,
        paidOccurrenceKeys,
        paidOccurrenceAdjustments,
        paidOccurrenceSnapshots,
        pockets: applyPocketDeltas(state.pockets, deltas),
      }
      return appendLedgerEntry(next, {
        kind: 'rule_payment_reversal',
        effectiveDateISO: todayISO,
        recordedDateISO: todayISO,
        amount: snapshot ? -snapshot.amount : -adjustment,
        pocketDeltas: deltas,
        cashAffected: adjustment !== 0,
        title: snapshot?.title ?? 'Pago revertido',
        category: snapshot?.category ?? 'Movimientos',
        ...(ruleId !== undefined ? { sourceId: ruleId } : {}),
        occurrenceKey: key,
        ...(reversal ? { reversesId: reversal.id } : {}),
      })
    }

    return {
      ...state,
      paidOccurrenceKeys,
      paidOccurrenceAdjustments,
      paidOccurrenceSnapshots,
    }
  }

  const deltas: PocketDeltas = adjustment !== 0 ? { [pocketId]: adjustment } : {}
  const next: FinancialState = {
    ...state,
    paidOccurrenceKeys,
    paidOccurrenceAdjustments,
    paidOccurrenceSnapshots,
    pockets: applyPocketDeltas(state.pockets, deltas),
  }

  if (!event) return next

  return appendLedgerEntry(next, {
    kind: 'rule_payment',
    effectiveDateISO: todayISO,
    recordedDateISO: todayISO,
    amount: event.amount,
    pocketDeltas: deltas,
    cashAffected: affectBalance && adjustment !== 0,
    title: event.title,
    category: event.category,
    ...(ruleId !== undefined ? { sourceId: ruleId } : {}),
    occurrenceKey: key,
  })
}
