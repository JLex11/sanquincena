import type {
  CollectionSplit,
  CollectionSplitInput,
  CollectionSplitResult,
} from './collectionSplit'
import { formatCOP } from './format'
import {
  appendLedgerEntry,
  findOpenReceivableCollection,
  findOpenReceivableDisbursement,
} from './ledger'
import { applyPocketDeltas, OPERATING_POCKET_ID } from './pockets'
import { isValidISODate } from './recurrence/cadence'
import type { FinancialState, PocketId, Receivable, ReceivableCollectionRecord } from './types'

export function wasCollectionReversed(
  receivables: readonly Receivable[],
  receivableId?: string,
  collectionId?: string,
) {
  return (
    receivables
      .find((row) => row.id === receivableId)
      ?.collections?.some((entry) => entry.id === collectionId && entry.reversed) === true
  )
}

export function activeReceivableCollections(
  receivable: Receivable,
): readonly ReceivableCollectionRecord[] {
  return (receivable.collections ?? []).filter((entry) => !entry.reversed && entry.amount > 0)
}

export function receivableCollectedAmount(receivable: Receivable): number {
  const active = activeReceivableCollections(receivable)
  if (active.length > 0) {
    return active.reduce((sum, entry) => sum + Math.max(0, Math.round(entry.amount)), 0)
  }
  return receivable.collected ? Math.max(0, Math.round(receivable.amount)) : 0
}

export function hasSplitCollection(receivable: Receivable) {
  return activeReceivableCollections(receivable).some((entry) => entry.id.startsWith('split:'))
}

export function receivableRemainingAmount(receivable: Receivable): number {
  if (receivable.collected) return 0
  return Math.max(0, Math.round(receivable.amount) - receivableCollectedAmount(receivable))
}

export function isReceivablePartiallyCollected(receivable: Receivable): boolean {
  return !receivable.collected && receivableCollectedAmount(receivable) > 0
}

export function receivableProgressFraction(receivable: Receivable): number {
  const total = Math.max(0, Math.round(receivable.amount))
  if (total <= 0) return receivable.collected ? 1 : 0
  const collected = receivableCollectedAmount(receivable)
  return Math.max(0, Math.min(1, collected / total))
}

/** Half of the remaining balance, rounded to the nearest thousand. */
export function receivableHalfAmount(remaining: number): number {
  const safe = Math.max(0, Math.round(remaining))
  if (safe <= 0) return 0
  const rounded = Math.round(safe / 2 / 1000) * 1000
  if (rounded <= 0) return Math.min(1000, safe)
  return Math.min(rounded, safe)
}

/** Amounts offered as quick chips in the collection sheet, in display order. */
export function receivableCollectionChipAmounts(remaining: number): number[] {
  const safe = Math.max(0, Math.round(remaining))
  if (safe <= 0) return []
  const candidates = [safe, receivableHalfAmount(safe)]
  if (safe >= 100_000) candidates.push(100_000)
  const unique: number[] = []
  for (const amount of candidates) {
    if (amount > 0 && amount <= safe && !unique.includes(amount)) unique.push(amount)
  }
  return unique
}

export function receivableCollectionError(amount: number, remaining: number): string | null {
  const safeAmount = Number.isFinite(amount) ? Math.round(amount) : 0
  const safeRemaining = Math.max(0, Math.round(remaining))
  if (safeAmount <= 0) return 'Ingresa un monto mayor que cero.'
  if (safeRemaining <= 0) return 'Esta cuenta ya está saldada.'
  if (safeAmount > safeRemaining) {
    return `No puede superar el saldo de ${formatCOP(safeRemaining)}.`
  }
  return null
}

export type ReceivableGroupHeroKind = 'pending' | 'collected'

export interface ReceivableGroup {
  /** Normalized grouping key: debtor trimmed, inner whitespace collapsed, lowercased. */
  key: string
  /** Display name from the first occurrence, trimmed and whitespace-collapsed. */
  debtor: string
  /** Pending accounts first (earliest expected date first), then collected (most recent collection first). */
  receivables: Receivable[]
  pendingReceivables: Receivable[]
  collectedReceivables: Receivable[]
  pendingTotal: number
  collectedTotal: number
  /** Amount the card hero shows: the pending total, or the collected total when nothing is pending. */
  heroTotal: number
  heroKind: ReceivableGroupHeroKind
  /** Earliest expected collection date among pending accounts, or null when none is pending. */
  nextCollectionDateISO: string | null
  /** Most recent collection reference (collectedAtISO, falling back to the expected date) among collected accounts. */
  lastCollectionDateISO: string | null
  /** True when any pending account's expected date is before todayISO. */
  hasOverduePending: boolean
}

