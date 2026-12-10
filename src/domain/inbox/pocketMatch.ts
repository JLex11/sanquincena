import { pocketAccountLast4 } from '../pockets'
import type { Pocket } from '../types'

export interface PocketMatchObservation {
  accountLast4?: string
  /**
   * Only 'account' (the user's own account ending, e.g. "desde tu cuenta")
   * may identify a pocket. Card endings and bare masked numbers are not
   * account numbers and must never preselect a pocket.
   */
  accountLast4Provenance?: 'credit' | 'debit' | 'account' | 'masked'
}

/**
 * Matches a bank message or receipt observation to a single active pocket by
 * the last 4 digits of its account reference — only when the ending is known
 * to come from the user's own account (`accountLast4Provenance: 'account'`).
 * Never guesses ambiguously: when two active pockets share the same ending,
 * nothing is matched and the user-visible account label falls back to the
 * generic masked account.
 */
export function matchPocketForObservation(
  pockets: readonly Pocket[],
  observation: PocketMatchObservation | undefined,
): Pocket | undefined {
  if (observation === undefined) return undefined
  if (observation.accountLast4Provenance !== 'account') return undefined
  const last4 = observation.accountLast4?.trim()
  if (last4 === undefined || last4 === '') return undefined
  const matches = pockets.filter(
    (pocket) => pocket.archived !== true && pocketAccountLast4(pocket) === last4,
  )
  return matches.length === 1 ? matches[0] : undefined
}
