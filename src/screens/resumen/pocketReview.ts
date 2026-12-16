import { ledgerPocketDelta, reversedLedgerIds } from '../../domain/ledger'
import type { PocketAvailability } from '../../domain/safeToSpend'
import type { FinancialState, PocketId } from '../../domain/types'

export function coverTransfer(positions: ReadonlyMap<PocketId, PocketAvailability>, to: PocketId) {
  const target = positions.get(to)
  if (!target || target.remaining >= 0) return
  const amount = -target.remaining
  let from: PocketId | undefined
  let best = 0
  for (const [id, row] of positions) {
    if (id !== to && row.remaining >= amount && row.remaining > best) {
      from = id
      best = row.remaining
    }
  }
  return from ? { from, to, amount } : undefined
}

export function recentPocketDebits(state: FinancialState, pocketId: PocketId, todayISO: string) {
  const reversed = reversedLedgerIds(state)
  const debits = []
  for (const entry of state.ledger ?? []) {
    if (
      !entry.cashAffected ||
      entry.effectiveDateISO > todayISO ||
      entry.kind === 'opening_balance' ||
      entry.kind.endsWith('_reversal') ||
      reversed.has(entry.id)
    )
      continue
    const delta = ledgerPocketDelta(entry, pocketId)
    if (delta >= 0) continue
    const key = entry.occurrenceKey
    const occurrenceKey =
      entry.kind === 'rule_payment' &&
      key &&
      state.paidOccurrenceKeys[key] &&
      state.paidOccurrenceSnapshots?.[key]
        ? key
        : undefined
    debits.push({
      id: entry.id,
      title: entry.title,
      date: entry.effectiveDateISO,
      delta,
      occurrenceKey,
    })
  }
  return debits
    .reverse()
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 3)
}
