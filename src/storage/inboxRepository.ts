import {
  createDefaultInboxSettings,
  INBOX_SCHEMA_VERSION,
  type InboxDuplicateRef,
  type InboxItem,
  type InboxSettings,
} from '../domain/inbox/inboxItem'
import type { SyncKeyValueStore } from './kv'

export const INBOX_KEY = 'sanquincena:inbox'

export interface InboxDocument {
  schemaVersion: 1
  items: InboxItem[]
  settings: InboxSettings
  /** Newest inbox item the user has seen; absent until the inbox is opened. */
  lastSeenAtISO?: string
}

export function emptyInboxDocument(): InboxDocument {
  return {
    schemaVersion: INBOX_SCHEMA_VERSION,
    items: [],
    settings: createDefaultInboxSettings(),
  }
}

const INBOX_STATUSES = new Set(['pending', 'review', 'registered', 'ignored', 'duplicate'])
const DUPLICATE_KINDS = new Set<InboxDuplicateRef['kind']>(['receipt', 'inbox', 'movement'])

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

function normalizeDuplicateOf(value: unknown): InboxDuplicateRef | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const duplicate = value as Record<string, unknown>
  if (
    typeof duplicate.kind !== 'string' ||
    !DUPLICATE_KINDS.has(duplicate.kind as InboxDuplicateRef['kind'])
  ) {
    return undefined
  }
  return {
    kind: duplicate.kind as InboxDuplicateRef['kind'],
    ...(typeof duplicate.id === 'string' && duplicate.id !== '' ? { id: duplicate.id } : {}),
    ...(typeof duplicate.label === 'string' && duplicate.label !== ''
      ? { label: duplicate.label }
      : {}),
  }
}

/** Keeps old items untouched while dropping malformed duplicate markers. */
function normalizeItem(item: InboxItem): InboxItem {
  if (item.duplicateOf === undefined) return item
  const duplicateOf = normalizeDuplicateOf(item.duplicateOf)
  if (duplicateOf !== undefined) return { ...item, duplicateOf }
  const { duplicateOf: _discarded, ...rest } = item
  return rest
}

function normalizeSettings(value: unknown): InboxSettings {
  if (value === null || typeof value !== 'object') return createDefaultInboxSettings()
  const settings = value as Record<string, unknown>
  return {
    captureEnabled: settings.captureEnabled === true,
    allowedPackages: Array.isArray(settings.allowedPackages)
      ? settings.allowedPackages.filter((entry): entry is string => typeof entry === 'string')
      : [],
    smsCaptureEnabled: settings.smsCaptureEnabled === true,
    // Documents written before prompts existed default to on, matching the
    // default for new installs.
    promptOnCapture: settings.promptOnCapture !== false,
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
      items: parsed.items.filter(isInboxItem).map(normalizeItem),
      settings: normalizeSettings(parsed.settings),
      ...(typeof parsed.lastSeenAtISO === 'string' &&
      parsed.lastSeenAtISO !== '' &&
      !Number.isNaN(Date.parse(parsed.lastSeenAtISO))
        ? { lastSeenAtISO: parsed.lastSeenAtISO }
        : {}),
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
