import { daysBetweenISO } from '../../format'
import { projectCashFlow } from '../../projection'
import type { FinancialState, LedgerEntry } from '../../types'
import type { QueryLedger, QueryLedgerEntry, QueryLedgerOmissions, QueryScope } from './types'

const EMPTY_OMISSIONS: QueryLedgerOmissions = {
  transfers: 0,
  yields: 0,
  estimatedDates: 0,
  unknownAmounts: 0,
}

function sourceForLedgerEntry(entry: LedgerEntry): QueryLedgerEntry['source'] {
  if (entry.kind.startsWith('rule_payment')) return 'rule'
  if (entry.kind.startsWith('debt_payment')) return 'debt'
  if (entry.kind.startsWith('receivable_collection')) return 'receivable'
  return 'ledger'
}

function paidEntry(entry: LedgerEntry): QueryLedgerEntry | null {
  if (
    entry.kind === 'opening_balance' ||
    entry.kind === 'balance_adjustment' ||
    entry.kind === 'pocket_transfer' ||
    entry.kind === 'yield_accrual'
  ) {
    return null
  }

  const signedAmount = entry.amount
  const pocketId =
    entry.operatingDelta !== 0
      ? 'operating'
      : entry.remuneratedDelta !== 0
        ? 'remunerated'
        : undefined
  const result: QueryLedgerEntry = {
    key: `ledger-${entry.id}`,
    dateISO: entry.effectiveDateISO,
    title: entry.title,
    category: entry.category,
    amount: Math.abs(signedAmount),
    kind: signedAmount >= 0 ? 'income' : 'expense',
    source: sourceForLedgerEntry(entry),
    recordStatus: 'paid',
    unknownAmount: false,
    signedAmount,
    ledgerEntryId: entry.id,
  }
  if (pocketId) result.pocketId = pocketId
  if (entry.estimatedDate) result.estimatedDate = true
  if (entry.kind.endsWith('_reversal')) {
    result.isReversal = true
    if (entry.reversesId) result.reversesId = entry.reversesId
  }
  return result
}

function buildPaid(state: FinancialState, startISO: string, endISO: string): QueryLedger {
  const entries: QueryLedgerEntry[] = []
  const omissions: QueryLedgerOmissions = { ...EMPTY_OMISSIONS }

  for (const entry of state.ledger ?? []) {
    if (entry.effectiveDateISO < startISO || entry.effectiveDateISO > endISO) continue
    if (entry.kind === 'pocket_transfer') {
      omissions.transfers += 1
      continue
    }
    if (entry.kind === 'yield_accrual') {
      omissions.yields += 1
      continue
    }
    if (entry.kind === 'opening_balance' || entry.kind === 'balance_adjustment') continue
    if (entry.estimatedDate) omissions.estimatedDates += 1
    const row = paidEntry(entry)
    if (row) entries.push(row)
  }

  return { startISO, endISO, scope: 'paid', entries, omissions }
}

function buildRegistered(
  state: FinancialState,
  startISO: string,
  endISO: string,
  todayISO: string,
): QueryLedger {
  if (endISO < startISO) {
    return { startISO, endISO, scope: 'registered', entries: [], omissions: { ...EMPTY_OMISSIONS } }
  }

  const horizonDays = daysBetweenISO(startISO, endISO) + 1
  const projection = projectCashFlow(state, { startDateISO: startISO, horizonDays })
  const entries: QueryLedgerEntry[] = []
  const omissions: QueryLedgerOmissions = { ...EMPTY_OMISSIONS }

  for (const event of projection.timelineEvents) {
    if (event.scheduledDateISO < startISO || event.scheduledDateISO > endISO) continue
    if (event.source === 'transfer') {
      omissions.transfers += 1
      continue
    }
    if (event.source === 'yield') {
      omissions.yields += 1
      continue
    }
    if (event.skipped) continue
    if (event.source === 'debt' && event.scheduledDateISO < todayISO) continue
    if (event.paid) continue
    if (event.historicalAmountUnknown) {
      omissions.unknownAmounts += 1
      continue
    }

    const signedAmount = event.amount
    entries.push({
      key: event.key,
      dateISO: event.scheduledDateISO,
      title: event.title,
      category: event.category,
      amount: Math.abs(signedAmount),
      kind: signedAmount >= 0 ? 'income' : 'expense',
      source: event.source,
      recordStatus: 'pending',
      pocketId: event.pocketId,
      unknownAmount: false,
      signedAmount,
    })
  }

  return { startISO, endISO, scope: 'registered', entries, omissions }
}

export function buildQueryLedger(
  state: FinancialState,
  startISO: string,
  endISO: string,
  scope: QueryScope,
  todayISO: string,
): QueryLedger {
  if (endISO < startISO) {
    return { startISO, endISO, scope, entries: [], omissions: { ...EMPTY_OMISSIONS } }
  }

  if (scope === 'paid') return buildPaid(state, startISO, endISO)
  if (scope === 'registered') return buildRegistered(state, startISO, endISO, todayISO)

  const paid = buildPaid(state, startISO, endISO)
  const registered = buildRegistered(state, startISO, endISO, todayISO)
  return {
    startISO,
    endISO,
    scope: 'all',
    entries: [...paid.entries, ...registered.entries],
    omissions: {
      transfers: paid.omissions.transfers + registered.omissions.transfers,
      yields: paid.omissions.yields + registered.omissions.yields,
      estimatedDates: paid.omissions.estimatedDates + registered.omissions.estimatedDates,
      unknownAmounts: paid.omissions.unknownAmounts + registered.omissions.unknownAmounts,
    },
  }
}
