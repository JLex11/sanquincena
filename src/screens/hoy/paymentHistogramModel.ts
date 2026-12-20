import { type Commitment, committedOutflows } from '../../domain/commitments'
import { addDaysISO, daysBetweenISO } from '../../domain/format'
import type { ResolvedPayCycle } from '../../domain/payCycle'
import type { PocketAvailability } from '../../domain/safeToSpend'
import type { FloorBreachAlert } from '../../domain/types'

export interface PaymentDay {
  dateISO: string
  payments: Commitment[]
  amount: number
  payday: boolean
  breach?: FloorBreachAlert
  pocketShortfall?: boolean
}

/** Match the agenda: flag the first bill that exhausts each pocket's current cash. */
export function firstUnfundedPayments(byPocket: ReadonlyMap<string, PocketAvailability>) {
  const keys = new Set<string>()
  if (byPocket.size < 2) return keys
  for (const row of byPocket.values()) {
    if (row.remaining >= 0) continue
    let balance = row.balance
    for (const bill of row.outflows) {
      balance -= bill.amount
      if (balance < 0) {
        keys.add(bill.key)
        break
      }
    }
  }
  return keys
}

export function paymentHistogram(
  commitments: readonly Commitment[],
  cycle: Pick<ResolvedPayCycle, 'source' | 'nextPaydayISO'>,
  todayISO: string,
  breaches: readonly FloorBreachAlert[],
  unfunded?: ReadonlySet<string>,
) {
  const payday = cycle.source === 'estimated' ? undefined : cycle.nextPaydayISO
  // Keep each day individually selectable even for unusually distant paydays.
  const count = payday ? Math.min(35, daysBetweenISO(todayISO, payday) + 1) : 7
  if (count < 2) return null
  const untilISO = addDaysISO(todayISO, count - 1)
  const payments = committedOutflows(commitments, { todayISO, untilISO }).filter(
    (item) => item.status === 'pending' && item.amount > 0,
  )
  if (!payments.length) return null
  const days = Array.from({ length: count }, (_, i): PaymentDay => {
    const dateISO = addDaysISO(todayISO, i)
    return { dateISO, payments: [], amount: 0, payday: dateISO === payday }
  })
  const byDate = new Map(days.map((day) => [day.dateISO, day]))
  let total = 0
  let peak = 0
  for (const payment of payments) {
    const day = byDate.get(payment.dateISO)
    if (!day) continue
    day.payments.push(payment)
    if (unfunded?.has(payment.key)) day.pocketShortfall = true
    day.amount += payment.amount
    total += payment.amount
    peak = Math.max(peak, day.amount)
  }
  for (const breach of breaches) {
    const day = byDate.get(breach.dateISO)
    if (day) day.breach = breach
  }
  return { days, total, peak }
}

export function paymentIndexAt(x: number, width: number, count: number) {
  if (!Number.isFinite(x) || !Number.isFinite(width) || width <= 0 || count < 1) return null
  return Math.min(count - 1, Math.max(0, Math.floor((x * count) / width)))
}
