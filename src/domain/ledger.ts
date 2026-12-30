import { normalizePocketDeltas, sumPocketDeltas } from './pockets'
import { receivableEffect } from './receivableEffect'
import type {
  FinancialState,
  LedgerEntry,
  LedgerEntryKind,
  PocketDeltas,
  PocketId,
  VehicleExpenseKind,
} from './types'

export interface AppendLedgerInput {
  kind: LedgerEntryKind
  effectiveDateISO: string
  recordedDateISO: string
  /** Economic amount. Defaults to the sum of pocket deltas. */
  amount?: number
  pocketDeltas?: PocketDeltas
  cashAffected?: boolean
  title: string
  category: string
  sourceId?: string
  sourceRecordId?: string
  occurrenceKey?: string
  reversesId?: string
  estimatedDate?: boolean
  interest?: number
  principal?: number
  cardDebtId?: string
  installmentsTotal?: number
  coveredPurchasePrincipal?: number
  fromCommitment?: boolean
  vehicleId?: string
  vehicleExpenseKind?: VehicleExpenseKind
  employeeId?: string
  payrollPeriodKey?: string
}

export interface LedgerRangeSummary {
  income: number
  expense: number
  net: number
  cashIncome: number
  cashExpense: number
  yields: number
  transferCount: number
  entryCount: number
}

export function getLedger(state: FinancialState): readonly LedgerEntry[] {
  return state.ledger ?? []
}

/** Ledger ids are stable and never reused; max-suffix keeps imports deterministic. */
export function nextLedgerEntryId(entries: readonly LedgerEntry[]): string {
  let max = 0
  for (const entry of entries) {
    const match = /^le-(\d+)$/.exec(entry.id)
    if (!match) continue
    const value = Number(match[1])
    if (Number.isSafeInteger(value) && value > max) max = value
  }
  return `le-${max + 1}`
}

function normalizeAmount(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0
  const rounded = Math.round(value * 1e6) / 1e6
  return Object.is(rounded, -0) || rounded === 0 ? 0 : rounded
}

export function appendLedgerEntry(state: FinancialState, input: AppendLedgerInput): FinancialState {
  const entries = state.ledger ?? []
  const pocketDeltas = normalizePocketDeltas(input.pocketDeltas ?? {})
  const amount = normalizeAmount(input.amount ?? sumPocketDeltas(pocketDeltas))
  const entry: LedgerEntry = {
    id: nextLedgerEntryId(entries),
    kind: input.kind,
    effectiveDateISO: input.effectiveDateISO,
    recordedDateISO: input.recordedDateISO,
    amount,
    pocketDeltas,
    cashAffected: input.cashAffected ?? amount !== 0,
    title: input.title,
    category: input.category,
  }
  if (input.sourceId !== undefined) entry.sourceId = input.sourceId
  if (input.sourceRecordId !== undefined) entry.sourceRecordId = input.sourceRecordId
  if (input.occurrenceKey !== undefined) entry.occurrenceKey = input.occurrenceKey
  if (input.reversesId !== undefined) entry.reversesId = input.reversesId
  if (input.estimatedDate !== undefined) entry.estimatedDate = input.estimatedDate
  if (input.interest !== undefined) entry.interest = normalizeAmount(input.interest)
  if (input.principal !== undefined) entry.principal = normalizeAmount(input.principal)
  if (input.cardDebtId !== undefined) entry.cardDebtId = input.cardDebtId
  if (input.installmentsTotal !== undefined) entry.installmentsTotal = input.installmentsTotal
  if (input.coveredPurchasePrincipal !== undefined) {
    entry.coveredPurchasePrincipal = normalizeAmount(input.coveredPurchasePrincipal)
  }
  if (input.fromCommitment === true) entry.fromCommitment = true
  if (input.vehicleId !== undefined) entry.vehicleId = input.vehicleId
  if (input.vehicleExpenseKind !== undefined) {
    entry.vehicleExpenseKind = input.vehicleExpenseKind
  }
  if (input.employeeId !== undefined) entry.employeeId = input.employeeId
  if (input.payrollPeriodKey !== undefined) entry.payrollPeriodKey = input.payrollPeriodKey
  return { ...state, ledger: [...entries, entry] }
}

