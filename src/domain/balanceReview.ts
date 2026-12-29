import { captureHistory } from './captureHistory'
import { addDaysISO } from './format'
import { inboxPromptEligibility, resolveInboxAction } from './inbox/actionable'
import { bankMatches } from './inbox/bankResolution'
import { collectionLinks } from './inbox/collectionLinks'
import type { InboxItem, InboxRegistration } from './inbox/inboxItem'
import { matchPocketForObservation } from './inbox/pocketMatch'
import { getLedger } from './ledger'
import { duplicatePaymentGroups } from './paymentDuplicates'
import { OPERATING_POCKET_ID } from './pockets'
import { type ReceiptCandidate, reviewReceipt } from './receipt/confirmationSafety'
import type { ReceiptDuplicate } from './receipt/types'
import { removeRecording } from './recordedEdit'
import { isValidISODate } from './recurrence/cadence'
import type { FinancialState } from './types'

export type BalanceReview = { title: string; dateISO: string; amount: number } & (
  | { kind: 'duplicate'; occurrenceKey: string }
  | { kind: 'inbox' | 'receipt'; itemId: string }
)

interface ReviewReceipt extends ReceiptCandidate {
  registration?: InboxRegistration
  duplicateOf?: ReceiptDuplicate
  awaitingDestination?: boolean
}

/** delta is the real balance minus the recorded one. Only suggest actions
 * whose entire cash effect would explain that difference. */
export function balanceReview(
  state: FinancialState,
  items: readonly InboxItem[],
  pocketId: string,
  delta: number,
  todayISO: string,
  receipts: readonly ReviewReceipt[] = [],
): BalanceReview[] {
  if (
    !Number.isSafeInteger(delta) ||
    !delta ||
    !state.pockets.some((p) => p.id === pocketId && !p.archived)
  )
    return []
  const earliest = addDaysISO(todayISO, -29)
  const recent = (date: string) => date >= earliest && date <= todayISO && isValidISODate(date)
  const matches: BalanceReview[] = []
  const amount = Math.abs(delta)
  const copies = duplicatePaymentGroups(state, todayISO, { pocketId, delta, earliest })
    .map((group) => group[0]!)
    .sort((a, b) => b.dateISO.localeCompare(a.dateISO))
  for (const { key, title, dateISO } of copies) {
    if (!recent(dateISO)) continue
    const preview = removeRecording(state, key, todayISO)
    const exact = state.pockets.every(
      (p) =>
        preview.pockets.find((next) => next.id === p.id)?.balance ===
        p.balance + (p.id === pocketId ? delta : 0),
    )
    if (exact) matches.push({ kind: 'duplicate', title, dateISO, amount, occurrenceKey: key })
    if (matches.length === 3) break
  }
  for (const item of items) {
    if (
      item.status !== 'pending' ||
      item.registration ||
      item.duplicateOf ||
      item.result.status !== 'accepted'
    )
      continue
    const obs = item.result.observation
    const dateISO = obs.occurredAtISO
    if (
      !recent(dateISO) ||
      obs.amount !== amount ||
      (obs.direction === 'income') !== delta > 0 ||
      obs.cardKind === 'credit' ||
      obs.type === 'card_payment' ||
      obs.type === 'refund'
    )
      continue
    const view = resolveInboxAction(item, {
      pockets: state.pockets,
      debts: state.debts,
      receivables: state.receivables,
      anchorDateISO: state.anchorDateISO,
      capture: { state, todayISO },
      hasBankMatch: (observation) => bankMatches(state, observation).length > 0,
      hasRecordedCollection: (amount, date) => collectionLinks(state, amount, date).length > 0,
    })
    if (
      !view.affectsCash ||
      !view.draft?.title ||
      !inboxPromptEligibility(item, view).eligible ||
      (obs.accountLast4Provenance === 'account' && !view.matchedPocket) ||
      (view.plan?.pocketId ?? view.draft.pocketId) !== pocketId
    )
      continue
    matches.push({ kind: 'inbox', title: view.draft.title, dateISO, amount, itemId: item.id })
  }
  const ledger = getLedger(state)
  for (const item of receipts) {
    if (
      item.status !== 'review' ||
      item.registration ||
      item.duplicateOf ||
      item.awaitingDestination ||
      item.analysis?.status !== 'accepted'
    )
      continue
    const { observation: obs, draft } = item.analysis
    // Historical receipt storage validates the analysis status only.
    if (!obs || !draft || typeof draft.title !== 'string') continue
    const dateISO = obs.occurredAtISO
    const title = draft.title.trim()
    if (
      !title ||
      obs.currency !== 'COP' ||
      obs.kind !== (delta > 0 ? 'income' : 'purchase') ||
      obs.direction !== (delta > 0 ? 'income' : 'expense') ||
      obs.paymentMethod === 'Tarjeta crédito' ||
      obs.dateSource !== 'document' ||
      !Array.isArray(obs.warnings) ||
      obs.warnings.includes('date_ambiguous') ||
      obs.warnings.includes('total_ambiguous') ||
      obs.warnings.includes('possible_duplicate') ||
      (obs.accountLast4 !== undefined && typeof obs.accountLast4 !== 'string') ||
      typeof dateISO !== 'string' ||
      !recent(dateISO) ||
      dateISO < state.anchorDateISO ||
      obs.amount !== amount ||
      draft.amount !== amount ||
      draft.kind !== obs.direction ||
      draft.startDateISO !== dateISO
    )
      continue

    // Mirror the pocket shown on opening the receipt. An explicit but
    // unrecognized account must never fall back to a merchant preference.
    const account = obs.accountLast4
      ? matchPocketForObservation(state.pockets, {
          accountLast4: obs.accountLast4,
          accountLast4Provenance: 'account',
        })
      : undefined
    if (obs.accountLast4 && !account) continue
    const preferred =
      obs.kind === 'purchase' && !account
        ? captureHistory(state, todayISO).match(title)?.pocketId
        : undefined
    if ((account?.id ?? preferred ?? draft.pocketId ?? OPERATING_POCKET_ID) !== pocketId) continue
    const { duplicate, adjustmentId } = reviewReceipt(
      item,
      item.analysis,
      receipts,
      items,
      ledger,
      pocketId,
    )
    if (duplicate || adjustmentId) continue
    matches.push({ kind: 'receipt', title, dateISO, amount, itemId: item.id })
  }
  return matches.sort((a, b) => b.dateISO.localeCompare(a.dateISO)).slice(0, 3)
}
