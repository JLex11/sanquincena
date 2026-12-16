import type { Debt } from '../types'

export interface CardMatchObservation {
  accountLast4Provenance?: 'credit' | 'debit' | 'account' | 'masked'
  accountLast4?: string
  cardKind?: 'debit' | 'credit'
  type?: string
}

/**
 * Matches a bank message or receipt observation to a single active credit card.
 * Never guesses ambiguously when multiple active credit cards exist.
 */
export function matchCreditCardForObservation(
  debts: readonly Debt[],
  observation: CardMatchObservation | undefined,
): Debt | undefined {
  if (observation === undefined) return undefined

  const activeCards = debts.filter((debt) => debt.active && debt.kind === 'credit_card')
  if (activeCards.length === 0) return undefined

  if (observation.cardKind === 'debit' && observation.type !== 'card_payment') {
    return undefined
  }

  const last4 = observation.accountLast4?.trim()
  if (last4 !== undefined && last4 !== '') {
    const exactMatches = activeCards.filter((debt) => debt.cardLast4?.trim() === last4)
    if (exactMatches.length === 1) return exactMatches[0]
    if (exactMatches.length > 1) return undefined
    if (
      observation.accountLast4Provenance === 'credit' &&
      activeCards.some((card) => card.cardLast4?.trim())
    )
      return undefined
  }

  if (observation.cardKind === 'credit' || observation.type === 'card_payment') {
    return activeCards.length === 1 ? activeCards[0] : undefined
  }

  return undefined
}