export function normalizeDebtorName(debtor: string): string {
  return debtor.normalize('NFC').trim().replace(/\s+/g, ' ')
}

/**
 * Grouping key for a debtor: Unicode-NFC, case- and whitespace-insensitive,
 * accent-sensitive (accented and unaccented spellings stay separate on
 * purpose — merging by stripping accents could join two different people;
 * NFC keeps differently-encoded spellings of the same name together).
 */
export function normalizeDebtorKey(debtor: string): string {
  return normalizeDebtorName(debtor).toLowerCase()
}

function collectedReferenceDate(receivable: Receivable): string {
  return receivable.collectedAtISO ?? receivable.expectedDateISO
}

interface ReceivableGroupDraft {
  key: string
  debtor: string
  firstIndex: number
  entries: Array<{ receivable: Receivable; index: number }>
}

/**
 * Groups receivables by debtor for the "Me deben" cards.
 * Groups with pending accounts come first, ordered by their next collection
 * date; fully collected groups follow, most recently collected first.
 */
export function groupReceivablesByDebtor(
  receivables: readonly Receivable[],
  todayISO: string,
): ReceivableGroup[] {
  const drafts = new Map<string, ReceivableGroupDraft>()
  receivables.forEach((receivable, index) => {
    const key = normalizeDebtorKey(receivable.debtor)
    const draft = drafts.get(key)
    if (draft) {
      draft.entries.push({ receivable, index })
    } else {
      drafts.set(key, {
        key,
        debtor: normalizeDebtorName(receivable.debtor),
        firstIndex: index,
        entries: [{ receivable, index }],
      })
    }
  })

  const groups: Array<{ group: ReceivableGroup; firstIndex: number }> = []
  for (const draft of drafts.values()) {
    const pending = draft.entries
      .filter((entry) => !entry.receivable.collected)
      .sort(
        (a, b) =>
          a.receivable.expectedDateISO.localeCompare(b.receivable.expectedDateISO) ||
          a.index - b.index,
      )
    const collected = draft.entries
      .filter((entry) => entry.receivable.collected)
      .sort(
        (a, b) =>
          collectedReferenceDate(b.receivable).localeCompare(
            collectedReferenceDate(a.receivable),
          ) || a.index - b.index,
      )
    const pendingReceivables = pending.map((entry) => entry.receivable)
    const collectedReceivables = collected.map((entry) => entry.receivable)
    const pendingTotal = pendingReceivables.reduce(
      (acc, receivable) => acc + receivableRemainingAmount(receivable),
      0,
    )
    const collectedTotal =
      collectedReceivables.reduce((acc, receivable) => acc + Math.max(0, receivable.amount), 0) +
      pendingReceivables.reduce((acc, receivable) => acc + receivableCollectedAmount(receivable), 0)
    const heroKind: ReceivableGroupHeroKind =
      pendingReceivables.length > 0 ? 'pending' : 'collected'

    groups.push({
      firstIndex: draft.firstIndex,
      group: {
        key: draft.key,
        debtor: draft.debtor,
        receivables: [...pendingReceivables, ...collectedReceivables],
        pendingReceivables,
        collectedReceivables,
        pendingTotal,
        collectedTotal,
        heroTotal: heroKind === 'pending' ? pendingTotal : collectedTotal,
        heroKind,
        nextCollectionDateISO: pendingReceivables[0]?.expectedDateISO ?? null,
        lastCollectionDateISO: collectedReceivables[0]
          ? collectedReferenceDate(collectedReceivables[0])
          : null,
        hasOverduePending: pendingReceivables.some(
          (receivable) => receivable.expectedDateISO < todayISO,
        ),
      },
    })
  }

  groups.sort((a, b) => {
    const aPending = a.group.nextCollectionDateISO
    const bPending = b.group.nextCollectionDateISO
    if (aPending !== null && bPending !== null) {
      return aPending.localeCompare(bPending) || a.firstIndex - b.firstIndex
    }
    if (aPending !== null) return -1
    if (bPending !== null) return 1
    const aLast = a.group.lastCollectionDateISO ?? ''
    const bLast = b.group.lastCollectionDateISO ?? ''
    return bLast.localeCompare(aLast) || a.firstIndex - b.firstIndex
  })

  return groups.map((entry) => entry.group)
}

