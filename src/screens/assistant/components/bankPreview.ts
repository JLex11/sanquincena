import { formatCOP } from '../../../domain/format'
import type {
  Currency,
  EngineResult,
  TransactionDirection,
  TransactionObservation,
} from '../../../domain/inbox/types'

export function previewAmount(
  amount: number | undefined,
  currency: Currency = 'COP',
  direction?: TransactionDirection,
): string {
  if (amount === undefined || !Number.isFinite(amount)) return 'Sin monto'
  if (currency !== 'COP') return currency === 'OTHER' ? 'Otra moneda' : `${currency} ${amount}`
  return formatCOP(direction === 'expense' ? -amount : amount, { signed: direction !== undefined })
}

/** Only a confirmed same-day cash draft can be submitted by tapping the preview. */
export function isSimpleBankPreview(
  status: EngineResult['status'],
  observation: Pick<TransactionObservation, 'type' | 'cardKind' | 'occurredAtISO' | 'currency'>,
  todayISO: string,
  anchorDateISO: string,
): boolean {
  return (
    status === 'accepted' &&
    observation.type !== 'card_payment' &&
    observation.cardKind !== 'credit' &&
    observation.currency === 'COP' &&
    observation.occurredAtISO === todayISO &&
    todayISO >= anchorDateISO
  )
}
