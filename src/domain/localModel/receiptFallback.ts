import type { MovementDraft } from '../chat/types'
import { categoryForType } from '../inbox/category'
import { draftFor } from '../inbox/interpret'
import type { TransactionObservation, TransactionType } from '../inbox/types'
import { identityFor } from '../receipt/identity'
import type {
  ReceiptAnalysis,
  ReceiptAnalyzeInput,
  ReceiptObservation,
  ReceiptReviewReason,
  ReceiptWarning,
} from '../receipt/types'
import { LOCAL_MODEL_FALLBACK_CONFIDENCE, parseAndValidateLocalOutput } from './contract'
import { literalName } from './literalName'

const FALLBACK_REASONS: ReadonlySet<ReceiptReviewReason> = new Set<ReceiptReviewReason>([
  'total_ambiguous',
  'total_missing',
  'low_confidence',
  'merchant_missing',
  'direction_unknown',
])

/** True only for review analyses the local model is meant to rescue. */
export function shouldFallbackReceipt(analysis: ReceiptAnalysis): boolean {
  return analysis.status === 'review' && FALLBACK_REASONS.has(analysis.reason)
}

function receivedDate(input: ReceiptAnalyzeInput): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(input.todayISO)) return input.todayISO
  const candidate = input.receivedAtISO.slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(candidate) ? candidate : input.todayISO
}

function baseObservationOf(analysis: ReceiptAnalysis): ReceiptObservation | undefined {
  return analysis.status === 'rejected' ? undefined : analysis.observation
}

function cleanWarnings(currency: string): ReceiptWarning[] {
  return currency !== 'COP' ? ['foreign_currency'] : []
}

function draftFromLocalObservation(
  observation: ReceiptObservation & { amount: number },
  category: string | undefined,
): MovementDraft {
  const inboxObservation: TransactionObservation = {
    issuerId: 'generic',
    type: observation.kind as TransactionType,
    direction: observation.direction,
    amount: observation.amount,
    currency: observation.currency,
    occurredAtISO: observation.occurredAtISO,
    dateSource: observation.dateSource === 'document' ? 'message' : 'received',
    ...(observation.merchant !== undefined ? { merchant: observation.merchant } : {}),
    ...(observation.direction === 'income' && observation.merchant !== undefined
      ? { payer: observation.merchant }
      : {}),
    ...(observation.cardLast4 !== undefined ? { accountLast4: observation.cardLast4 } : {}),
    isInstallment: false,
    confidence: observation.confidence,
    evidence: { amount: { start: 0, end: 0 } },
    warnings: [],
  }
  const lexicalDraft = draftFor(inboxObservation)
  if (category === undefined || category === '') return lexicalDraft
  return {
    ...lexicalDraft,
    category,
    provenance: { ...lexicalDraft.provenance, category: 'explicit' },
  }
}

/**
 * Converts a valid local-model RECEIPT output into a ReceiptAnalysis.
 * Transactions always land in `review` with a prefilled draft and a clean
 * observation in v1; they are never auto-accepted. Returns null for
 * invalid JSON so the caller keeps the lexical analysis.
 */
export function applyReceiptFallback(
  rawJson: string,
  input: ReceiptAnalyzeInput,
  baseAnalysis: ReceiptAnalysis,
): ReceiptAnalysis | null {
  const parsedOutput = parseAndValidateLocalOutput('RECEIPT', rawJson)
  if (!parsedOutput.ok) return null
  const data = parsedOutput.data

  if (data.status === 'reject') {
    return {
      status: 'rejected',
      reason: data.reason,
      confidence: LOCAL_MODEL_FALLBACK_CONFIDENCE,
    }
  }

  const base = baseObservationOf(baseAnalysis)
  const merchant = literalName('RECEIPT', input.text, data.kind, data.merchant, base?.merchant)
  const dateSource: ReceiptObservation['dateSource'] =
    data.date !== undefined ? 'document' : (base?.dateSource ?? 'received')
  const category =
    data.category ?? base?.category ?? categoryForType(data.kind as TransactionType, merchant)

  const observation: ReceiptObservation = {
    kind: data.kind,
    direction: data.direction,
    amount: data.amount,
    currency: data.currency,
    occurredAtISO: data.date ?? base?.occurredAtISO ?? receivedDate(input),
    dateSource,
    ...(merchant !== undefined ? { merchant } : {}),
    ...(base?.nit !== undefined ? { nit: base.nit } : {}),
    ...(base?.paymentMethod !== undefined ? { paymentMethod: base.paymentMethod } : {}),
    ...(base?.cardLast4 !== undefined ? { cardLast4: base.cardLast4 } : {}),
    ...(base?.accountLast4 !== undefined ? { accountLast4: base.accountLast4 } : {}),
    ...(category !== '' ? { category } : {}),
    confidence: LOCAL_MODEL_FALLBACK_CONFIDENCE,
    evidence: {},
    warnings: cleanWarnings(data.currency),
  }

  const draft = draftFromLocalObservation({ ...observation, amount: data.amount }, data.category)
  const identity = identityFor(observation)
  const reason: ReceiptReviewReason =
    baseAnalysis.status === 'review' ? baseAnalysis.reason : 'low_confidence'

  return {
    status: 'review',
    observation,
    draft,
    reason,
    confidence: LOCAL_MODEL_FALLBACK_CONFIDENCE,
    identity,
  }
}