export function saveReceivableDetails(
  id: string,
  input: Pick<
    Receivable,
    'debtor' | 'contactPhone' | 'title' | 'amount' | 'expectedDateISO' | 'collected'
  >,
  existing?: Receivable,
): Receivable {
  const contactPhone = input.contactPhone?.trim()
  const saved: Receivable = {
    ...existing,
    id,
    debtor: input.debtor,
    title: input.title,
    amount: Math.max(0, Math.round(input.amount)),
    expectedDateISO: input.expectedDateISO,
    includedInProjection: true,
    collected: input.collected,
  }
  // An empty phone clears a previously captured one instead of leaking it
  // through the ...existing spread above.
  if (contactPhone) saved.contactPhone = contactPhone
  else delete saved.contactPhone
  return saved
}

export function upsertReceivableInState(
  state: FinancialState,
  id: string,
  input: Pick<
    Receivable,
    'debtor' | 'contactPhone' | 'title' | 'amount' | 'expectedDateISO' | 'collected'
  >,
  options?: { deductFromOperating?: boolean; todayISO?: string },
): { state: FinancialState; receivable: Receivable } {
  const existing = state.receivables.find((receivable) => receivable.id === id)
  if (existing && hasSplitCollection(existing)) return { state, receivable: existing }
  let saved = saveReceivableDetails(id, input, existing)
  const shouldDeduct =
    !existing && !saved.collected && options?.deductFromOperating === true && saved.amount > 0
  const todayISO = options?.todayISO ?? state.anchorDateISO

  if (shouldDeduct) {
    saved = {
      ...saved,
      disbursementDebit: saved.amount,
      disbursedAtISO: todayISO,
    }
  }

  const existsIdx = state.receivables.findIndex((receivable) => receivable.id === id)
  const receivables =
    existsIdx >= 0
      ? state.receivables.map((receivable, idx) => (idx === existsIdx ? saved : receivable))
      : [...state.receivables, saved]

  const next: FinancialState = {
    ...state,
    initialized: true,
    pockets: shouldDeduct
      ? applyPocketDeltas(state.pockets, { operating: -saved.amount })
      : state.pockets,
    receivables,
  }

  if (!shouldDeduct) {
    return { state: next, receivable: saved }
  }

  return {
    receivable: saved,
    state: appendLedgerEntry(next, {
      kind: 'receivable_disbursement',
      effectiveDateISO: todayISO,
      recordedDateISO: todayISO,
      amount: -saved.amount,
      pocketDeltas: { operating: -saved.amount },
      cashAffected: true,
      title: saved.title,
      category: 'Por cobrar',
      sourceId: saved.id,
    }),
  }
}

export function deleteReceivableFromState(
  state: FinancialState,
  receivableId: string,
  options?: { reverseDisbursement?: boolean; todayISO?: string },
): FinancialState {
  const target = state.receivables.find((receivable) => receivable.id === receivableId)
  if (!target || hasSplitCollection(target)) return state

  const debit =
    options?.reverseDisbursement && !target.collected ? (target.disbursementDebit ?? 0) : 0
  const receivables = state.receivables.filter((receivable) => receivable.id !== receivableId)

  const next: FinancialState = {
    ...state,
    pockets: debit > 0 ? applyPocketDeltas(state.pockets, { operating: debit }) : state.pockets,
    receivables,
  }

  if (debit <= 0) return next

  const todayISO = options?.todayISO ?? state.anchorDateISO
  const disbursement = findOpenReceivableDisbursement(state, receivableId)
  return appendLedgerEntry(next, {
    kind: 'receivable_disbursement_reversal',
    effectiveDateISO: todayISO,
    recordedDateISO: todayISO,
    amount: debit,
    pocketDeltas: { operating: debit },
    cashAffected: true,
    title: target.title,
    category: 'Por cobrar',
    sourceId: target.id,
    ...(disbursement ? { reversesId: disbursement.id } : {}),
  })
}

