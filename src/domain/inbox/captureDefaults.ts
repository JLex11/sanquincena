import { captureHistory } from '../captureHistory'
import type { MovementDraft } from '../chat/types'
import type { FinancialState, Pocket } from '../types'
import { matchPocketForObservation } from './pocketMatch'
import type { TransactionObservation } from './types'

// Only for machine-generated drafts. A reviewed draft already contains the user's choices.
export function captureDefaults(
  state: FinancialState,
  todayISO: string,
  draft: MovementDraft,
  observation: TransactionObservation | undefined,
): MovementDraft {
  if (
    observation?.type !== 'purchase' ||
    observation.cardKind === 'credit' ||
    observation.currency !== 'COP' ||
    draft.kind !== 'expense' ||
    !draft.title ||
    (!observation.merchant && draft.title === 'Compra')
  )
    return draft
  const hint = captureHistory(state, todayISO).match(draft.title)
  const account = matchPocketForObservation(state.pockets, observation)
  const pocketId =
    account?.id ?? (observation.accountLast4Provenance === 'account' ? undefined : hint?.pocketId)
  if (!hint?.category && !pocketId) return draft
  return {
    ...draft,
    category: hint?.category ?? draft.category,
    pocketId: pocketId ?? draft.pocketId,
    provenance: {
      ...draft.provenance,
      ...(hint?.category ? { category: 'history' as const } : {}),
      ...(pocketId ? { pocket: account ? ('explicit' as const) : ('history' as const) } : {}),
    },
  }
}

export function pocketForCapture(
  pockets: readonly Pocket[],
  observation: TransactionObservation | undefined,
  draft: MovementDraft | undefined,
) {
  return (
    matchPocketForObservation(pockets, observation) ??
    (draft?.provenance?.pocket === 'history'
      ? pockets.find((p) => !p.archived && p.id === draft.pocketId)
      : undefined)
  )
}
