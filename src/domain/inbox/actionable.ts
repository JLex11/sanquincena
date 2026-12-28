import type { MovementDraft } from '../chat/types'
import type { Debt, FinancialState, Pocket, Receivable } from '../types'
import { captureDefaults, pocketForCapture } from './captureDefaults'
import { matchCreditCardForObservation } from './cardMatch'
import type { InboxItem } from './inboxItem'
import { findInboxLedgerDuplicate } from './ledgerDuplicate'
import { bestDebtorMatch, bestReceivableMatch, type ReceivableMatch } from './receivableMatch'
import type { TransactionObservation } from './types'

/** Everything the registration decision needs from the rest of the app. */
export interface InboxActionContext {
  capture?: { state: FinancialState; todayISO: string }
  debts: readonly Debt[]
  pockets: readonly Pocket[]
  receivables?: readonly Receivable[]
  hasRecordedCollection?: (amount: number, date: string) => boolean
  hasBankMatch?: (observation: TransactionObservation) => boolean
  /**
   * Movements dated before this day are history-only by default, the same
   * rule the inbox card applies before the user flips the cash switch.
   */
  anchorDateISO: string
}

/** Options the confirmation path executes; mirrors the store's confirm options. */
export interface InboxActionPlan {
  affectsCash: boolean
  pocketId?: string
  cardPurchase?: { debtId: string; installmentsTotal: number }
  cardPayment?: { debtId: string }
}

export type InboxActionState = 'blocked' | 'chooseAmount' | 'ready'

/**
 * One shared view of an inbox item, so the inbox card and the notification
 * prompt never disagree about which card, pocket or amount will be used.
 */
export interface InboxActionView {
  state: InboxActionState
  observation?: TransactionObservation
  draft?: MovementDraft
  matchedCard?: Debt
  matchedPocket?: Pocket
  suggestedReceivable?: ReceivableMatch
  suggestedDebtorKey?: string
  recordedCollection?: boolean
  bankMatch?: boolean
  possibleLedgerDuplicate?: boolean
  cardPurchase: boolean
  cardPayment: boolean
  installmentsTotal: number
  affectsCash: boolean
  /** Null unless `state === 'ready'`. */
  plan: InboxActionPlan | null
}

function blockedView(base: Omit<InboxActionView, 'state' | 'plan'>): InboxActionView {
  return { ...base, state: 'blocked', plan: null }
}

function hasAmbiguousAmount(item: InboxItem): boolean {
  const result = item.result
  if (result.status === 'rejected') return false
  return (
    result.observation?.warnings?.includes('amount_ambiguous') === true ||
    (result.status === 'review' && result.reason === 'ambiguous_amount')
  )
}

/**
 * Resolves what registering this item would do. Pure: the inbox card, the
 * notification prompt and the confirmation sheet all call it with the same
 * state, so the button they show matches the movement that gets registered.
 */
