import { daysBetweenISO, daysInMonth } from '../../format'
import { ledgerEntriesOverlappingRange, ledgerPrimaryPocketId } from '../../ledger'
import { projectCashFlow } from '../../projection'
import type { FinancialState, LedgerEntry, ProjectionResult } from '../../types'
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
  if (entry.kind.startsWith('receivable_')) return 'receivable'
  return 'ledger'
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function isRealISODate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false
  const year = Number(value.slice(0, 4))
  const month = Number(value.slice(5, 7))
  const day = Number(value.slice(8, 10))
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false
  if (year < 1 || month < 1 || month > 12 || day < 1) return false
  try {
    return day <= daysInMonth(year, month)
  } catch {
    return false
  }
}

interface ScheduledLookup {
  debtsById: ReadonlyMap<string, FinancialState['debts'][number]>
  receivablesById: ReadonlyMap<string, FinancialState['receivables'][number]>
}

/** Only expose a planned date when it is known, valid and differs from the effective one. */
function scheduledDateFor(
  state: FinancialState,
  entry: LedgerEntry,
  lookup: ScheduledLookup,
): string | undefined {
  let candidate: string | undefined
  if (entry.kind.startsWith('rule_payment')) {
    candidate = entry.occurrenceKey
      ? state.paidOccurrenceSnapshots?.[entry.occurrenceKey]?.scheduledDateISO
      : undefined
  } else if (entry.kind.startsWith('debt_payment')) {
    const debt = entry.sourceId !== undefined ? lookup.debtsById.get(entry.sourceId) : undefined
    candidate = debt?.payments?.find((payment) => payment.id === entry.sourceRecordId)?.dueDateISO
  } else if (entry.kind.startsWith('receivable_collection')) {
    candidate =
      entry.sourceId !== undefined
        ? lookup.receivablesById.get(entry.sourceId)?.expectedDateISO
        : undefined
  }
  if (!isRealISODate(candidate)) return undefined
  if (candidate === entry.effectiveDateISO) return undefined
  return candidate
}

function paidEntry(
  state: FinancialState,
  entry: LedgerEntry,
  lookup: ScheduledLookup,
): QueryLedgerEntry | null {
  if (
    entry.kind === 'opening_balance' ||
    entry.kind === 'balance_adjustment' ||
    entry.kind === 'pocket_transfer' ||
    entry.kind === 'yield_accrual'
  ) {
    return null
  }

  let signedAmount = entry.amount
  if (
    (entry.kind === 'debt_payment' || entry.kind === 'debt_payment_reversal') &&
    entry.coveredPurchasePrincipal !== undefined &&
    entry.coveredPurchasePrincipal > 0
  ) {
    const netEconomic = Math.max(0, Math.abs(entry.amount) - entry.coveredPurchasePrincipal)
    if (netEconomic === 0) return null
    signedAmount = entry.amount < 0 ? -netEconomic : netEconomic
  }
  const pocketId = ledgerPrimaryPocketId(entry)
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
  const scheduledDateISO = scheduledDateFor(state, entry, lookup)
  if (scheduledDateISO) result.scheduledDateISO = scheduledDateISO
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
  const lookup: ScheduledLookup = {
    debtsById: new Map(state.debts.map((debt) => [debt.id, debt])),
    receivablesById: new Map(state.receivables.map((receivable) => [receivable.id, receivable])),
  }

  for (const entry of ledgerEntriesOverlappingRange(state, startISO, endISO)) {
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
    const row = paidEntry(state, entry, lookup)
    if (row) entries.push(row)
  }

  return { startISO, endISO, scope: 'paid', entries, omissions }
}

/**
 * A projection computed by the caller (starting on or before startISO, which
 * itself is not before today) already contains every event buildRegistered
 * reads, as long as its daily points reach endISO.
 */
function canReuseProjection(
  projection: ProjectionResult,
  startISO: string,
  endISO: string,
  todayISO: string,
): boolean {
  if (projection.error !== undefined) return false
  if (startISO < todayISO) return false
  const points = projection.points ?? []
  if (points.length === 0) return false
  if (points[0]!.dateISO > startISO) return false
  return points[points.length - 1]!.dateISO >= endISO
}

function buildRegistered(
  state: FinancialState,
  startISO: string,
  endISO: string,
  todayISO: string,
  projection?: ProjectionResult,
): QueryLedger {
  if (endISO < startISO) {
    return { startISO, endISO, scope: 'registered', entries: [], omissions: { ...EMPTY_OMISSIONS } }
  }

  const horizonDays = daysBetweenISO(startISO, endISO) + 1
  // Only timelineEvents are read here, so a fresh projection skips daily points.
  const effectiveProjection =
    projection !== undefined && canReuseProjection(projection, startISO, endISO, todayISO)
      ? projection
      : projectCashFlow(state, { startDateISO: startISO, horizonDays, includePoints: false })
  const entries: QueryLedgerEntry[] = []
  const omissions: QueryLedgerOmissions = { ...EMPTY_OMISSIONS }

  for (const event of effectiveProjection.timelineEvents) {
    if (event.scheduledDateISO < startISO || event.scheduledDateISO > endISO) continue
    if (event.source === 'transfer') {
      omissions.transfers += 1
      continue
    }
    if (event.source === 'yield') {
      omissions.yields += 1
      continue
    }
    if (event.source === 'card_purchase') continue
    // Scenario overlays only exist in temporary simulations; they are not
    // registered movements and must never reach the chat ledger.
    if (event.source === 'scenario') continue
    if (event.skipped) continue
    if (event.source === 'debt' && event.scheduledDateISO < todayISO) continue
    if (event.paid) continue
    if (event.historicalAmountUnknown) {
      omissions.unknownAmounts += 1
      continue
    }

    const signedAmount = event.amount
    const entry: QueryLedgerEntry = {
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
    }
    if (event.scheduledDateISO < todayISO) entry.overdue = true
    entries.push(entry)
  }

  return { startISO, endISO, scope: 'registered', entries, omissions }
}

export function buildQueryLedger(
  state: FinancialState,
  startISO: string,
  endISO: string,
  scope: QueryScope,
  todayISO: string,
  projection?: ProjectionResult,
): QueryLedger {
  if (endISO < startISO) {
    return { startISO, endISO, scope, entries: [], omissions: { ...EMPTY_OMISSIONS } }
  }

  if (scope === 'paid') return buildPaid(state, startISO, endISO)
  if (scope === 'registered') return buildRegistered(state, startISO, endISO, todayISO, projection)

  const paid = buildPaid(state, startISO, endISO)
  const registered = buildRegistered(state, startISO, endISO, todayISO, projection)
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