export function setReceivableCollected(
  state: FinancialState,
  receivableId: string,
  collected: boolean,
  addToOperating: boolean,
  todayISO: string = state.anchorDateISO,
): FinancialState {
  const target = state.receivables.find((receivable) => receivable.id === receivableId)
  if (!target || target.collected === collected || hasSplitCollection(target)) return state
  const remaining = receivableRemainingAmount(target)
  const delta = collected ? (addToOperating ? remaining : 0) : -(target.collectionCredit ?? 0)
  const ledgerAmount = collected ? remaining : -(target.collectionCredit ?? target.amount)

  const receivables = state.receivables.map((receivable) => {
    if (receivable.id !== receivableId) return receivable
    if (collected) {
      return {
        ...receivable,
        collected,
        collectionCredit: delta,
        collectedAtISO: todayISO,
        collectedDateEstimated: undefined,
      }
    }
    return {
      ...receivable,
      collected,
      collectionCredit: 0,
      collectedAtISO: undefined,
      collectedDateEstimated: undefined,
    }
  })

  const next: FinancialState = {
    ...state,
    initialized: true,
    pockets: applyPocketDeltas(state.pockets, { operating: delta }),
    receivables,
  }

  if (collected) {
    return appendLedgerEntry(next, {
      kind: 'receivable_collection',
      effectiveDateISO: todayISO,
      recordedDateISO: todayISO,
      amount: ledgerAmount,
      pocketDeltas: { operating: delta },
      cashAffected: addToOperating && delta !== 0,
      title: target.title,
      category: 'Por cobrar',
      sourceId: target.id,
    })
  }

  const collection = findOpenReceivableCollection(state, receivableId)
  if (!collection && delta === 0) return next

  return appendLedgerEntry(next, {
    kind: 'receivable_collection_reversal',
    effectiveDateISO: todayISO,
    recordedDateISO: todayISO,
    amount: ledgerAmount,
    pocketDeltas: { operating: delta },
    cashAffected: delta !== 0,
    title: target.title,
    category: 'Por cobrar',
    sourceId: target.id,
    ...(collection ? { reversesId: collection.id } : {}),
  })
}

export interface RecordReceivableCollectionInput {
  receivableId: string
  amount: number
  dateISO: string
  recordId: string
  pocketId?: PocketId
  affectsCash?: boolean
}

export type RecordReceivableCollectionResult =
  | {
      ok: true
      state: FinancialState
      record: ReceivableCollectionRecord
      appliedAmount: number
      remainingAfter: number
      settled: boolean
    }
  | { ok: false; error: string }

/**
 * Records a partial or full collection against a pending receivable.
 * Caps the applied amount at the remaining balance so a larger transfer never
 * produces a negative pending balance, credits the target pocket when
 * `affectsCash` is true, and appends an immutable ledger entry.
 */
export function recordReceivableCollectionInState(
  state: FinancialState,
  input: RecordReceivableCollectionInput,
): RecordReceivableCollectionResult {
  const target = state.receivables.find((receivable) => receivable.id === input.receivableId)
  if (!target) {
    return { ok: false, error: 'No encontramos esa cuenta por cobrar.' }
  }
  const remaining = receivableRemainingAmount(target)
  if (target.collected || remaining <= 0) {
    return { ok: false, error: 'Esta cuenta por cobrar ya está saldada.' }
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    return { ok: false, error: 'El monto del abono debe ser mayor a $0.' }
  }

  const appliedAmount = Math.min(Math.round(input.amount), remaining)
  if (appliedAmount <= 0) {
    return { ok: false, error: 'No queda saldo pendiente por cobrar.' }
  }

  const requestedPocketId = input.pocketId ?? OPERATING_POCKET_ID
  const pocketId = state.pockets.some((pocket) => pocket.id === requestedPocketId)
    ? requestedPocketId
    : OPERATING_POCKET_ID
  const affectsCash = input.affectsCash !== false
  const remainingAfter = Math.max(0, remaining - appliedAmount)
  const settled = remainingAfter === 0

  const record: ReceivableCollectionRecord = {
    id: input.recordId,
    dateISO: input.dateISO,
    amount: appliedAmount,
    pocketId,
    cashAffected: affectsCash,
  }

  const receivables = state.receivables.map((receivable) => {
    if (receivable.id !== target.id) return receivable
    const nextCollections = [...(receivable.collections ?? []), record]
    return {
      ...receivable,
      collections: nextCollections,
      collected: settled,
      ...(settled
        ? {
            collectedAtISO: input.dateISO,
            collectedDateEstimated: undefined,
          }
        : {}),
    }
  })

  const pocketDeltas = affectsCash ? { [pocketId]: appliedAmount } : {}
  const next: FinancialState = {
    ...state,
    initialized: true,
    pockets: affectsCash ? applyPocketDeltas(state.pockets, pocketDeltas) : state.pockets,
    receivables,
  }

  const withLedger = appendLedgerEntry(next, {
    kind: 'receivable_collection',
    effectiveDateISO: input.dateISO,
    recordedDateISO: input.dateISO,
    amount: appliedAmount,
    pocketDeltas,
    cashAffected: affectsCash,
    title: settled ? target.title : `Abono · ${target.title}`,
    category: 'Por cobrar',
    sourceId: target.id,
    sourceRecordId: record.id,
  })

  return {
    ok: true,
    state: withLedger,
    record,
    appliedAmount,
    remainingAfter,
    settled,
  }
}

