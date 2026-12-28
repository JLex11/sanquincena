import type { MovementDraft } from '../chat/types'
import type { FinancialState } from '../types'
import type { InboxActionPlan } from './actionable'
import { captureDefaults } from './captureDefaults'
import { matchCreditCardForObservation } from './cardMatch'
import type { InboxItem } from './inboxItem'
import { findInboxLedgerDuplicate } from './ledgerDuplicate'
import type { TransactionObservation } from './types'

/** Check only facts which can change the action shown, not unrelated ledger writes. */
export function inboxConfirmationChanged(input: {
  displayed: FinancialState
  current: FinancialState
  observation: TransactionObservation
  draft?: MovementDraft
  todayISO: string
  affectsCash?: boolean
  pocketId?: string
  reviewedDraft?: boolean
  bankMatch?: boolean
  linkedCollection?: boolean
  receivableCollection?: boolean
  cardId?: string
}): boolean {
  const { displayed, current, observation } = input
  const movesCash = !input.linkedCollection && input.affectsCash !== false
  if (
    movesCash &&
    (displayed.lastReconciledAt !== current.lastReconciledAt ||
      observation.occurredAtISO >= displayed.anchorDateISO !==
        observation.occurredAtISO >= current.anchorDateISO)
  )
    return true

  if (input.cardId) {
    const before = matchCreditCardForObservation(displayed.debts, observation)?.id
    const after = matchCreditCardForObservation(current.debts, observation)?.id
    if (before !== after || after !== input.cardId) return true
  }
  if (
    input.draft &&
    !input.reviewedDraft &&
    !input.bankMatch &&
    !input.linkedCollection &&
    !input.receivableCollection
  ) {
    const before = captureDefaults(displayed, input.todayISO, input.draft, observation)
    const after = captureDefaults(current, input.todayISO, input.draft, observation)
    if (
      before.category !== after.category ||
      (input.pocketId === undefined && before.pocketId !== after.pocketId)
    )
      return true
  }
  return false
}

/** Never clear generic/foreign markers on merely missing data. */
export function hideReversedLedgerMarker(item: InboxItem, state: FinancialState): InboxItem {
  const ref = item.duplicateOf
  if (ref?.kind !== 'movement' || !ref.id) return item
  const id = ref.id.startsWith('ledger:') ? ref.id.slice(7) : ref.id
  const original = state.ledger?.find((entry) => entry.id === id && entry.kind === 'rule_payment')
  const reversed =
    original &&
    state.ledger?.some((entry) => entry.kind === 'rule_payment_reversal' && entry.reversesId === id)
  const observation = item.result.status === 'rejected' ? undefined : item.result.observation
  if (
    !reversed ||
    !original ||
    (!ref.id.startsWith('ledger:') &&
      findInboxLedgerDuplicate({ ...state, ledger: [original] }, observation)?.id !== id) ||
    findInboxLedgerDuplicate(state, observation)
  )
    return item
  const { duplicateOf: _discarded, ...rest } = item
  return rest
}

export function ledgerDuplicateRequiresReview(
  duplicate: unknown,
  allowDuplicate: boolean | undefined,
  bankMatchKind: string | undefined,
): boolean {
  return !!duplicate && !allowDuplicate && bankMatchKind !== 'existing'
}

export function sameQuickPromptPlan(plan: InboxActionPlan, shown: InboxActionPlan): boolean {
  return (
    plan.affectsCash === shown.affectsCash &&
    plan.pocketId === shown.pocketId &&
    plan.cardPurchase?.debtId === shown.cardPurchase?.debtId &&
    plan.cardPurchase?.installmentsTotal === shown.cardPurchase?.installmentsTotal &&
    plan.cardPayment?.debtId === shown.cardPayment?.debtId
  )
}

/** The undo closure inspects the rendered state; it must not use a newer snapshot. */
export function inboxUndoRequiresRefresh(
  displayed: FinancialState,
  current: FinancialState,
): boolean {
  return displayed !== current
}
