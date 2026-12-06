import type { EngineResult, MessageEnvelope } from './types'

export const INBOX_SCHEMA_VERSION = 1 as const
export const INBOX_MAX_ITEMS = 200
export const INBOX_MAX_AGE_DAYS = 30

export type InboxStatus = 'pending' | 'review' | 'registered' | 'ignored' | 'duplicate'

export interface InboxRegistration {
  kind?: 'movement' | 'card_purchase' | 'card_payment'
  ruleId?: string
  occurrenceKey?: string
  effectiveDateISO?: string
  debtId?: string
  planId?: string
  affectsCash: boolean
}

export interface InboxDuplicateRef {
  kind: 'receipt' | 'inbox' | 'movement'
  id?: string
  label?: string
}

export interface InboxItem {
  id: string
  createdAtISO: string
  source: MessageEnvelope['source']
  rawPreview: string
  rawBody?: string
  result: EngineResult
  status: InboxStatus
  strongKey?: string
  softKey?: string
  registration?: InboxRegistration
  duplicateOf?: InboxDuplicateRef
  resolvedAtISO?: string
  error?: string
}

export interface InboxSettings {
  captureEnabled: boolean
  allowedPackages: string[]
}

export function createDefaultInboxSettings(): InboxSettings {
  return { captureEnabled: false, allowedPackages: [] }
}

export const DEFAULT_INBOX_SETTINGS: InboxSettings = createDefaultInboxSettings()

const SOFT_DUPLICATE_WINDOW_MS = 30 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

export function previewFor(body: string): string {
  const compact = body.replace(/\s+/g, ' ').trim()
  return compact.length > 140 ? `${compact.slice(0, 139)}…` : compact
}

export function isOpenInboxItem(item: InboxItem): boolean {
  return item.status === 'pending' || item.status === 'review'
}

function confidenceOf(item: InboxItem): number {
  return item.result.status === 'rejected' ? 0 : item.result.confidence
}

export function createInboxItem(
  envelope: MessageEnvelope,
  result: EngineResult,
  createdAtISO: string,
): InboxItem | null {
  if (result.status === 'rejected') return null
  const identity =
    result.status === 'accepted' || result.status === 'review' ? result.identity : undefined
  return {
    id: envelope.id,
    createdAtISO,
    source: envelope.source,
    rawPreview: previewFor(envelope.body),
    rawBody: envelope.body,
    result,
    status: result.status === 'accepted' ? 'pending' : 'review',
    ...(identity?.strongKey !== undefined ? { strongKey: identity.strongKey } : {}),
    ...(identity?.softKey !== undefined ? { softKey: identity.softKey } : {}),
  }
}

export interface InboxDuplicate {
  item: InboxItem
  kind: 'strong' | 'soft'
}

export function findInboxDuplicate(
  items: readonly InboxItem[],
  candidate: InboxItem,
  nowISO: string,
): InboxDuplicate | null {
  if (candidate.strongKey !== undefined) {
    const strong = items.find((item) => item.strongKey === candidate.strongKey)
    if (strong) return { item: strong, kind: 'strong' }
  }

  if (candidate.softKey !== undefined) {
    const now = Date.parse(nowISO)
    const soft = items.find((item) => {
      if (item.softKey !== candidate.softKey) return false
      if (!isOpenInboxItem(item)) return false
      const created = Date.parse(item.createdAtISO)
      return (
        Number.isFinite(now) &&
        Number.isFinite(created) &&
        Math.abs(now - created) <= SOFT_DUPLICATE_WINDOW_MS
      )
    })
    if (soft) return { item: soft, kind: 'soft' }
  }

  return null
}

export function mergeInboxItems(existing: InboxItem, incoming: InboxItem): InboxItem {
  if (!isOpenInboxItem(existing)) return existing
  const chosen = confidenceOf(incoming) >= confidenceOf(existing) ? incoming : existing
  return {
    ...chosen,
    createdAtISO: existing.createdAtISO,
    rawBody: incoming.rawBody ?? existing.rawBody,
    strongKey: incoming.strongKey ?? existing.strongKey,
    softKey: incoming.softKey ?? existing.softKey,
    ...(existing.duplicateOf !== undefined || incoming.duplicateOf !== undefined
      ? { duplicateOf: existing.duplicateOf ?? incoming.duplicateOf }
      : {}),
  }
}

export function pruneInboxItems(
  items: readonly InboxItem[],
  nowISO: string,
  maxItems = INBOX_MAX_ITEMS,
  maxAgeDays = INBOX_MAX_AGE_DAYS,
): InboxItem[] {
  const now = Date.parse(nowISO)
  const maxAge = maxAgeDays * DAY_MS
  const kept = items.filter((item) => {
    if (isOpenInboxItem(item)) return true
    const resolved = Date.parse(item.resolvedAtISO ?? item.createdAtISO)
    return Number.isFinite(now) && Number.isFinite(resolved) && now - resolved <= maxAge
  })
  const sorted = [...kept].sort(
    (left, right) => Date.parse(right.createdAtISO) - Date.parse(left.createdAtISO),
  )
  const open = sorted.filter((item) => isOpenInboxItem(item))
  const resolved = sorted.filter((item) => !isOpenInboxItem(item))
  return [...open, ...resolved].slice(0, Math.max(1, maxItems))
}
