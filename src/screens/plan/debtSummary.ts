import { generateDebtSchedule } from '../../domain/amortization'
import { formatCOP } from '../../domain/format'
import type { Debt } from '../../domain/types'

export function planDebtSummary(debts: readonly Debt[], anchorDateISO: string) {
  const active = debts.filter((debt) => debt.active && debt.balance > 0)
  const count = active.length
  if (!count) return { count, subtitle: 'Cuotas, abonos y cobros' }

  let balance = 0
  let payments = 0
  let scheduled = 0
  for (const debt of active) {
    balance += debt.balance
    const next = generateDebtSchedule(debt, debt.scheduleStartDateISO ?? anchorDateISO, 1).rows[0]
    if (next) {
      scheduled++
      payments += next.payment
    }
  }
  const parts = [
    count === 1 ? '1 deuda activa' : `${count} deudas activas`,
    `Saldo ${formatCOP(balance, { compact: true })}`,
  ]
  if (scheduled) {
    const label = scheduled === 1 ? 'Próxima cuota' : 'Suma de próximas cuotas'
    parts.push(`${label} ${formatCOP(payments)}`)
  } else {
    parts.push('Sin cuotas programadas')
  }
  return { count, subtitle: parts.join(' · ') }
}