function splitPlan(
  receivables: readonly Receivable[],
  amount: number,
  value: CollectionSplit | undefined,
) {
  if (!value || !Number.isSafeInteger(amount) || amount <= 0 || !value.allocations.length) return
  const first = receivables.find((row) => row.id === value.allocations[0]?.receivableId)
  if (!first) return
  const key = normalizeDebtorKey(first.debtor)
  const group = receivables.filter((row) => normalizeDebtorKey(row.debtor) === key)
  const balances = new Map(group.map((row) => [row.id, receivableRemainingAmount(row)]))
  const allocations = new Map<string, number>()
  let left = amount
  for (const part of value.allocations) {
    if (
      !Number.isSafeInteger(part.amount) ||
      part.amount <= 0 ||
      part.amount > (balances.get(part.receivableId) ?? 0) ||
      part.amount > left ||
      allocations.has(part.receivableId)
    )
      return
    allocations.set(part.receivableId, part.amount)
    left -= part.amount
  }
  if (left !== (value.extraIncome ?? 0)) return
  const remainingAfter = group.reduce(
    (sum, row) => sum + receivableRemainingAmount(row) - (allocations.get(row.id) ?? 0),
    0,
  )
  if (!Number.isSafeInteger(remainingAfter) || (left && remainingAfter)) return
  return { allocations, first, remainingAfter }
}

export function isCompleteSplit(
  receivables: readonly Receivable[],
  amount: number,
  value: CollectionSplit | undefined,
): boolean {
  return splitPlan(receivables, amount, value) !== undefined
}

/** A single bank receipt owns the money. Its per-account records only describe the allocation. */
export function recordCollectionSplit(
  state: FinancialState,
  input: CollectionSplitInput,
  splitId: string,
): CollectionSplitResult & { state: FinancialState } {
  const plan = splitPlan(state.receivables, input.amount, input)
  if (!plan || !isValidISODate(input.dateISO))
    return {
      state,
      ok: false,
      error: 'Revisa el reparto. El monto debe coincidir con los saldos pendientes.',
    }
  const singleId = splitId.replace(/^split:/, 'rcol:')
  const recordId = plan.allocations.size === 1 && !input.extraIncome ? singleId : splitId
  const sameReceipt = (id?: string) => id === singleId || id === splitId
  if (
    !splitId.startsWith('split:') ||
    state.receivables.some((row) => row.collections?.some((entry) => sameReceipt(entry.id))) ||
    state.ledger?.some((entry) => sameReceipt(entry.sourceRecordId))
  )
    return { state, ok: false, error: 'Este cobro ya se registró.' }
  const { first, allocations, remainingAfter } = plan
  const pocketId = input.pocketId ?? OPERATING_POCKET_ID
  const pocket = state.pockets.find((row) => row.id === pocketId && !row.archived)
  if (
    !pocket ||
    (input.affectsCash && Math.abs(pocket.balance + input.amount) > Number.MAX_SAFE_INTEGER)
  )
    return { state, ok: false, error: 'Revisa el bolsillo de destino.' }
  const receivables = state.receivables.map((row) => {
    const amount = allocations.get(row.id)
    if (!amount) return row
    const collected = amount === receivableRemainingAmount(row)
    const record: ReceivableCollectionRecord = {
      id: recordId,
      dateISO: input.dateISO,
      amount,
      pocketId,
      cashAffected: input.affectsCash,
    }
    return {
      ...row,
      collections: [...(row.collections ?? []), record],
      collected,
      ...(collected ? { collectedAtISO: input.dateISO, collectedDateEstimated: undefined } : {}),
    }
  })
  const pocketDeltas = input.affectsCash ? { [pocketId]: input.amount } : {}
  const next = appendLedgerEntry(
    {
      ...state,
      initialized: true,
      receivables,
      pockets: input.affectsCash ? applyPocketDeltas(state.pockets, pocketDeltas) : state.pockets,
    },
    {
      kind: 'receivable_collection',
      sourceId: first.id,
      sourceRecordId: recordId,
      title: `Cobro de ${first.debtor}${input.extraIncome ? ` · Ingreso extra ${formatCOP(input.extraIncome)}` : ''}`,
      principal: input.amount - (input.extraIncome ?? 0),
      category: 'Por cobrar',
      effectiveDateISO: input.dateISO,
      recordedDateISO: input.dateISO,
      amount: input.amount,
      pocketDeltas,
      cashAffected: input.affectsCash,
    },
  )
  return {
    state: next,
    ok: true,
    receivableId: first.id,
    collectionId: recordId,
    pocketId,
    remainingAfter,
    settled: remainingAfter === 0,
  }
}

