import type { MovementDraft } from '../chat/types'
import { identityFor } from './identity'
import { merchantKey } from './text'
import type { ReceiptAnalysis, ReceiptKind, ReceiptObservation } from './types'

/**
 * Identity survives a manual confirmation while the economic core stays the
 * same. The receipt kind can be normalized (refund/withdrawal → purchase), so
 * only the direction, amount, date and counterparty decide.
 */
function sameIdentityCore(
  base: ReceiptObservation | undefined,
  next: ReceiptObservation,
  direction: ReceiptObservation['direction'],
): boolean {
  if (base === undefined) return false
  return (
    base.amount === next.amount &&
    base.occurredAtISO === next.occurredAtISO &&
    merchantKey(base.merchant) === merchantKey(next.merchant) &&
    base.direction === direction
  )
}

function acceptedFromDraft(
  draft: MovementDraft,
  todayISO: string | undefined,
): ReceiptAnalysis | undefined {
  const amount = draft.amount
  if (amount === undefined || !Number.isFinite(amount) || amount <= 0) return undefined
  const occurredAtISO = draft.startDateISO ?? todayISO
  if (occurredAtISO === undefined) return undefined
  const kind: ReceiptKind = draft.kind === 'income' ? 'income' : 'purchase'
  const direction: ReceiptObservation['direction'] = draft.kind === 'income' ? 'income' : 'expense'
  const observation: ReceiptObservation = {
    kind,
    direction,
    amount,
    currency: 'COP',
    occurredAtISO,
    dateSource: draft.startDateISO !== undefined ? 'document' : 'received',
    ...(draft.title !== undefined && draft.title.trim() !== '' ? { merchant: draft.title } : {}),
    ...(draft.category !== undefined && draft.category.trim() !== ''
      ? { category: draft.category }
      : {}),
    confidence: 0.9,
    evidence: {},
    warnings: draft.startDateISO !== undefined ? [] : ['date_from_received'],
  }
  return {
    status: 'accepted',
    observation: { ...observation, amount },
    draft,
    confidence: 0.9,
    identity: identityFor(observation),
  }
}

/**
 * Folds the confirmed draft back into the analysis. A rejected OCR (empty or
 * unreadable image) still becomes a valid accepted analysis from the form so
 * the registered card and the dedupe registry keep the user-entered data.
 */
export function withConfirmedDraft(
  analysis: ReceiptAnalysis | undefined,
  draft: MovementDraft,
  todayISO?: string,
): ReceiptAnalysis | undefined {
  if (!analysis || analysis.status === 'rejected' || !analysis.observation) {
    return acceptedFromDraft(draft, todayISO) ?? analysis
  }

  const amount = draft.amount ?? analysis.observation?.amount
  const kind: ReceiptKind =
    draft.kind === 'income'
      ? 'income'
      : analysis.observation?.kind === 'refund'
        ? 'refund'
        : 'purchase'
  const direction: ReceiptObservation['direction'] = draft.kind === 'income' ? 'income' : 'expense'
  const base = analysis.observation

  if (analysis.status === 'accepted') {
    if (!base || amount === undefined) return analysis
    const observation: ReceiptObservation & { amount: number } = {
      ...base,
      kind,
      direction,
      amount,
      occurredAtISO: draft.startDateISO ?? base.occurredAtISO,
      ...(draft.title !== undefined ? { merchant: draft.title } : {}),
      ...(draft.category !== undefined ? { category: draft.category } : {}),
    }
    return {
      ...analysis,
      observation,
      identity:
        sameIdentityCore(base, observation, direction) && analysis.identity !== undefined
          ? analysis.identity
          : identityFor(observation),
      draft,
    }
  }

  const observation =
    base === undefined
      ? undefined
      : {
          ...base,
          ...(amount !== undefined ? { amount } : {}),
          kind,
          direction,
          occurredAtISO: draft.startDateISO ?? base.occurredAtISO,
          ...(draft.title !== undefined ? { merchant: draft.title } : {}),
          ...(draft.category !== undefined ? { category: draft.category } : {}),
        }

  const identity =
    observation !== undefined
      ? sameIdentityCore(base, observation, direction) && analysis.identity !== undefined
        ? analysis.identity
        : identityFor(observation)
      : undefined
  return {
    ...analysis,
    ...(observation !== undefined
      ? { observation, ...(identity !== undefined ? { identity } : {}) }
      : {}),
    draft,
  }
}
