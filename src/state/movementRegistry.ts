import { daysBetweenISO } from '../domain/format'
import { isValidISODate } from '../domain/inbox/dates'
import { merchantKey } from '../domain/receipt/text'
import { createMMKVStore, type SyncKeyValueStore } from '../storage/kv'

export const MOVEMENT_REGISTRY_KEY = 'sanquincena:movement-registry'
export const MOVEMENT_REGISTRY_SCHEMA_VERSION = 1 as const
export const MOVEMENT_REGISTRY_MAX_ENTRIES = 300
export const MOVEMENT_REGISTRY_MAX_AGE_DAYS = 45

const DAY_MS = 86_400_000
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/

export type MovementSourceKind = 'receipt' | 'inbox' | 'assistant'

export interface RegisteredMovementInput {
  strongKey?: string
  softKey?: string
  /** Signed economic movement: negative expense, positive income. */
  amount: number
  /** Date the money moved, as YYYY-MM-DD or an ISO timestamp. */
  occurredAtISO: string
  /** Counterparty key, raw or already normalized. */
  partyKey?: string
  sourceKind: MovementSourceKind
  sourceId: string
  collectionIds?: string[]
}

export interface MovementRecord {
  strongKey?: string
  softKey?: string
  amount: number
  occurredAtISO: string
  partyKey: string
  sourceKind: MovementSourceKind
  sourceId: string
  collectionIds?: string[]
  recordedAtISO: string
}

export interface MovementMatchInput {
  strongKey?: string
  softKey?: string
  amount?: number
  occurredAtISO?: string
  partyKey?: string
  /** Ignore the record owned by this source, e.g. the item being re-confirmed. */
  excludeSource?: { kind: MovementSourceKind; id: string }
}

export interface MovementRegistryDeps {
  store?: SyncKeyValueStore
  now?: () => Date
}

interface MovementRegistryDocument {
  schemaVersion: 1
  records: MovementRecord[]
}

const SOURCE_KINDS = new Set<MovementSourceKind>(['receipt', 'inbox', 'assistant'])

let defaultStore: SyncKeyValueStore | undefined

function resolveStore(deps?: MovementRegistryDeps): SyncKeyValueStore {
  if (deps?.store !== undefined) return deps.store
  if (defaultStore === undefined) defaultStore = createMMKVStore('sanquincena.dedupe')
  return defaultStore
}

function nowFrom(deps?: MovementRegistryDeps): Date {
  const now = deps?.now?.() ?? new Date()
  return Number.isFinite(now.getTime()) ? now : new Date()
}

/** Same folding as receipt identities, so keys from both sources compare. */
export function movementPartyKey(value: string | undefined): string {
  return merchantKey(value)
}

