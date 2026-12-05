import type { MovementDraft } from '../chat/types'
import { categoryFor } from './category'
import { foldMessage } from './fold'
import type { TransactionObservation } from './types'

function conceptLabel(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  const folded = foldMessage(value)
  if (folded === 'nomina') return 'Nómina'
  if (folded === 'salario') return 'Salario'
  return value.charAt(0).toUpperCase() + value.slice(1)
}

export function titleFor(observation: TransactionObservation): string {
  switch (observation.type) {
    case 'purchase':
      return observation.merchant ?? 'Compra'
    case 'income':
    case 'transfer_in': {
      const concept = conceptLabel(observation.concept)
      const payer = observation.payer ?? observation.merchant
      if (concept && payer) return `${concept} · ${payer}`
      return payer ?? concept ?? 'Ingreso'
    }
    case 'withdrawal':
      return observation.location ? `Retiro · ${observation.location}` : 'Retiro'
    case 'transfer_out':
      if (observation.merchant !== undefined) {
        return `Transferencia · ${observation.merchant}`
      }
      return observation.counterpartyAccount
        ? `Transferencia a cuenta *${observation.counterpartyAccount}`
        : 'Transferencia'
    case 'card_payment':
      return 'Pago tarjeta de crédito'
    case 'refund':
      return observation.merchant ? `Devolución · ${observation.merchant}` : 'Devolución'
  }
}

export function draftFor(observation: TransactionObservation): MovementDraft {
  const party = observation.merchant ?? observation.payer ?? observation.location
  const category = categoryFor(observation, party)
  const provenance: MovementDraft['provenance'] = {
    kind: 'explicit',
    title: 'explicit',
    amount: 'explicit',
    frequency: 'default',
    startDate: observation.dateSource === 'message' ? 'explicit' : 'default',
    category: category !== '' ? 'explicit' : 'default',
    pocket: 'default',
  }

  return {
    kind: observation.direction,
    title: titleFor(observation),
    amount: observation.amount,
    frequency: 'once',
    startDateISO: observation.occurredAtISO,
    category,
    pocketId: 'operating',
    provenance,
    ambiguousAmount: false,
  }
}
