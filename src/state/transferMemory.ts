import { currentDebtEntries } from '../domain/debtGroup'
import type { TransferEvidence } from '../domain/inbox/transferAccount'
import { reversedLedgerIds } from '../domain/ledger'
import { normalizeDebtorKey, normalizeDebtorName } from '../domain/receivable'
import type { FinancialState } from '../domain/types'
import { createMMKVStore, type SyncKeyValueStore } from '../storage/kv'

type Association = TransferEvidence | { account: string; name: string }
const key = 'sanquincena:transfer-parties:v1'
const limit = 300
let local: SyncKeyValueStore | undefined
const listeners = new Set<() => void>()

export function subscribeTransfers(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function storage(store?: SyncKeyValueStore) {
  if (store) return store
  local ??= createMMKVStore('sanquincena.transfer-parties')
  return local
}

function valid(row: unknown): row is Association {
  if (
    !row ||
    typeof row !== 'object' ||
    !('account' in row) ||
    typeof row.account !== 'string' ||
    !/^[a-z_]+:\d{8,18}$/.test(row.account)
  )
    return false
  if ('name' in row)
    return typeof row.name === 'string' && !!row.name.trim() && !('sourceId' in row)
  return (
    'sourceId' in row &&
    typeof row.sourceId === 'string' &&
    !!row.sourceId.trim() &&
    'links' in row &&
    Array.isArray(row.links) &&
    row.links.length > 0 &&
    row.links.every((id) => typeof id === 'string' && !!id.trim())
  )
}

const cache = new WeakMap<SyncKeyValueStore, { raw: string; rows: Association[] }>()
function read(store: SyncKeyValueStore): Association[] {
  const raw = store.getString(key)
  if (!raw) return []
  const saved = cache.get(store)
  if (saved?.raw === raw) return saved.rows
  try {
    const data: unknown = JSON.parse(raw)
    const rows = Array.isArray(data) ? data.slice(0, limit).filter(valid) : []
    cache.set(store, { raw, rows })
    return rows
  } catch {
    return []
  }
}

function update(change: (rows: Association[]) => Association[], store?: SyncKeyValueStore) {
  try {
    const db = storage(store)
    const next = change(read(db)).slice(0, limit)
    if (next.length) db.set(key, JSON.stringify(next))
    else db.remove(key)
    cache.delete(db)
  } catch {
    // Learning is optional. A storage failure cannot undo a completed payment.
    return
  }
  for (const notify of listeners) notify()
}

export function rememberTransfer(
  { account, sourceId, links }: TransferEvidence,
  store?: SyncKeyValueStore,
) {
  const evidence = { account, sourceId, links }
  if (!valid(evidence)) return
  update(
    (rows) => [
      evidence,
      ...rows.filter((row) => !('sourceId' in row) || row.sourceId !== sourceId),
    ],
    store,
  )
}

export function forgetTransferSource(sourceId: string, store?: SyncKeyValueStore) {
  update((rows) => rows.filter((row) => !('sourceId' in row) || row.sourceId !== sourceId), store)
}

export function clearTransferMemory(store?: SyncKeyValueStore) {
  update(() => [], store)
}

export function exportTransferMemory(store?: SyncKeyValueStore): Association[] {
  try {
    return read(storage(store)).map((row) =>
      'name' in row ? { account: row.account, name: row.name } : { ...row, links: [...row.links] },
    )
  } catch {
    return []
  }
}

export function replaceTransferMemory(rows: readonly Association[], store?: SyncKeyValueStore) {
  update(() => rows.filter(valid), store)
}

export function correctTransfer(
  account: string,
  name: string | undefined,
  store?: SyncKeyValueStore,
) {
  update((rows) => {
    const rest = rows.filter((row) => row.account !== account)
    const correction = { account, name: normalizeDebtorName(name ?? '') }
    return valid(correction) ? [correction, ...rest] : rest
  }, store)
}

// Resolve live obligations instead of copying a name into each confirmation:
// a rename follows its owner, while a reversed part invalidates the whole split.
function resolve(state: FinancialState, links: string[]) {
  const reversed = reversedLedgerIds(state)
  let name: string | undefined
  const outgoing = links[0]?.startsWith('bank:expense:')
  const current = outgoing
    ? currentDebtEntries(
        state,
        links.map((key) => key.replace(/^bank:expense:/, '')),
      )
    : undefined
  for (const link of current?.map((e) => `bank:expense:${e.id}`) ?? links) {
    const entry = state.ledger?.find((e) =>
      outgoing
        ? e.kind === 'debt_payment' && link === `bank:expense:${e.id}`
        : e.kind === 'receivable_collection' &&
          (link === e.id || (e.sourceRecordId && link === `record:${e.sourceRecordId}`)),
    )
    if (!entry?.sourceId || reversed.has(entry.id) || entry.estimatedDate || entry.reversesId)
      return
    const owner = outgoing
      ? state.debts.find((debt) => debt.id === entry.sourceId)?.creditor
      : state.receivables.find((r) => r.id === entry.sourceId)?.debtor
    if (!owner?.trim() || (name && normalizeDebtorKey(owner) !== normalizeDebtorKey(name))) return
    name ??= normalizeDebtorName(owner)
  }
  return name
}

export function transferParty(
  state: FinancialState,
  account: string,
  store?: SyncKeyValueStore,
): string | undefined {
  try {
    for (const row of read(storage(store))) {
      if (row.account !== account) continue
      const name = 'name' in row ? normalizeDebtorName(row.name) : resolve(state, row.links)
      if (name) return name
    }
  } catch {
    return
  }
}
