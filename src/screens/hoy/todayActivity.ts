import type { Commitment } from '../../domain/commitments'
import { ledgerEntriesInRange, ledgerPrimaryPocketId, reversedLedgerIds } from '../../domain/ledger'
import type { ResolvedPayCycle } from '../../domain/payCycle'
import { normalizeDebtorKey } from '../../domain/receivable'
import { receivableEffect } from '../../domain/receivableEffect'
import type { FinancialState, LedgerEntry, Receivable } from '../../domain/types'

export function receivableActivity(
  state: FinancialState,
  entry: LedgerEntry,
  accounts?: ReadonlyMap<string, Receivable>,
) {
  if (entry.kind !== 'receivable_collection' && entry.kind !== 'receivable_disbursement') return
  const effect = receivableEffect(state, entry)
  if (!effect) return
  const account = accounts
    ? accounts.get(entry.sourceId ?? '')
    : state.receivables.find((r) => r.id === entry.sourceId)
  const split = entry.sourceRecordId?.startsWith('split:')
  const title = account?.debtor
    ? effect.kind === 'loan'
      ? `Préstamo a ${account.debtor}`
      : `Cobro de ${account.debtor}`
    : split
      ? entry.title
      : effect.kind === 'loan'
        ? 'Dinero prestado'
        : 'Cobro recibido'
  return {
    title,
    concept: split || entry.title === title ? '' : entry.title,
    economicAmount: effect.economicAmount,
    receivableId: account?.id,
    debtorKey: split && account ? normalizeDebtorKey(account.debtor) : undefined,
  }
}

export interface TodayAgendaOptions {
  hideBusinessPayroll?: boolean
}

export function todayAgenda(
  commitments: readonly Commitment[],
  cycle: ResolvedPayCycle,
  todayISO: string,
  options?: TodayAgendaOptions,
) {
  const hideBusinessPayroll = options?.hideBusinessPayroll === true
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
    if (hideBusinessPayroll && item.key.startsWith('bpayroll:')) continue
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
    // Estimated cycles have no cutoff to probe for "later". A salary, if
    // present, still has to be found even after the three visible bills.
    if (upcoming.length === 3 && cycle.source === 'estimated' && (!cycle.ruleId || salary)) break
  }
  return { salary, upcoming, later }
}

/** The ledger determines when money moved. The agenda supplies the detail link. */
export function todayActivity(
  state: FinancialState,
  commitments: readonly Commitment[],
  todayISO: string,
) {
  // Reuse the monthly index already built for available cash. Reversals can
  // be posted outside the day, so their lookup must cover the whole ledger.
  const ledger = ledgerEntriesInRange(state, todayISO, todayISO)
  const reversed = reversedLedgerIds(state)
  const rows: { commitment: Commitment; account: string; debtorKey?: string }[] = []
  const seen = new Set<string>()
  for (let i = ledger.length - 1; i >= 0 && rows.length < 3; i--) {
    const entry = ledger[i]!
    if (reversed.has(entry.id)) continue
    const receivable = receivableActivity(state, entry)
    if (receivable) {
      if (!entry.amount || !entry.cashAffected) continue
      const pocketId = ledgerPrimaryPocketId(entry)
      const account = state.pockets.find((p) => p.id === pocketId)?.name
      rows.push({
        account: [receivable.concept, account].filter(Boolean).join(' · ') || 'Me deben',
        debtorKey: receivable.debtorKey,
        commitment: {
          id: entry.id,
          key: `ledger-${entry.id}`,
          dateISO: todayISO,
          scheduledDateISO: todayISO,
          source: 'receivable',
          status: 'paid',
          pocketId: pocketId ?? '',
          receivableId: receivable.receivableId,
          amount: Math.abs(entry.amount),
          direction: entry.amount < 0 ? 'out' : 'in',
          category: '',
          title: receivable.title,
        },
      })
      continue
    }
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
