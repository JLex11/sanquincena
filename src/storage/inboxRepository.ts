import {
  createDefaultInboxSettings,
  INBOX_SCHEMA_VERSION,
  type InboxItem,
  type InboxSettings,
} from '../domain/inbox/inboxItem'
import type { SyncKeyValueStore } from './kv'

export const INBOX_KEY = 'sanquincena:inbox'

export interface InboxDocument {
  schemaVersion: 1
  items: InboxItem[]
  settings: InboxSettings
}

export function emptyInboxDocument(): InboxDocument {
  return {
    schemaVersion: INBOX_SCHEMA_VERSION,
    items: [],
    settings: createDefaultInboxSettings(),
  }
}

const INBOX_STATUSES = new Set(['pending', 'review', 'registered', 'ignored', 'duplicate'])

function isInboxItem(value: unknown): value is InboxItem {
  if (value === null || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  if (typeof item.id !== 'string' || typeof item.createdAtISO !== 'string') return false
  if (item.source !== 'notification' && item.source !== 'paste') return false
  if (typeof item.rawPreview !== 'string') return false
  if (typeof item.status !== 'string' || !INBOX_STATUSES.has(item.status)) return false
  if (item.result === null || typeof item.result !== 'object') return false
  const result = item.result as Record<string, unknown>
  return result.status === 'accepted' || result.status === 'review' || result.status === 'rejected'
}

function normalizeSettings(value: unknown): InboxSettings {
  if (value === null || typeof value !== 'object') return createDefaultInboxSettings()
  const settings = value as Record<string, unknown>
  return {
    captureEnabled: settings.captureEnabled === true,
    allowedPackages: Array.isArray(settings.allowedPackages)
      ? settings.allowedPackages.filter((entry): entry is string => typeof entry === 'string')
      : [],
  }
}

export function loadInboxDocument(store: SyncKeyValueStore): InboxDocument {
  const raw = store.getString(INBOX_KEY)
  if (raw === undefined) return emptyInboxDocument()
  try {
    const parsed = JSON.parse(raw) as Partial<InboxDocument>
    if (parsed.schemaVersion !== INBOX_SCHEMA_VERSION || !Array.isArray(parsed.items)) {
      return emptyInboxDocument()
    }
    return {
      schemaVersion: INBOX_SCHEMA_VERSION,
      items: parsed.items.filter(isInboxItem),
      settings: normalizeSettings(parsed.settings),
    }
  } catch {
    return emptyInboxDocument()
  }
}

export function saveInboxDocument(store: SyncKeyValueStore, document: InboxDocument): void {
  store.set(
    INBOX_KEY,
    JSON.stringify({
      ...document,
      schemaVersion: INBOX_SCHEMA_VERSION,
    }),
  )
}
