import { formatCOP } from '../../domain/format'
import type { PocketAvailability } from '../../domain/safeToSpend'

export function pocketFunding(
  row: PocketAvailability | undefined,
  amount: number,
  occurrenceKey?: string,
) {
  if (!row || amount <= 0) return { covered: false }
  if (amount > row.balance) return { covered: false, warning: 'Quedará en negativo' }
  // A partial payment only releases the portion being paid now.
  const current = occurrenceKey
    ? (row.outflows.find((item) => item.key === occurrenceKey)?.amount ?? 0)
    : 0
  const extra = Math.max(0, amount - current)
  const used = Math.max(0, extra - Math.max(0, row.remaining))
  if (!used) return { covered: true }
  const purpose =
    used <= row.goalReserved
      ? 'tu meta'
      : row.goalReserved > 0
        ? 'tu meta y pagos pendientes'
        : 'pagos pendientes'
  return { covered: false, warning: `Usarías ${formatCOP(used)} reservados para ${purpose}.` }
}
