import type { TransactionObservation } from './types'

/** Only explicit counterparties, scoped to the bank that reported them. */
export function transferAccountKey(obs?: TransactionObservation): string | undefined {
  if (
    obs?.currency !== 'COP' ||
    typeof obs.issuerId !== 'string' ||
    !/^[a-z_]+$/.test(obs.issuerId) ||
    obs.issuerId === 'generic' ||
    !(
      (obs.type === 'transfer_out' && obs.direction === 'expense') ||
      (obs.type === 'transfer_in' && obs.direction === 'income')
    )
  )
    return
  const account = obs.counterpartyAccount
  if (typeof account !== 'string' || !/^\d{8,18}$/.test(account) || /^(\d)\1+$/.test(account))
    return
  return `${obs.issuerId}:${account}`
}

export interface TransferEvidence {
  account: string
  sourceId: string
  links: string[]
}
