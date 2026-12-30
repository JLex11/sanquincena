import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { SafeToSpendResult } from '../../domain/safeToSpend'

/** Stable identity of each breakdown row; the share bar maps its segments to these. */
export type SpendingRowId = 'saldo' | 'metas' | 'colchon' | 'pagos' | 'disponible' | 'faltante'

export interface SpendingRow {
  id: SpendingRowId
  label: string
  amount: number
}

export interface SpendingSummary {
  label: string
  amount: number
  payday: string | null
  dailyNote: string | null
  overDailyBudget: boolean
  rows: SpendingRow[]
}

export function spendingSummary(safe: SafeToSpendResult): SpendingSummary {
  // The estimated cycle is a projection fallback. It is not a promised income date.
  if (safe.source === 'estimated') {
    return {
      label: 'Saldo actual',
      amount: safe.totalBalance,
      payday: null,
      dailyNote: null,
      overDailyBudget: false,
      rows: [],
    }
  }

  const days = safe.daysUntilNextPayday
  const short = safe.available < 0
  const date = formatSpanishDate(safe.nextPaydayISO, 'short')
  const payday =
    days === 0 ? 'Ingreso previsto hoy' : days === 1 ? 'Te pagan mañana' : `Te pagan el ${date}`
  const deductions = (
    [
      { id: 'metas', label: 'Metas', amount: -safe.goalReserved },
      { id: 'colchon', label: 'Reserva', amount: -safe.floor },
      {
        id: 'pagos',
        label: days === 0 ? 'Pagos de hoy' : `Pagos hasta el ${date}`,
        amount: -safe.committed,
      },
    ] satisfies SpendingRow[]
  ).filter((row) => row.amount !== 0)

  const rows: SpendingRow[] = [
    { id: 'saldo', label: 'Saldo actual', amount: safe.totalBalance },
    ...deductions,
  ]
  if (deductions.length) {
    rows.push({
      id: short ? 'faltante' : 'disponible',
      label: short ? 'Faltante' : days > 1 ? `Disponible para ${days} días` : 'Disponible para hoy',
      amount: Math.abs(safe.available),
    })
  }

  if (short) {
    return {
      label: 'Te faltan',
      amount: -safe.available,
      payday: days > 1 ? `${payday} · ${days} días` : payday,
      dailyNote: null,
      overDailyBudget: false,
      rows,
    }
  }

  if (days <= 1) {
    return {
      label: 'Disponible para hoy',
      amount: safe.available,
      payday,
      dailyNote: safe.spentToday > 0 ? `Gastaste ${formatCOP(safe.spentToday)} hoy` : null,
      overDailyBudget: false,
      rows,
    }
  }

  const overDailyBudget = safe.remainingToday < 0
  if (overDailyBudget) {
    const restDays = days - 1
    const futureAmount = formatCOP(Math.max(0, safe.futurePerDay))
    const futurePart =
      restDays === 1
        ? `Quedan ${futureAmount} para mañana`
        : `Quedan ${futureAmount}/día para los próximos ${restDays} días`
    return {
      label: 'Te pasaste hoy',
      amount: -safe.remainingToday,
      payday: `${payday} · ${days} días`,
      dailyNote: `Cupo de ${formatCOP(safe.dailyBase)}/día · ${futurePart}`,
      overDailyBudget: true,
      rows,
    }
  }

  return {
    label: 'Puedes gastar hoy',
    amount: safe.spentToday > 0 ? safe.remainingToday : safe.dailyBase,
    payday: `${payday} · ${days} días`,
    dailyNote:
      safe.spentToday > 0
        ? `Cupo de ${formatCOP(safe.dailyBase)}/día · Gastaste ${formatCOP(safe.spentToday)} hoy`
        : null,
    overDailyBudget: false,
    rows,
  }
}