export function ledgerCashDelta(entry: LedgerEntry): number {
  return sumPocketDeltas(entry.pocketDeltas ?? {})
}

export function ledgerPocketDelta(entry: LedgerEntry, pocketId: PocketId): number {
  return entry.pocketDeltas?.[pocketId] ?? 0
}

/** First pocket with a non-zero delta, in entry key order. Used for labels and chat filters. */
export function ledgerPrimaryPocketId(entry: LedgerEntry): PocketId | undefined {
  for (const [pocketId, delta] of Object.entries(entry.pocketDeltas ?? {})) {
    if (delta !== 0) return pocketId
  }
  return undefined
}

/** Last payment entry for an occurrence that has not been reversed yet. */
export function findOpenOccurrencePayment(
  state: FinancialState,
  occurrenceKey: string,
): LedgerEntry | undefined {
  const entries = state.ledger ?? []
  const reversed = new Set<string>()
  for (const entry of entries) {
    if (entry.kind === 'rule_payment_reversal' && entry.reversesId) {
      reversed.add(entry.reversesId)
    }
  }
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]!
    if (
      entry.kind === 'rule_payment' &&
      entry.occurrenceKey === occurrenceKey &&
      !reversed.has(entry.id)
    ) {
      return entry
    }
  }
  return undefined
}

/** Last debt payment entry for a debt that has not been reversed yet. */
export function findOpenDebtPayment(
  state: FinancialState,
  debtId: string,
  sourceRecordId?: string,
): LedgerEntry | undefined {
  const entries = state.ledger ?? []
  const reversed = new Set<string>()
  for (const entry of entries) {
    if (entry.kind === 'debt_payment_reversal' && entry.reversesId) {
      reversed.add(entry.reversesId)
    }
  }
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]!
    if (
      entry.kind === 'debt_payment' &&
      entry.sourceId === debtId &&
      (sourceRecordId === undefined || entry.sourceRecordId === sourceRecordId) &&
      !reversed.has(entry.id)
    ) {
      return entry
    }
  }
  return undefined
}

interface LedgerMonthBucketEntry {
  index: number
  entry: LedgerEntry
}

interface LedgerMonthIndex {
  length: number
  byMonth: Map<string, LedgerMonthBucketEntry[]>
  reversed: Set<string>
  refunds: Map<string, number>
}

/**
 * Monthly index over the ledger, cached by array identity. The ledger is
 * append-only and treated immutably by callers (a new array per commit), so
 * the index is built once per array; the length check rebuilds it if the
 * same array ever grows in place.
 */
const ledgerMonthIndexCache = new WeakMap<readonly LedgerEntry[], LedgerMonthIndex>()

function ledgerMonthIndex(entries: readonly LedgerEntry[]): LedgerMonthIndex {
  const cached = ledgerMonthIndexCache.get(entries)
  if (cached !== undefined && cached.length === entries.length) return cached
  const byMonth = new Map<string, LedgerMonthBucketEntry[]>()
  const reversed = new Set<string>()
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]!
    if (entry.reversesId) reversed.add(entry.reversesId)
    const month = entry.effectiveDateISO.slice(0, 7)
    const bucket = byMonth.get(month)
    if (bucket === undefined) byMonth.set(month, [{ index, entry }])
    else bucket.push({ index, entry })
  }
  const refunds = new Map<string, number>()
  for (const entry of entries) {
    if (
      entry.kind === 'expense_refund' &&
      entry.sourceRecordId &&
      !reversed.has(entry.id) &&
      entry.amount > 0
    )
      refunds.set(entry.sourceRecordId, (refunds.get(entry.sourceRecordId) ?? 0) + entry.amount)
  }
  const built: LedgerMonthIndex = { length: entries.length, byMonth, reversed, refunds }
  ledgerMonthIndexCache.set(entries, built)
  return built
}

export function refundTotals(state: FinancialState): ReadonlyMap<string, number> {
  return ledgerMonthIndex(state.ledger ?? []).refunds
}

