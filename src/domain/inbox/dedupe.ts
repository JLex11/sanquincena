import { foldMessage } from './fold'
import type { IdentityKeys, TransactionObservation } from './types'

export function identityFor(observation: TransactionObservation): IdentityKeys {
  const party = observation.merchant ?? observation.payer ?? observation.location ?? ''
  const merchantKey = foldMessage(party).replace(/[^a-z0-9]/g, '')
  const accountKey = observation.accountLast4 ?? ''
  const counterpartyKey = observation.counterpartyAccount ?? ''
  const dateKey = observation.occurredAtISO

  const strongKey = observation.reference
    ? `${observation.issuerId}:ref:${observation.reference}`
    : `${observation.issuerId}:${observation.type}:${observation.amount}:${accountKey}:${counterpartyKey}:${dateKey}:${merchantKey}`
  const softKey = `${observation.issuerId}:${observation.type}:${observation.amount}:${accountKey}:${counterpartyKey}:${dateKey}`

  return { strongKey, softKey }
}
