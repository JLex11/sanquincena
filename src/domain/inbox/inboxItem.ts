import { foldMessage } from './fold'
import type { EngineResult, IssuerId, MessageEnvelope, TransactionType } from './types'

export const INBOX_SCHEMA_VERSION = 1 as const
export const INBOX_MAX_ITEMS = 200
export const INBOX_MAX_AGE_DAYS = 30

export type InboxStatus = 'pending' | 'review' | 'registered' | 'ignored' | 'duplicate'

export interface InboxRegistration {
  kind?:
    | 'movement'
    | 'card_purchase'
    | 'card_payment'
    | 'receivable_collection'
    | 'collection_link'
    | 'bank_match'
  bank?: import('./bankResolution').BankReceipt
  entryIds?: string[]
  wasIgnored?: boolean
  ruleId?: string
  occurrenceKey?: string
  effectiveDateISO?: string
  debtId?: string
  planId?: string
  paymentId?: string
  receivableId?: string
  collectionId?: string
  pocketId?: string
  category?: string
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
  /** Direct SMS capture through the system permission (Android only). */
  smsCaptureEnabled: boolean
  /**
   * Asks for confirmation from a system notification when a captured movement
   * is ready to register. On by default: it only appears after capture is on.
   */
  promptOnCapture: boolean
}

