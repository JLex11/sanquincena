import type { CollectionSplit } from '../../domain/collectionSplit'
import { bestDebtorMatch } from '../../domain/inbox/receivableMatch'
import type { TransactionObservation } from '../../domain/inbox/types'
import { normalizeDebtorKey } from '../../domain/receivable'
import type { Receivable } from '../../domain/types'

// No choice yet is different from choosing an independent income (scope only).
export interface CollectionChoice {
  scope: string
  key?: string
  split?: CollectionSplit
}

export function collectionDecision(
  pending: readonly Receivable[],
  observation: TransactionObservation | undefined,
  amount: number,
  date: string,
  enabled: boolean,
  sourceId: string | null | undefined,
  choice?: CollectionChoice,
  learnedParty?: string,
) {
  const known = learnedParty && normalizeDebtorKey(learnedParty)
  const suggestedDebtorKey =
    enabled && observation
      ? known
        ? pending.some((row) => normalizeDebtorKey(row.debtor) === known)
          ? known
          : undefined
        : bestDebtorMatch(pending, { ...observation, amount, direction: 'income' })
      : undefined
  const scope = JSON.stringify([
    sourceId,
    amount,
    date,
    observation?.payer,
    observation?.merchant,
    observation?.reference,
    known,
    suggestedDebtorKey,
  ])
  const current = enabled && choice?.scope === scope ? choice : undefined
  return { scope, current, suggestedDebtorKey, needsChoice: !!suggestedDebtorKey && !current }
}
