import { normalizeText, tokenizeNormalized } from '../chat/normalize'
import type { LedgerEntry, LedgerEntryKind, MovementKind, PocketId } from '../types'

/**
 * Ledger entries that never represent a repeatable income or expense. Reversals
 * are excluded twice: by kind and by their `reversesId` link, because a
 * reversal is a new entry and must not extend the original series.
 */
const EXCLUDED_KINDS: ReadonlySet<LedgerEntryKind> = new Set<LedgerEntryKind>([
  'opening_balance',
  'balance_adjustment',
  'pocket_transfer',
  'yield_accrual',
  'debt_payment',
  'debt_payment_reversal',
  'receivable_disbursement',
  'receivable_disbursement_reversal',
])

const TITLE_STOPWORDS: ReadonlySet<string> = new Set([
  'a',
  'al',
  'con',
  'de',
  'del',
  'e',
  'el',
  'en',
  'la',
  'las',
  'lo',
  'los',
  'mi',
  'mis',
  'o',
  'para',
  'por',
  'su',
  'sus',
  'y',
])

export interface RecurrenceIdentity {
  title: string
  kind: MovementKind
  category: string
  pocketId: PocketId
}

/** Lowercase, accent-free text. Punctuation is dropped by the shared fold. */
export function normalizeRecurrenceTitle(value: string): string {
  if (typeof value !== 'string') return ''
  return normalizeText(value).text.trim()
}

/**
 * Content tokens of a title, ignoring word order and Spanish function words.
 * Falls back to every token when the title is only stopwords.
 */
export function recurrenceTitleTokens(value: string): string[] {
  const normalized = normalizeRecurrenceTitle(value)
  const tokens = tokenizeNormalized(normalized).map((token) => token.text)
  const content = tokens.filter((token) => !TITLE_STOPWORDS.has(token))
  return content.length > 0 ? content : tokens
}

/** Order-insensitive identity signature for one title. */
export function recurrenceTitleSignature(value: string): string {
  return [...new Set(recurrenceTitleTokens(value))].sort().join(' ')
}

/**
 * Containment-style overlap: "arriendo" against "arriendo apartamento" is a
 * full match, while a single shared token in two long titles stays weak.
 */
export function recurrenceTitleOverlap(left: string, right: string): number {
  const leftSignature = recurrenceTitleSignature(left)
  const rightSignature = recurrenceTitleSignature(right)
  if (leftSignature === '' || rightSignature === '') return 0
  if (leftSignature === rightSignature) return 1

  const leftTokens = new Set(leftSignature.split(' '))
  const rightTokens = new Set(rightSignature.split(' '))
  let shared = 0
  for (const token of leftTokens) {
    if (rightTokens.has(token)) shared += 1
  }
  return shared / Math.min(leftTokens.size, rightTokens.size)
}

/** Stable grouping key. Never includes dates, amounts or occurrence ids. */
export function recurrenceIdentityKey(identity: RecurrenceIdentity): string {
  const title = recurrenceTitleSignature(identity.title) || 'sin-titulo'
  const category = normalizeRecurrenceTitle(identity.category)
  return [identity.kind, identity.pocketId, title, category].join('|')
}

export function recurrenceKindFromAmount(amount: number): MovementKind {
  return amount < 0 ? 'expense' : 'income'
}

/** The ledger stores a delta map; use the pocket with the largest absolute movement. */
export function recurrencePocketFromEntry(entry: LedgerEntry): PocketId {
  let best: PocketId = 'operating'
  let bestAbs = 0
  for (const [pocketId, delta] of Object.entries(entry.pocketDeltas ?? {})) {
    const abs = Number.isFinite(delta) ? Math.abs(delta) : 0
    if (abs > bestAbs) {
      best = pocketId
      bestAbs = abs
    }
  }
  return best
}

/**
 * Whether an entry can participate in a recurrence series. Debt ids are
 * resolved from the state because debt entries are also excluded by `kind`
 * and older imports may carry a generic payment kind.
 */
export function isEligibleLedgerEntry(entry: LedgerEntry, debtIds: ReadonlySet<string>): boolean {
  if (entry === null || typeof entry !== 'object') return false
  if (typeof entry.effectiveDateISO !== 'string') return false
  if (EXCLUDED_KINDS.has(entry.kind)) return false
  if (typeof entry.kind === 'string' && entry.kind.endsWith('_reversal')) return false
  if (entry.reversesId !== undefined && entry.reversesId !== '') return false
  if (entry.sourceId !== undefined && debtIds.has(entry.sourceId)) return false
  if (!Number.isFinite(entry.amount) || entry.amount === 0) return false
  return true
}
