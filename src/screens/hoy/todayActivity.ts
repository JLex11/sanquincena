import type { Commitment } from '../../domain/commitments'
import { ledgerPrimaryPocketId } from '../../domain/ledger'
import type { ResolvedPayCycle } from '../../domain/payCycle'
import type { FinancialState } from '../../domain/types'

export function todayAgenda(
  commitments: readonly Commitment[],
  cycle: ResolvedPayCycle,
  todayISO: string,
) {
  const upcoming: Commitment[] = []
  let salary: Commitment | undefined
  let later = false
  for (const item of commitments) {
    if (
      item.direction === 'move' ||
      item.source === 'yield' ||
      item.source === 'scenario' ||
      item.status === 'paid' ||
      item.status === 'skipped' ||
      item.dateISO < todayISO
    )
      continue
    if (item.status === 'overdue' && item.direction === 'out') continue // Shown by AlertRow.
    if (cycle.source !== 'estimated' && item.dateISO > cycle.nextPaydayISO) {
      // Commitments are ordered by projection date.
      later = true
      break
    }
    if (
      !salary &&
      cycle.ruleId &&
      item.ruleId === cycle.ruleId &&
      item.direction === 'in' &&
      item.source === 'rule' &&
      item.scheduledDateISO === todayISO
    ) {
      salary = item
    } else if (upcoming.length < 3) upcoming.push(item)
  }
  return { salary, upcoming, later }
}

/** The ledger determines when money moved. The agenda supplies the detail link. */
export function todayActivity(
  state: FinancialState,
  commitments: readonly Commitment[],
  todayISO: string,
) {
  const ledger = state.ledger ?? []
  const reversed = new Set<string>()
  const rows: { commitment: Commitment; account: string }[] = []
  const seen = new Set<string>()
  for (let i = ledger.length - 1; i >= 0 && rows.length < 3; i--) {
    const entry = ledger[i]!
    if (entry.reversesId) reversed.add(entry.reversesId)
    if (entry.effectiveDateISO !== todayISO || reversed.has(entry.id)) continue
    const card = entry.kind === 'card_purchase'
    if (!card && entry.kind !== 'rule_payment') continue
    const item = commitments.find(
      (c) =>
        c.status === 'paid' &&
        (card
          ? c.source === 'card_purchase' &&
            c.debtId === entry.cardDebtId &&
            c.cardPlanId === entry.sourceRecordId
          : c.key === entry.occurrenceKey),
    )
    if (!item || seen.has(item.key)) continue
    seen.add(item.key)
    const pocket = ledgerPrimaryPocketId(entry)
    const account = card
      ? (state.debts.find((d) => d.id === entry.cardDebtId)?.name ?? 'Tarjeta de crédito')
      : (state.pockets.find((p) => p.id === pocket)?.name ?? 'Registrado')
    rows.push({
      commitment: {
        ...item,
        title: entry.title,
        amount: Math.abs(entry.amount),
        direction: entry.amount < 0 ? 'out' : 'in',
      },
      account,
    })
  }
  return rows
}