export function economicAmount(
  state: FinancialState,
  entry: LedgerEntry,
  refunds: ReadonlyMap<string, number>,
) {
  const effect = receivableEffect(state, entry)
  if (effect) return effect.economicAmount
  if (entry.kind === 'rule_payment' && entry.amount < 0)
    return Math.min(0, entry.amount + (refunds.get(entry.id) ?? 0))
  // The financed principal already counted as spending when the card purchase was made.
  if (
    (entry.kind === 'debt_payment' || entry.kind === 'debt_payment_reversal') &&
    (entry.coveredPurchasePrincipal ?? 0) > 0
  )
    return (
      Math.sign(entry.amount) *
      Math.max(0, Math.abs(entry.amount) - entry.coveredPurchasePrincipal!)
    )
  return entry.amount
}

/** Attribute refunds to the original purchase month. Activity retains the full
 * value of loans and repayments for the history and its allocation details. */
export function economicEntriesOverlappingRange(
  state: FinancialState,
  startISO: string,
  endISO: string,
  view: 'economic' | 'activity' = 'economic',
) {
  const totals = refundTotals(state)
  const reversed = reversedLedgerIds(state)
  return ledgerEntriesOverlappingRange(state, startISO, endISO).flatMap((entry) => {
    if (entry.kind === 'expense_refund' || entry.kind === 'expense_refund_reversal') return []
    if (entry.kind === 'pocket_transfer' && (entry.reversesId || reversed.has(entry.id))) return []
    if (view === 'activity' && entry.kind.startsWith('receivable_')) return [entry]
    const amount = economicAmount(state, entry, totals)
    if (amount === entry.amount) return [entry]
    if (amount && entry.kind.startsWith('receivable_collection'))
      return [{ ...entry, amount, category: 'Ingreso extra' }]
    return amount === 0 ? [] : [{ ...entry, amount }]
  })
}

/** An amount already reflected in the opening balance still belongs to the
 * period in which it was spent. cashAffected only controls the cash delta. */
export function isEconomicMovement(entry: LedgerEntry): boolean {
  return (
    entry.kind !== 'opening_balance' &&
    entry.kind !== 'balance_adjustment' &&
    entry.kind !== 'pocket_transfer' &&
    entry.kind !== 'yield_accrual'
  )
}

export function reversedLedgerIds(state: FinancialState): ReadonlySet<string> {
  return ledgerMonthIndex(state.ledger ?? []).reversed
}

// A category correction belongs to the paid occurrence, not to the immutable cash entry.
function categorizedEntry(
  state: FinancialState,
  entry: LedgerEntry,
  reversed: ReadonlySet<string>,
): LedgerEntry {
  if (entry.kind !== 'rule_payment' || !entry.occurrenceKey || reversed.has(entry.id)) return entry
  const snapshot = state.paidOccurrenceSnapshots?.[entry.occurrenceKey]
  return snapshot?.kind === 'expense' && snapshot.category !== entry.category
    ? { ...entry, category: snapshot.category }
    : entry
}

/**
 * Entries whose effective date falls in [startISO, endISO], in ledger order,
 * selected through the monthly index instead of scanning the whole ledger.
 */
export function ledgerEntriesOverlappingRange(
  state: FinancialState,
  startISO: string,
  endISO: string,
): LedgerEntry[] {
  if (endISO < startISO) return []
  const entries = state.ledger ?? []
  if (entries.length === 0) return []
  const { byMonth, reversed } = ledgerMonthIndex(entries)
  const startMonth = startISO.slice(0, 7)
  const endMonth = endISO.slice(0, 7)

  const inRange = (entry: LedgerEntry) =>
    entry.effectiveDateISO >= startISO && entry.effectiveDateISO <= endISO

  if (startMonth === endMonth) {
    const bucket = byMonth.get(startMonth)
    if (bucket === undefined) return []
    const result: LedgerEntry[] = []
    for (const { entry } of bucket) {
      if (inRange(entry)) result.push(categorizedEntry(state, entry, reversed))
    }
    return result
  }

  const collected: LedgerMonthBucketEntry[] = []
  for (const [month, bucket] of byMonth) {
    if (month < startMonth || month > endMonth) continue
    for (const item of bucket) collected.push(item)
  }
  collected.sort((left, right) => left.index - right.index)
  const result: LedgerEntry[] = []
  for (const { entry } of collected) {
    if (inRange(entry)) result.push(categorizedEntry(state, entry, reversed))
  }
  return result
}

