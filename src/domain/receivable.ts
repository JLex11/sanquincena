import {
  appendLedgerEntry,
  findOpenReceivableCollection,
  findOpenReceivableDisbursement,
} from './ledger'
import { applyPocketDeltas } from './pockets'
import type { FinancialState, Receivable } from './types'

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

function normalizeDebtorName(debtor: string): string {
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
          ) ||
          a.index - b.index,
      )
    const pendingReceivables = pending.map((entry) => entry.receivable)
    const collectedReceivables = collected.map((entry) => entry.receivable)
    const pendingTotal = pendingReceivables.reduce(
      (acc, receivable) => acc + Math.max(0, receivable.amount),
      0,
    )
    const collectedTotal = collectedReceivables.reduce(
      (acc, receivable) => acc + Math.max(0, receivable.amount),
      0,
    )
    const heroKind: ReceivableGroupHeroKind = pendingReceivables.length > 0 ? 'pending' : 'collected'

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
  if (!target) return state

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
  if (!target || target.collected === collected) return state
  const delta = collected ? (addToOperating ? target.amount : 0) : -(target.collectionCredit ?? 0)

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
      amount: target.amount,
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
    amount: -target.amount,
    pocketDeltas: { operating: delta },
    cashAffected: delta !== 0,
    title: target.title,
    category: 'Por cobrar',
    sourceId: target.id,
    ...(collection ? { reversesId: collection.id } : {}),
  })
}