export function resolveInboxAction(
  item: InboxItem,
  context: InboxActionContext,
  affectsCashOverride?: boolean,
): InboxActionView {
  const result = item.result
  const observation =
    result.status === 'accepted' || result.status === 'review' ? result.observation : undefined
  const detected =
    result.status === 'accepted' || result.status === 'review' ? result.draft : undefined
  const draft =
    context.capture && detected
      ? captureDefaults(context.capture.state, context.capture.todayISO, detected, observation)
      : detected
  const matchedCard = matchCreditCardForObservation(context.debts, observation)
  const isCardPurchase =
    observation !== undefined &&
    observation.type === 'purchase' &&
    observation.cardKind === 'credit' &&
    matchedCard !== undefined &&
    draft !== undefined
  const isCardPayment = observation !== undefined && observation.type === 'card_payment'
  const resolvedPocket =
    !isCardPurchase && !isCardPayment
      ? pocketForCapture(context.pockets, observation, draft)
      : undefined
  const suggestedDebtorKey = bestDebtorMatch(context.receivables ?? [], observation)
  const suggestedReceivable =
    context.receivables !== undefined && !isCardPurchase && !isCardPayment
      ? bestReceivableMatch(context.receivables, observation)
      : undefined
  const installmentsTotal = observation?.installmentsCount ?? 1
  const affectsCash =
    affectsCashOverride ??
    (isCardPurchase
      ? false
      : observation === undefined || observation.occurredAtISO >= context.anchorDateISO)

  const shared = {
    ...(context.capture && findInboxLedgerDuplicate(context.capture.state, observation)
      ? { possibleLedgerDuplicate: true }
      : {}),
    ...(observation && context.hasBankMatch?.(observation) ? { bankMatch: true } : {}),
    ...(observation !== undefined ? { observation } : {}),
    ...(draft !== undefined ? { draft } : {}),
    ...(matchedCard !== undefined ? { matchedCard } : {}),
    ...(resolvedPocket !== undefined ? { matchedPocket: resolvedPocket } : {}),
    ...(suggestedDebtorKey ? { suggestedDebtorKey } : {}),
    ...(observation?.direction === 'income' &&
    context.hasRecordedCollection?.(observation.amount, observation.occurredAtISO)
      ? { recordedCollection: true }
      : {}),
    ...(suggestedReceivable !== undefined ? { suggestedReceivable } : {}),
    cardPurchase: isCardPurchase,
    cardPayment: isCardPayment,
    installmentsTotal,
    affectsCash,
  }

  if (result.status === 'rejected' || observation === undefined) {
    return blockedView(shared)
  }
  if (observation.currency !== 'COP') return blockedView(shared)
  if (observation.type === 'card_payment') {
    if (matchedCard === undefined) return blockedView(shared)
    return {
      ...shared,
      state: hasAmbiguousAmount(item) ? 'chooseAmount' : 'ready',
      plan: {
        affectsCash,
        cardPayment: { debtId: matchedCard.id },
      },
    }
  }
  if (isCardPurchase && matchedCard !== undefined) {
    return {
      ...shared,
      state: hasAmbiguousAmount(item) ? 'chooseAmount' : 'ready',
      plan: {
        affectsCash: false,
        cardPurchase: { debtId: matchedCard.id, installmentsTotal },
      },
    }
  }
  if (draft === undefined) return blockedView(shared)
  return {
    ...shared,
    state: hasAmbiguousAmount(item) ? 'chooseAmount' : 'ready',
    plan: {
      affectsCash,
      ...(resolvedPocket !== undefined ? { pocketId: resolvedPocket.id } : {}),
    },
  }
}

export type InboxPromptIneligibility =
  | 'not-pending'
  | 'unsupported-currency'
  | 'needs-review'
  | 'invalid-amount'
  | 'unmatched-credit-purchase'
  | 'possible-receivable-match'
  | 'possible-bank-match'
  | 'possible-ledger-duplicate'

export interface InboxPromptEligibility {
  eligible: boolean
  reason?: InboxPromptIneligibility
}

/**
 * Only clearly registered movements become a system prompt. Review items
 * (ambiguous amount, card payment, external transfer, foreign currency) stay
 * in the in-app inbox, and a credit-card purchase without a matching card is
 * never registered as a cash expense from the notification.
 */
export function inboxPromptEligibility(
  item: InboxItem,
  view: InboxActionView,
): InboxPromptEligibility {
  if (item.status !== 'pending') return { eligible: false, reason: 'not-pending' }
  const observation = view.observation
  if (observation === undefined) return { eligible: false, reason: 'needs-review' }
  if (observation.currency !== 'COP') {
    return { eligible: false, reason: 'unsupported-currency' }
  }
  if (
    observation.type === 'purchase' &&
    observation.cardKind === 'credit' &&
    view.matchedCard === undefined
  ) {
    return { eligible: false, reason: 'unmatched-credit-purchase' }
  }
  if (!Number.isFinite(observation.amount) || observation.amount <= 0) {
    return { eligible: false, reason: 'invalid-amount' }
  }
  if (view.state !== 'ready' || view.plan === null) {
    return { eligible: false, reason: 'needs-review' }
  }
  if (
    view.recordedCollection ||
    view.suggestedDebtorKey ||
    view.suggestedReceivable?.strength === 'strong'
  ) {
    return { eligible: false, reason: 'possible-receivable-match' }
  }
  if (view.bankMatch) return { eligible: false, reason: 'possible-bank-match' }
  if (view.possibleLedgerDuplicate) return { eligible: false, reason: 'possible-ledger-duplicate' }
  return { eligible: true }
}