function dateOnlyISO(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  const candidate = value.slice(0, 10)
  if (!DATE_ONLY_RE.test(candidate)) return undefined
  // Date.parse would silently normalize 2026-02-31 to March; the registry
  // needs real calendar dates because it feeds daysBetweenISO and the UI.
  return isValidISODate(candidate) ? candidate : undefined
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

function isMovementRecord(value: unknown): value is MovementRecord {
  if (value === null || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  if (
    record.collectionIds !== undefined &&
    (!Array.isArray(record.collectionIds) ||
      !record.collectionIds.every((id) => typeof id === 'string' && id.length > 0))
  )
    return false
  if (typeof record.sourceId !== 'string' || record.sourceId.trim() === '') return false
  if (
    typeof record.sourceKind !== 'string' ||
    !SOURCE_KINDS.has(record.sourceKind as MovementSourceKind)
  ) {
    return false
  }
  if (typeof record.amount !== 'number' || !Number.isFinite(record.amount)) return false
  if (typeof record.partyKey !== 'string') return false
  if (
    typeof record.recordedAtISO !== 'string' ||
    !Number.isFinite(Date.parse(record.recordedAtISO))
  ) {
    return false
  }
  if (
    dateOnlyISO(typeof record.occurredAtISO === 'string' ? record.occurredAtISO : undefined) ===
    undefined
  ) {
    return false
  }
  if (record.strongKey !== undefined && typeof record.strongKey !== 'string') return false
  if (record.softKey !== undefined && typeof record.softKey !== 'string') return false
  return true
}

interface MovementRegistryCacheEntry {
  raw: string | undefined
  records: MovementRecord[]
}

const registryCaches = new WeakMap<SyncKeyValueStore, MovementRegistryCacheEntry>()

function parseDocument(raw: string | undefined): MovementRecord[] {
  if (raw === undefined) return []
  try {
    const parsed = JSON.parse(raw) as Partial<MovementRegistryDocument>
    if (
      parsed.schemaVersion !== MOVEMENT_REGISTRY_SCHEMA_VERSION ||
      !Array.isArray(parsed.records)
    ) {
      return []
    }
    return parsed.records.filter(isMovementRecord)
  } catch {
    return []
  }
}

/**
 * Reads the validated records, reusing the RAM cache while the stored raw
 * string is unchanged. External writes (another instance over the same
 * store) change the raw string and therefore miss the cache.
 */
function loadRecords(store: SyncKeyValueStore): MovementRecord[] {
  const raw = store.getString(MOVEMENT_REGISTRY_KEY)
  const cached = registryCaches.get(store)
  if (cached !== undefined && cached.raw === raw) return cached.records
  const records = parseDocument(raw)
  registryCaches.set(store, { raw, records })
  return records
}

function loadDocument(store: SyncKeyValueStore): MovementRegistryDocument {
  return { schemaVersion: MOVEMENT_REGISTRY_SCHEMA_VERSION, records: loadRecords(store) }
}

function saveDocument(store: SyncKeyValueStore, records: readonly MovementRecord[]): void {
  const raw = JSON.stringify({ schemaVersion: MOVEMENT_REGISTRY_SCHEMA_VERSION, records })
  store.set(MOVEMENT_REGISTRY_KEY, raw)
  registryCaches.set(store, { raw, records: [...records] })
}

/**
 * Drops records outside the retention window and keeps only the newest ones.
 * Retention is measured from when the movement was registered, not from the
 * movement date, so a backfilled movement still protects against duplicates.
 */
function pruneRecords(
  records: readonly MovementRecord[],
  now: Date,
  maxAgeDays = MOVEMENT_REGISTRY_MAX_AGE_DAYS,
  maxEntries = MOVEMENT_REGISTRY_MAX_ENTRIES,
): MovementRecord[] {
  const nowMs = now.getTime()
  const maxAge = Math.max(1, maxAgeDays) * DAY_MS
  const timed: Array<{ record: MovementRecord; recordedAt: number }> = []
  for (const record of records) {
    const recordedAt = Date.parse(record.recordedAtISO)
    if (Number.isFinite(recordedAt) && nowMs - recordedAt <= maxAge) {
      timed.push({ record, recordedAt })
    }
  }
  timed.sort((left, right) => right.recordedAt - left.recordedAt)
  return timed.slice(0, Math.max(1, maxEntries)).map((entry) => entry.record)
}

function readRecords(deps?: MovementRegistryDeps): MovementRecord[] {
  const store = resolveStore(deps)
  const stored = loadDocument(store)
  const pruned = pruneRecords(stored.records, nowFrom(deps))
  if (pruned.length !== stored.records.length) saveDocument(store, pruned)
  return pruned
}

/**
 * Records a movement that was just registered. The registry is best-effort:
 * a storage failure must never undo a successful registration.
 */
export function registeredCollectionIds(deps?: MovementRegistryDeps): string[] {
  return pruneRecords(loadRecords(resolveStore(deps)), nowFrom(deps)).flatMap(
    (record) => record.collectionIds ?? [],
  )
}

export function recordRegisteredMovement(
  input: RegisteredMovementInput,
  deps?: MovementRegistryDeps,
): void {
  if (!Number.isFinite(input.amount)) return
  if (input.sourceId.trim() === '') return
  if (!SOURCE_KINDS.has(input.sourceKind)) return
  const occurredAtISO = dateOnlyISO(input.occurredAtISO)
  if (occurredAtISO === undefined) return

  try {
    const store = resolveStore(deps)
    const now = nowFrom(deps)
    const records = pruneRecords(loadDocument(store).records, now)
    const record: MovementRecord = {
      ...(nonEmpty(input.strongKey) !== undefined ? { strongKey: nonEmpty(input.strongKey) } : {}),
      ...(nonEmpty(input.softKey) !== undefined ? { softKey: nonEmpty(input.softKey) } : {}),
      amount: input.amount,
      occurredAtISO,
      partyKey: movementPartyKey(input.partyKey),
      sourceKind: input.sourceKind,
      sourceId: input.sourceId.trim(),
      ...(input.collectionIds?.length ? { collectionIds: input.collectionIds } : {}),
      recordedAtISO: now.toISOString(),
    }
    // Re-registering the same source (undo + confirm) replaces its old entry.
    const next = [
      record,
      ...records.filter(
        (entry) => !(entry.sourceKind === input.sourceKind && entry.sourceId === input.sourceId),
      ),
    ]
    saveDocument(store, pruneRecords(next, now))
  } catch {
    // Dedupe is advisory; keep the registration even if the registry fails.
  }
}

function partiesOverlap(recordParty: string, queryParty: string): boolean {
  if (recordParty === '' || queryParty === '') return false
  if (recordParty === queryParty) return true
  // Short keys ("jp", "bc") match too many unrelated parties.
  if (recordParty.length < 4 || queryParty.length < 4) return false
  return recordParty.includes(queryParty) || queryParty.includes(recordParty)
}

/**
 * Finds a movement registered before that matches this one. Exact keys win;
 * the fallback only applies when amount, date and a shared counterparty agree,
 * so two unrelated purchases with the same amount are not blocked.
 */
export function findRegisteredDuplicate(
  input: MovementMatchInput,
  deps?: MovementRegistryDeps,
): MovementRecord | undefined {
  try {
    const records = readRecords(deps).filter(
      (record) =>
        input.excludeSource === undefined ||
        record.sourceKind !== input.excludeSource.kind ||
        record.sourceId !== input.excludeSource.id,
    )

    const amountCompatible = (record: MovementRecord): boolean =>
      input.amount === undefined || Math.sign(record.amount) === Math.sign(input.amount)

    const strongKey = nonEmpty(input.strongKey)
    if (strongKey !== undefined) {
      const match = records.find(
        (record) => record.strongKey === strongKey && amountCompatible(record),
      )
      if (match !== undefined) return match
    }

    const softKey = nonEmpty(input.softKey)
    if (softKey !== undefined) {
      const match = records.find((record) => record.softKey === softKey && amountCompatible(record))
      if (match !== undefined) return match
    }

    if (input.amount === undefined || !Number.isFinite(input.amount)) return undefined
    const occurredAtISO = dateOnlyISO(input.occurredAtISO)
    if (occurredAtISO === undefined) return undefined
    const partyKey = movementPartyKey(input.partyKey)
    if (partyKey === '') return undefined

    return records.find((record) => {
      if (record.amount !== input.amount) return false
      try {
        if (Math.abs(daysBetweenISO(record.occurredAtISO, occurredAtISO)) > 1) return false
      } catch {
        return false
      }
      return partiesOverlap(record.partyKey, partyKey)
    })
  } catch {
    return undefined
  }
}

/** A collection may be undone from the account rather than the original message.
 * Only release a direct receipt, never a transfer linking multiple manual payments. */
export function removeRegisteredCollection(collectionId: string, deps?: MovementRegistryDeps) {
  const key = `record:${collectionId}`
  try {
    const store = resolveStore(deps)
    const records = loadDocument(store).records
    const kept = records.filter(
      (record) => record.collectionIds?.length !== 1 || record.collectionIds[0] !== key,
    )
    if (kept.length !== records.length) saveDocument(store, kept)
  } catch {
    // Registry updates are best-effort after the financial commit.
  }
}

/** Removes the record tied to one source, e.g. after undoing a registration. */
export function removeRegisteredMovement(
  sourceKind: MovementSourceKind,
  sourceId: string,
  deps?: MovementRegistryDeps,
): void {
  const trimmed = sourceId.trim()
  if (trimmed === '') return
  try {
    const store = resolveStore(deps)
    const now = nowFrom(deps)
    const records = pruneRecords(loadDocument(store).records, now).filter(
      (record) => !(record.sourceKind === sourceKind && record.sourceId === trimmed),
    )
    saveDocument(store, records)
  } catch {
    // Best-effort, same as the rest of the registry.
  }
}

/** Removes every record from one source kind, e.g. a full receipt reset. */
export function clearRegisteredMovementsByKind(
  sourceKind: MovementSourceKind,
  deps?: MovementRegistryDeps,
): void {
  try {
    const store = resolveStore(deps)
    const now = nowFrom(deps)
    const records = pruneRecords(loadDocument(store).records, now).filter(
      (record) => record.sourceKind !== sourceKind,
    )
    saveDocument(store, records)
  } catch {
    // Best-effort.
  }
}

/** Clears the registry, for imports or a full reset. */
export function clearMovementRegistry(deps?: MovementRegistryDeps): void {
  try {
    saveDocument(resolveStore(deps), [])
  } catch {
    // Best-effort, same as the rest of the registry.
  }
}