export function createDefaultInboxSettings(): InboxSettings {
  return {
    captureEnabled: false,
    allowedPackages: [],
    smsCaptureEnabled: false,
    promptOnCapture: true,
  }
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

/**
 * An open item is unseen when it arrived after the user last opened the
 * inbox. Without a seen mark every open item counts as unseen, so the
 * attention dot appears once right after this ships and clears on the
 * first inbox visit. Merged items keep the original `createdAtISO`, so a
 * duplicate arriving later never resurrects an already-seen item.
 */
export function isUnseenInboxItem(item: InboxItem, lastSeenAtISO: string | undefined): boolean {
  return isOpenInboxItem(item) && (lastSeenAtISO === undefined || item.createdAtISO > lastSeenAtISO)
}

export function countUnseenInboxItems(
  items: readonly InboxItem[],
  lastSeenAtISO: string | undefined,
): number {
  return items.filter((item) => isUnseenInboxItem(item, lastSeenAtISO)).length
}

/** Most recent unseen open item, or null when nothing is unseen. */
export function latestUnseenInboxItem(
  items: readonly InboxItem[],
  lastSeenAtISO: string | undefined,
): InboxItem | null {
  let latest: InboxItem | null = null
  for (const item of items) {
    if (!isUnseenInboxItem(item, lastSeenAtISO)) continue
    if (latest === null || item.createdAtISO > latest.createdAtISO) latest = item
  }
  return latest
}

function confidenceOf(item: InboxItem): number {
  return item.result.status === 'rejected' ? 0 : item.result.confidence
}

function issuerIdOf(item: InboxItem): IssuerId | undefined {
  if (item.result.status === 'rejected') return undefined
  return item.result.observation?.issuerId
}

/**
 * Identity used to recognize the same movement seen twice (bank app
 * notification + SMS through the messaging app). The stored soft key is too
 * strict on purpose: it includes the card digits, and one source may omit them.
 */
interface LooseIdentity {
  issuerId: IssuerId
  type: TransactionType
  amount: number
  occurredAtISO: string
  accountLast4?: string
  counterpartyAccount?: string
  merchantKey?: string
}

function normalizedParty(party: string | undefined): string | undefined {
  if (party === undefined) return undefined
  const key = foldMessage(party).replace(/[^a-z0-9]/g, '')
  return key === '' ? undefined : key
}

function looseIdentityOf(item: InboxItem): LooseIdentity | undefined {
  if (item.result.status === 'rejected') return undefined
  const observation = item.result.observation
  if (observation === undefined) return undefined
  const party = normalizedParty(observation.merchant ?? observation.payer ?? observation.location)
  return {
    issuerId: observation.issuerId,
    type: observation.type,
    amount: observation.amount,
    occurredAtISO: observation.occurredAtISO,
    ...(observation.accountLast4 !== undefined ? { accountLast4: observation.accountLast4 } : {}),
    ...(observation.counterpartyAccount !== undefined
      ? { counterpartyAccount: observation.counterpartyAccount }
      : {}),
    ...(party !== undefined ? { merchantKey: party } : {}),
  }
}

/** A missing field is a wildcard: the SMS often omits what the app notification has. */
function optionalFieldMatches(left: string | undefined, right: string | undefined): boolean {
  return left === undefined || right === undefined || left === right
}

/** Generic and Wallet notices are proxies: neither names the account holder. */
function issuerCompatible(candidate: IssuerId, item: IssuerId): boolean {
  return (
    candidate === item ||
    candidate === 'generic' ||
    item === 'generic' ||
    candidate === 'google_wallet' ||
    item === 'google_wallet'
  )
}

function isSameLooseMovement(candidate: LooseIdentity, item: LooseIdentity): boolean {
  if (candidate.type !== item.type) return false
  if (candidate.amount !== item.amount) return false
  if (candidate.occurredAtISO !== item.occurredAtISO) return false
  if (!issuerCompatible(candidate.issuerId, item.issuerId)) {
    return false
  }
  if (!optionalFieldMatches(candidate.accountLast4, item.accountLast4)) return false
  if (!optionalFieldMatches(candidate.counterpartyAccount, item.counterpartyAccount)) return false
  return optionalFieldMatches(candidate.merchantKey, item.merchantKey)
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
    const nowMs = Date.parse(nowISO)
    const soft = items.find((item) => {
      if (item.softKey !== candidate.softKey) return false
      if (!isOpenInboxItem(item)) return false
      const created = Date.parse(item.createdAtISO)
      return (
        Number.isFinite(nowMs) &&
        Number.isFinite(created) &&
        Math.abs(nowMs - created) <= SOFT_DUPLICATE_WINDOW_MS
      )
    })
    if (soft) return { item: soft, kind: 'soft' }
  }

  // Without engine identity keys the item is a low-confidence review: keep it
  // separate instead of guessing from a partial observation.
  const hasIdentityKeys = candidate.strongKey !== undefined || candidate.softKey !== undefined
  const candidateLoose = hasIdentityKeys ? looseIdentityOf(candidate) : undefined
  if (isOpenInboxItem(candidate) && candidateLoose !== undefined) {
    const nowMs = Date.parse(nowISO)
    const loose = items.find((item) => {
      if (!isOpenInboxItem(item)) return false
      // Cheap pre-filter on raw observation fields before paying for the
      // folded loose identity (merchant folding) of every inbox item.
      if (item.result.status === 'rejected') return false
      const observation = item.result.observation
      if (observation === undefined) return false
      if (observation.type !== candidateLoose.type) return false
      if (observation.amount !== candidateLoose.amount) return false
      if (observation.occurredAtISO !== candidateLoose.occurredAtISO) return false
      const itemLoose = looseIdentityOf(item)
      if (itemLoose === undefined || !isSameLooseMovement(candidateLoose, itemLoose)) return false
      const created = Date.parse(item.createdAtISO)
      return (
        Number.isFinite(nowMs) &&
        Number.isFinite(created) &&
        Math.abs(nowMs - created) <= SOFT_DUPLICATE_WINDOW_MS
      )
    })
    if (loose) return { item: loose, kind: 'soft' }
  }

  return null
}

export function mergeInboxItems(existing: InboxItem, incoming: InboxItem): InboxItem {
  if (!isOpenInboxItem(existing)) return existing
  const chosen = confidenceOf(incoming) >= confidenceOf(existing) ? incoming : existing
  // A cross-issuer merge (bank notification + generic SMS) must keep the keys of
  // the observation that survives, or a later bank notification stops matching.
  const existingIssuer = issuerIdOf(existing)
  const incomingIssuer = issuerIdOf(incoming)
  const crossIssuer =
    existingIssuer !== undefined &&
    incomingIssuer !== undefined &&
    existingIssuer !== incomingIssuer
  const keySource = crossIssuer ? chosen : incoming
  const keyFallback = crossIssuer ? (chosen === incoming ? existing : incoming) : existing
  return {
    ...chosen,
    createdAtISO: existing.createdAtISO,
    rawBody: incoming.rawBody ?? existing.rawBody,
    strongKey: keySource.strongKey ?? keyFallback.strongKey,
    softKey: keySource.softKey ?? keyFallback.softKey,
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
