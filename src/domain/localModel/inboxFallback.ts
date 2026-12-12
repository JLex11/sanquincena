import { identityFor } from '../inbox/dedupe'
import { detectDirection } from '../inbox/direction'
import { foldMessage } from '../inbox/fold'
import { draftFor } from '../inbox/interpret'
import { detectIssuer } from '../inbox/issuers/index'
import { currencyForBankMessage } from '../inbox/pipeline'
import type {
  EngineResult,
  EngineWarning,
  MessageEnvelope,
  ReviewReason,
  TransactionObservation,
} from '../inbox/types'
import { LOCAL_MODEL_FALLBACK_CONFIDENCE, parseAndValidateLocalOutput } from './contract'
import { literalName } from './literalName'

const FALLBACK_REASONS: ReadonlySet<ReviewReason> = new Set<ReviewReason>([
  'low_confidence',
  'direction_unknown',
  'missing_merchant',
  'ambiguous_amount',
])

/** True only for review results the local model is meant to rescue. */
export function shouldFallbackInbox(result: EngineResult, envelope: MessageEnvelope): boolean {
  if (result.status !== 'review' || !FALLBACK_REASONS.has(result.reason)) return false
  // The lexical pipeline can return an incomplete review before building its observation.
  const text = foldMessage(envelope.body)
  const type = result.observation?.type ?? detectDirection(text)?.type
  const currency = result.observation?.currency ?? currencyForBankMessage(text)
  return type !== 'card_payment' && type !== 'transfer_out' && currency === 'COP'
}

function receivedDate(envelope: MessageEnvelope, fallback?: string): string {
  const candidate = envelope.receivedAtISO.slice(0, 10)
  if (/^\d{4}-\d{2}-\d{2}$/.test(candidate)) return candidate
  return fallback ?? '1970-01-01'
}

function baseObservationOf(result: EngineResult): TransactionObservation | undefined {
  return result.status === 'rejected' ? undefined : result.observation
}

function fallbackReason(
  baseResult: EngineResult,
  merchant: string | undefined,
  type: string,
): ReviewReason {
  if (type === 'card_payment') return 'card_payment'
  if (type === 'transfer_out') return 'external_transfer'
  if (baseResult.status === 'review') return baseResult.reason
  if (merchant === undefined && (type === 'purchase' || type === 'refund')) {
    return 'missing_merchant'
  }
  return 'low_confidence'
}

function fallbackWarnings(
  merchant: string | undefined,
  type: string,
  currency: string,
  dateSource: TransactionObservation['dateSource'],
  isInstallment: boolean,
  base: TransactionObservation | undefined,
): EngineWarning[] {
  const warnings = new Set<EngineWarning>()
  if (merchant === undefined && (type === 'purchase' || type === 'refund')) {
    warnings.add('merchant_missing')
  }
  if (dateSource === 'received' && base?.warnings.includes('date_from_received') === true) {
    warnings.add('date_from_received')
  }
  if (currency !== 'COP') warnings.add('currency_unsupported')
  if (isInstallment) warnings.add('installment_amount')
  if (type === 'transfer_out') warnings.add('external_transfer')
  if (base?.warnings.includes('amount_ambiguous') === true) {
    warnings.add('amount_ambiguous')
  }
  return [...warnings]
}

/**
 * Converts a valid local-model INBOX output into an EngineResult.
 * Transactions always land in `review` with moderate confidence in v1;
 * they are never auto-accepted. Returns null for invalid JSON so the
 * caller keeps the lexical result.
 */
export function applyInboxFallback(
  rawJson: string,
  envelope: MessageEnvelope,
  baseResult: EngineResult,
): EngineResult | null {
  const parsedOutput = parseAndValidateLocalOutput('INBOX', rawJson)
  if (!parsedOutput.ok) return null
  const data = parsedOutput.data

  if (data.status === 'reject') {
    return {
      status: 'rejected',
      reason: data.reason,
      confidence: LOCAL_MODEL_FALLBACK_CONFIDENCE,
    }
  }

  const base = baseObservationOf(baseResult)
  const issuerId = detectIssuer(envelope, foldMessage(envelope.body)).id
  const merchant = literalName(
    'INBOX',
    envelope.body,
    data.type,
    data.merchant,
    base?.merchant ?? base?.payer ?? base?.location,
  )
  const isInstallment = data.isInstallment ?? base?.isInstallment ?? false
  const dateSource: TransactionObservation['dateSource'] =
    data.date !== undefined ? 'message' : (base?.dateSource ?? 'received')
  const occurredAtISO = data.date ?? base?.occurredAtISO ?? receivedDate(envelope)

  const observation: TransactionObservation = {
    issuerId,
    type: data.type,
    direction: data.direction,
    amount: data.amount,
    currency: data.currency,
    occurredAtISO,
    dateSource,
    ...(merchant !== undefined ? { merchant } : {}),
    ...(base?.concept !== undefined ? { concept: base.concept } : {}),
    ...(base?.payer !== undefined && data.direction === 'income' && data.merchant === undefined
      ? { payer: base.payer }
      : {}),
    ...(base?.location !== undefined ? { location: base.location } : {}),
    ...(base?.accountLast4 !== undefined ? { accountLast4: base.accountLast4 } : {}),
    ...(base?.accountLast4Provenance !== undefined
      ? { accountLast4Provenance: base.accountLast4Provenance }
      : {}),
    ...(base?.counterpartyAccount !== undefined
      ? { counterpartyAccount: base.counterpartyAccount }
      : {}),
    ...(base?.cardKind !== undefined ? { cardKind: base.cardKind } : {}),
    ...(base?.balanceAfter !== undefined ? { balanceAfter: base.balanceAfter } : {}),
    ...(base?.reference !== undefined ? { reference: base.reference } : {}),
    isInstallment,
    ...((data.installmentsCount ?? base?.installmentsCount) !== undefined
      ? { installmentsCount: data.installmentsCount ?? base?.installmentsCount }
      : {}),
    confidence: LOCAL_MODEL_FALLBACK_CONFIDENCE,
    evidence: base?.evidence ?? { amount: { start: 0, end: 0 } },
    warnings: fallbackWarnings(merchant, data.type, data.currency, dateSource, isInstallment, base),
  }

  const identity = identityFor(observation)
  const lexicalDraft = draftFor(observation)
  const draft =
    data.category !== undefined
      ? {
          ...lexicalDraft,
          category: data.category,
          provenance: { ...lexicalDraft.provenance, category: 'explicit' as const },
        }
      : lexicalDraft

  return {
    status: 'review',
    observation,
    ...(data.type !== 'card_payment' ? { draft } : {}),
    reason: fallbackReason(baseResult, merchant, data.type),
    confidence: LOCAL_MODEL_FALLBACK_CONFIDENCE,
    identity,
  }
}
