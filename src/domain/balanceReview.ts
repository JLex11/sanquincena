import { addDaysISO } from './format'
import { inboxPromptEligibility, resolveInboxAction } from './inbox/actionable'
import { bankMatches } from './inbox/bankResolution'
import { collectionLinks } from './inbox/collectionLinks'
import type { InboxItem } from './inbox/inboxItem'
import { duplicatePaymentGroups } from './paymentDuplicates'
import { removeRecording } from './recordedEdit'
import { isValidISODate } from './recurrence/cadence'
import type { FinancialState } from './types'

export type BalanceReview = { title: string; dateISO: string; amount: number } & (
  | { kind: 'duplicate'; occurrenceKey: string }
  | { kind: 'inbox'; itemId: string }
)
/** delta is the real balance minus the recorded one. Only suggest actions
 * whose entire cash effect would explain that difference. */
export function balanceReview(
  state: FinancialState,
  items: readonly InboxItem[],
  pocketId: string,
  delta: number,
  todayISO: string,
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
  return matches.sort((a, b) => b.dateISO.localeCompare(a.dateISO)).slice(0, 3)
}