export type ReverseReceivableCollectionResult =
  | { ok: true; state: FinancialState; reversed: ReceivableCollectionRecord }
  | { ok: false; error: string }

/**
 * Reverses a previously recorded collection entry (partial or full). Only
 * touches the pocket balance if the record's `cashAffected` flag is still true
 * (reconciliation clears it once the pocket balance has been anchored).
 */
export function reverseReceivableCollectionInState(
  state: FinancialState,
  receivableId: string,
  collectionId: string,
  todayISO: string = state.anchorDateISO,
): ReverseReceivableCollectionResult {
  const target = state.receivables.find((receivable) => receivable.id === receivableId)
  if (!target) {
    return { ok: false, error: 'No encontramos esa cuenta por cobrar.' }
  }
  const entry = (target.collections ?? []).find(
    (item) => item.id === collectionId && !item.reversed,
  )
  if (!entry) {
    return { ok: false, error: 'Ese abono ya fue revertido o no existe.' }
  }

  const split = collectionId.startsWith('split:')
  const ownerId = split
    ? state.ledger?.find(
        (item) => item.kind === 'receivable_collection' && item.sourceRecordId === collectionId,
      )?.sourceId
    : receivableId
  const original = ownerId ? findOpenReceivableCollection(state, ownerId, collectionId) : undefined
  const amount = split && original ? original.amount : entry.amount
  if (split) {
    const parts = state.receivables.flatMap(
      (row) => row.collections?.filter((part) => part.id === collectionId) ?? [],
    )
    if (
      !original ||
      !state.receivables.some(
        (row) => row.id === ownerId && row.collections?.some((part) => part.id === collectionId),
      ) ||
      parts.some(
        (part) =>
          part.reversed ||
          part.pocketId !== entry.pocketId ||
          part.cashAffected !== entry.cashAffected ||
          part.dateISO !== entry.dateISO,
      ) ||
      parts.reduce((sum, part) => sum + part.amount, 0) > amount
    )
      return { ok: false, error: 'No se pudo deshacer el cobro completo.' }
  }
  const receivables = state.receivables.map((receivable) => {
    if (
      receivable.id !== receivableId &&
      !(split && receivable.collections?.some((item) => item.id === collectionId))
    )
      return receivable
    const nextCollections = (receivable.collections ?? []).map((item) =>
      item.id === collectionId ? { ...item, reversed: true } : item,
    )
    const activeSum = nextCollections
      .filter((item) => !item.reversed && item.amount > 0)
      .reduce((sum, item) => sum + Math.max(0, Math.round(item.amount)), 0)
    const stillSettled =
      activeSum >= Math.max(0, Math.round(receivable.amount)) && receivable.amount > 0
    return {
      ...receivable,
      collections: nextCollections,
      collected: stillSettled,
      ...(stillSettled
        ? {}
        : {
            collectedAtISO: undefined,
            collectedDateEstimated: undefined,
          }),
    }
  })

  const delta = entry.cashAffected ? -amount : 0
  const pocketDeltas = delta !== 0 ? { [entry.pocketId]: delta } : {}
  const next: FinancialState = {
    ...state,
    pockets: delta !== 0 ? applyPocketDeltas(state.pockets, pocketDeltas) : state.pockets,
    receivables,
  }

  const withLedger = appendLedgerEntry(next, {
    kind: 'receivable_collection_reversal',
    effectiveDateISO: todayISO,
    recordedDateISO: todayISO,
    amount: -amount,
    pocketDeltas,
    cashAffected: delta !== 0,
    title: `Reverso abono · ${split ? original?.title : target.title}`,
    ...(original?.principal !== undefined ? { principal: original.principal } : {}),
    category: 'Por cobrar',
    sourceId: ownerId,
    sourceRecordId: entry.id,
    ...(original ? { reversesId: original.id } : {}),
  })

  return { ok: true, state: withLedger, reversed: split ? { ...entry, amount } : entry }
}
