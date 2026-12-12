import type { InboxRegistration } from '../domain/inbox/inboxItem'
import type { ReceiptAnalysis, ReceiptSource } from '../domain/receipt/types'
import type { SyncKeyValueStore } from './kv'

export const RECEIPT_KEY = 'sanquincena:receipts'
export const RECEIPT_RECOVERY_KEY = 'sanquincena:receipts:recovery'
export const RECEIPT_SCHEMA_VERSION = 1 as const
export const RECEIPT_MAX_ITEMS = 100
export const RECEIPT_MAX_AGE_DAYS = 60

export type ReceiptStatus = 'queued' | 'processing' | 'review' | 'registered' | 'ignored' | 'failed'

export interface ReceiptItem {
  id: string
  createdAtISO: string
  source: ReceiptSource
  pageFileNames: string[]
  thumbnailFileNames: string[]
  contentHash: string
  status: ReceiptStatus
  /** True when all pages are one receipt; false when each page is separate. */
  combined: boolean
  attempts: number
  ocrText?: string
  ocrDurationMs?: number
  analysis?: ReceiptAnalysis
  registration?: InboxRegistration
  duplicateOf?: { kind: 'receipt' | 'inbox' | 'ledger'; id: string }
  error?: string
  processedAtISO?: string
  resolvedAtISO?: string
  /**
   * True while a freshly shared image waits for its destination choice
   * (receipt vs vehicle document). Held items never start OCR.
   */
  awaitingDestination?: boolean
}

export interface ReceiptSettings {
  autoRegister: boolean
  imageRetentionDays: number
}

export interface ReceiptDocument {
  schemaVersion: 1
  items: ReceiptItem[]
  settings: ReceiptSettings
}

const STATUSES = new Set(['queued', 'processing', 'review', 'registered', 'ignored', 'failed'])
const SOURCES = new Set(['document_scanner', 'photo_picker', 'camera', 'clipboard', 'share'])

export function createDefaultReceiptSettings(): ReceiptSettings {
  return { autoRegister: true, imageRetentionDays: 30 }
}

export function emptyReceiptDocument(): ReceiptDocument {
  return {
    schemaVersion: RECEIPT_SCHEMA_VERSION,
    items: [],
    settings: createDefaultReceiptSettings(),
  }
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string')
}

function isReceiptItem(value: unknown): value is ReceiptItem {
  if (value === null || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  if (typeof item.id !== 'string' || typeof item.createdAtISO !== 'string') return false
  if (typeof item.source !== 'string' || !SOURCES.has(item.source)) return false
  if (typeof item.status !== 'string' || !STATUSES.has(item.status)) return false
  if (!isStringArray(item.pageFileNames) || !isStringArray(item.thumbnailFileNames)) return false
  if (typeof item.contentHash !== 'string' || typeof item.combined !== 'boolean') return false
  if (typeof item.attempts !== 'number' || !Number.isFinite(item.attempts)) return false
  if (item.awaitingDestination !== undefined && typeof item.awaitingDestination !== 'boolean')
    return false
  if (item.analysis !== undefined) {
    if (item.analysis === null || typeof item.analysis !== 'object') return false
    const analysis = item.analysis as Record<string, unknown>
    if (
      analysis.status !== 'accepted' &&
      analysis.status !== 'review' &&
      analysis.status !== 'rejected'
    ) {
      return false
    }
  }
  return true
}

function normalizeSettings(value: unknown): ReceiptSettings {
  const defaults = createDefaultReceiptSettings()
  if (value === null || typeof value !== 'object') return defaults
  const settings = value as Record<string, unknown>
  const days =
    typeof settings.imageRetentionDays === 'number' && Number.isFinite(settings.imageRetentionDays)
      ? Math.min(365, Math.max(1, Math.trunc(settings.imageRetentionDays)))
      : defaults.imageRetentionDays
  return {
    autoRegister:
      typeof settings.autoRegister === 'boolean' ? settings.autoRegister : defaults.autoRegister,
    imageRetentionDays: days,
  }
}

export interface ReceiptLoadResult {
  document: ReceiptDocument
  /** The stored payload exists but cannot be parsed or has another schema. */
  corrupted: boolean
  raw?: string
}

/**
 * Loads the queue and reports corruption separately. The provider must not
 * prune images or overwrite the payload when this returns `corrupted`, so a
 * bad write or an old schema never turns into silent data loss.
 */
export function loadReceiptDocumentWithStatus(store: SyncKeyValueStore): ReceiptLoadResult {
  const raw = store.getString(RECEIPT_KEY)
  if (raw === undefined) return { document: emptyReceiptDocument(), corrupted: false }
  try {
    const parsed = JSON.parse(raw) as Partial<ReceiptDocument>
    if (parsed.schemaVersion !== RECEIPT_SCHEMA_VERSION || !Array.isArray(parsed.items)) {
      return { document: emptyReceiptDocument(), corrupted: true, raw }
    }
    return {
      document: {
        schemaVersion: RECEIPT_SCHEMA_VERSION,
        items: parsed.items.filter(isReceiptItem),
        settings: normalizeSettings(parsed.settings),
      },
      corrupted: false,
    }
  } catch {
    return { document: emptyReceiptDocument(), corrupted: true, raw }
  }
}

export function loadReceiptDocument(store: SyncKeyValueStore): ReceiptDocument {
  return loadReceiptDocumentWithStatus(store).document
}

export function saveReceiptDocument(store: SyncKeyValueStore, document: ReceiptDocument): void {
  store.set(
    RECEIPT_KEY,
    JSON.stringify({
      ...document,
      schemaVersion: RECEIPT_SCHEMA_VERSION,
    }),
  )
}

export function isOpenReceipt(item: ReceiptItem): boolean {
  return item.status === 'queued' || item.status === 'processing' || item.status === 'review'
}

export function pruneReceiptItems(
  items: readonly ReceiptItem[],
  nowISO: string,
  maxItems = RECEIPT_MAX_ITEMS,
  maxAgeDays = RECEIPT_MAX_AGE_DAYS,
): ReceiptItem[] {
  const now = Date.parse(nowISO)
  const maxAge = maxAgeDays * 86_400_000
  const kept = items.filter((item) => {
    if (isOpenReceipt(item)) return true
    const resolved = Date.parse(item.resolvedAtISO ?? item.createdAtISO)
    return Number.isFinite(now) && Number.isFinite(resolved) && now - resolved <= maxAge
  })
  const sorted = [...kept].sort(
    (left, right) => Date.parse(right.createdAtISO) - Date.parse(left.createdAtISO),
  )
  const open = sorted.filter(isOpenReceipt)
  const resolved = sorted.filter((item) => !isOpenReceipt(item))
  // Open receipts need a human decision; never drop them to satisfy the cap.
  const resolvedLimit = Math.max(0, Math.max(1, maxItems) - open.length)
  return [...open, ...resolved.slice(0, resolvedLimit)]
}
