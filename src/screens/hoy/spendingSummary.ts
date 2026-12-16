import { formatSpanishDate } from '../../domain/format'
import type { SafeToSpendResult } from '../../domain/safeToSpend'

export function spendingSummary(safe: SafeToSpendResult) {
  // The estimated cycle is a projection fallback. It is not a promised income date.
  if (safe.source === 'estimated') {
    return { label: 'Saldo actual', amount: safe.totalBalance, payday: null, rows: [] }
  }

  const days = safe.daysUntilNextPayday
  const short = safe.available < 0
  const date = formatSpanishDate(safe.nextPaydayISO, 'short')
  const payday =
    days === 0 ? 'Ingreso previsto hoy' : days === 1 ? 'Te pagan mañana' : `Te pagan el ${date}`
  const deductions = [
    { label: 'Metas', amount: -safe.goalReserved },
    { label: 'Reserva', amount: -safe.floor },
    { label: days === 0 ? 'Pagos de hoy' : `Pagos hasta el ${date}`, amount: -safe.committed },
  ].filter((row) => row.amount !== 0)

  const rows = [{ label: 'Saldo actual', amount: safe.totalBalance }, ...deductions]
  if (deductions.length) {
    rows.push({
      label: short ? 'Faltante' : days > 1 ? `Disponible para ${days} días` : 'Disponible para hoy',
      amount: Math.abs(safe.available),
    })
  }
  return {
    label: short ? 'Te faltan' : days > 1 ? 'Puedes gastar al día' : 'Disponible para hoy',
    amount: short ? -safe.available : safe.perDay,
    payday: days > 1 ? `${payday} · ${days} días` : payday,
    rows,
  }
}