export function ledgerEntriesInRange(
  state: FinancialState,
  startISO: string,
  endISO: string,
): LedgerEntry[] {
  return ledgerEntriesOverlappingRange(state, startISO, endISO)
}

function findOpenEntryBySource(
  state: FinancialState,
  kind: LedgerEntryKind,
  reversalKind: LedgerEntryKind,
  sourceId: string,
  sourceRecordId?: string,
): LedgerEntry | undefined {
  const entries = state.ledger ?? []
  const reversed = new Set<string>()
  for (const entry of entries) {
    if (entry.kind === reversalKind && entry.reversesId) {
      reversed.add(entry.reversesId)
    }
  }
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]!
    if (
      entry.kind === kind &&
      entry.sourceId === sourceId &&
      (sourceRecordId === undefined || entry.sourceRecordId === sourceRecordId) &&
      !reversed.has(entry.id)
    ) {
      return entry
    }
  }
  return undefined
}

/** Last collection entry for a receivable that has not been reversed yet. */
export function findOpenReceivableCollection(
  state: FinancialState,
  receivableId: string,
  sourceRecordId?: string,
): LedgerEntry | undefined {
  return findOpenEntryBySource(
    state,
    'receivable_collection',
    'receivable_collection_reversal',
    receivableId,
    sourceRecordId,
  )
}

/** Last disbursement entry for a receivable that has not been reversed yet. */
export function findOpenReceivableDisbursement(
  state: FinancialState,
  receivableId: string,
): LedgerEntry | undefined {
  return findOpenEntryBySource(
    state,
    'receivable_disbursement',
    'receivable_disbursement_reversal',
    receivableId,
  )
}

const NON_SPENDING_KINDS: ReadonlySet<LedgerEntryKind> = new Set<LedgerEntryKind>([
  'opening_balance',
  'balance_adjustment',
  'pocket_transfer',
])

export function summarizeLedger(
  state: FinancialState,
  startISO: string,
  endISO: string,
): LedgerRangeSummary {
  let income = 0
  let expense = 0
  let cashIncome = 0
  let cashExpense = 0
  let yields = 0
  let transferCount = 0
  let entryCount = 0
  const refunds = refundTotals(state)

  for (const entry of ledgerEntriesOverlappingRange(state, startISO, endISO)) {
    if (entry.kind === 'yield_accrual') {
      yields += entry.amount
      entryCount += 1
      continue
    }
    if (NON_SPENDING_KINDS.has(entry.kind)) {
      if (
        entry.kind === 'pocket_transfer' &&
        !entry.reversesId &&
        !reversedLedgerIds(state).has(entry.id)
      )
        transferCount += 1
      entryCount += 1
      continue
    }

    const amount = economicAmount(state, entry, refunds)
    if (entry.kind === 'expense_refund' || entry.kind === 'expense_refund_reversal') {
      if (entry.cashAffected) cashExpense -= amount
      entryCount++
      continue
    }
    const reversal = entry.kind.endsWith('_reversal')
    if (entry.cashAffected) {
      if (reversal ? entry.amount > 0 : entry.amount < 0) cashExpense -= entry.amount
      else cashIncome += entry.amount
    }
    if (reversal) {
      // A reversal reduces the bucket of the event it undoes instead of
      // inflating the opposite bucket.
      if (amount > 0) {
        expense -= amount
      } else if (amount < 0) {
        income += amount
      }
    } else if (amount > 0) {
      income += amount
    } else if (amount < 0) {
      expense += -amount
    }
    entryCount += 1
  }

  return {
    income,
    expense,
    net: income - expense,
    cashIncome,
    cashExpense,
    yields,
    transferCount,
    entryCount,
  }
}

/** Sum of all ledger deltas per pocket. Used to verify that history matches the pockets. */
export function ledgerBalanceDeltas(state: FinancialState): Record<PocketId, number> {
  const totals: Record<PocketId, number> = {}
  for (const entry of state.ledger ?? []) {
    for (const [pocketId, delta] of Object.entries(entry.pocketDeltas ?? {})) {
      totals[pocketId] = (totals[pocketId] ?? 0) + delta
    }
  }
  return totals
}
