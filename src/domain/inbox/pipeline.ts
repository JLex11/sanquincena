import type { MovementDraft } from '../chat/types'
import { addDaysISO } from '../format'
import { extractAccounts } from './accounts'
import { findAmountTokens, selectAmount } from './amounts'
import { extractBalance } from './balance'
import { classifyMessage } from './classify'
import { scoreConfidence } from './confidence'
import { extractMessageDate, isValidISODate } from './dates'
import { identityFor } from './dedupe'
import { detectDirection } from './direction'
import { foldMessage } from './fold'
import { draftFor } from './interpret'
import { detectIssuer } from './issuers'
import { extractMerchant } from './merchant'
import { findPhoneMasks } from './phones'
import { extractReference } from './reference'
import type {
  AnalyzeOptions,
  Currency,
  EngineResult,
  EngineWarning,
  MessageEnvelope,
  TransactionObservation,
} from './types'

function receivedISO(envelope: MessageEnvelope, options: AnalyzeOptions): string {
  const candidate = envelope.receivedAtISO.slice(0, 10)
  if (isValidISODate(candidate)) return candidate
  if (options.todayISO !== undefined && isValidISODate(options.todayISO)) return options.todayISO
  return '1970-01-01'
}

export function currencyForBankMessage(text: string): Currency {
  if (/\busd(?=\b|\d)|\bus\$/.test(text)) return 'USD'
  if (/\beur(?=\b|\d)|€/.test(text)) return 'EUR'
  return 'COP'
}

/** Corrections can change the transaction, never the issuing bank or the card-payment path. */
export function reviewedBankResult(
  result: EngineResult,
  draft: MovementDraft,
): EngineResult | undefined {
  if (result.status === 'rejected' || !result.observation || result.observation.currency !== 'COP')
    return
  const original = result.observation
  if (!draft.amount || !Number.isFinite(draft.amount) || draft.amount <= 0 || draft.ambiguousAmount)
    return
  if (original.warnings?.includes('amount_ambiguous') && draft.provenance.amount !== 'explicit')
    return
  if (original.type === 'card_payment') {
    if (result.status !== 'review') return
    const observation = { ...original, amount: draft.amount }
    return { ...result, observation, identity: identityFor(observation) }
  }
  if (
    !result.draft ||
    !draft.title?.trim() ||
    draft.frequency !== 'once' ||
    !draft.startDateISO ||
    !isValidISODate(draft.startDateISO)
  )
    return
  const observation: TransactionObservation = {
    ...original,
    amount: draft.amount,
    direction: draft.kind,
    occurredAtISO: draft.startDateISO,
    type:
      draft.kind === original.direction
        ? original.type
        : draft.kind === 'income'
          ? 'income'
          : 'purchase',
    ...(draft.provenance.title === 'explicit' ? { merchant: draft.title.trim() } : {}),
  }
  return { ...result, observation, draft, identity: identityFor(observation) }
}

function readAmounts(folded: string, received: string, type?: TransactionObservation['type']) {
  const dates = extractMessageDate(folded, received)
  const accounts = extractAccounts(folded, type)
  const balance = extractBalance(folded)
  const reference = extractReference(folded)
  const tokens = findAmountTokens(folded, [
    ...dates.masks,
    ...accounts.masks,
    ...balance.masks,
    ...reference.masks,
    ...findPhoneMasks(folded),
  ])
  return { dates, accounts, balance, reference, tokens }
}

export function bankAmountOptions(body: string, received: string) {
  const folded = foldMessage(body.trim())
  const { tokens } = readAmounts(folded, received)
  return [
    ...new Set(
      tokens.filter((token) => selectAmount([token], folded) !== null).map((token) => token.value),
    ),
  ].slice(0, 5)
}

/**
 * Single entry point for bank messages. It is pure: masks dates, phones,
 * accounts, balances and references before choosing the amount, then maps the
 * observation to the same MovementDraft the chat already knows how to execute.
 */
export function analyzeMessage(
  envelope: MessageEnvelope,
  options: AnalyzeOptions = {},
): EngineResult {
  const body = envelope.body?.trim() ?? ''
  if (body === '') {
    return { status: 'rejected', reason: 'not_transaction', confidence: 0.9 }
  }

  const folded = foldMessage(body)
  const issuer = detectIssuer(envelope, folded)
  const classification = classifyMessage(folded)
  if (classification.kind === 'rejected') {
    return {
      status: 'rejected',
      reason: classification.reason,
      confidence: classification.confidence,
    }
  }

  const received = receivedISO(envelope, options)
  const direction = detectDirection(folded)
  const { dates, accounts, balance, reference, tokens } = readAmounts(
    folded,
    received,
    direction?.type,
  )
  const selection = selectAmount(tokens, folded)
  if (selection === null) {
    return { status: 'review', reason: 'ambiguous_amount', confidence: 0.5 }
  }

  if (direction === null) {
    return { status: 'review', reason: 'direction_unknown', confidence: 0.5 }
  }

  const merchant = extractMerchant(body, folded, direction.type)
  const currency = currencyForBankMessage(folded)
  const amount = selection.token.value
  const party = merchant.merchant ?? merchant.payer ?? merchant.location
  const warnings: EngineWarning[] = []

  if (selection.ambiguous) warnings.push('amount_ambiguous')
  if (
    (direction.type === 'purchase' || direction.type === 'refund') &&
    merchant.merchant === undefined
  ) {
    warnings.push('merchant_missing')
  }
  if (dates.source === 'received') warnings.push('date_from_received')
  if (!direction.explicit) warnings.push('direction_assumed')
  if (direction.isInstallment) warnings.push('installment_amount')
  if (direction.type === 'transfer_out') warnings.push('external_transfer')
  if (currency !== 'COP') warnings.push('currency_unsupported')
  if (balance.balanceAfter !== undefined && balance.balanceAfter === amount) {
    warnings.push('balance_matches_amount')
  }

  const confidence = scoreConfidence({
    issuerId: issuer.id,
    hasCurrency: selection.token.hasCurrency,
    hasAnchor: selection.hasAnchor,
    amountAmbiguous: selection.ambiguous,
    directionExplicit: direction.explicit,
    hasMerchant: party !== undefined,
    dateSource: dates.source,
    hasLast4: accounts.accountLast4 !== undefined,
    hasBalance: balance.balanceAfter !== undefined,
    hasReference: reference.reference !== undefined,
  })

  const observation: TransactionObservation = {
    issuerId: issuer.id,
    type:
      direction.type === 'income' && accounts.counterpartyAccount ? 'transfer_in' : direction.type,
    direction: direction.direction,
    amount,
    currency,
    occurredAtISO: dates.dateISO,
    dateSource: dates.source,
    ...(merchant.merchant !== undefined ? { merchant: merchant.merchant } : {}),
    ...(merchant.concept !== undefined ? { concept: merchant.concept } : {}),
    ...(merchant.payer !== undefined ? { payer: merchant.payer } : {}),
    ...(merchant.location !== undefined ? { location: merchant.location } : {}),
    ...(accounts.accountLast4 !== undefined ? { accountLast4: accounts.accountLast4 } : {}),
    ...(accounts.accountLast4Provenance !== undefined
      ? { accountLast4Provenance: accounts.accountLast4Provenance }
      : {}),
    ...(accounts.counterpartyAccount !== undefined
      ? { counterpartyAccount: accounts.counterpartyAccount }
      : {}),
    ...(accounts.cardKind !== undefined ? { cardKind: accounts.cardKind } : {}),
    ...(balance.balanceAfter !== undefined ? { balanceAfter: balance.balanceAfter } : {}),
    ...(reference.reference !== undefined ? { reference: reference.reference } : {}),
    isInstallment: direction.isInstallment,
    ...(direction.installmentsCount !== undefined
      ? { installmentsCount: direction.installmentsCount }
      : {}),
    confidence,
    evidence: {
      amount: selection.token.span,
      ...(merchant.span !== undefined ? { merchant: merchant.span } : {}),
      ...(dates.span !== undefined ? { date: dates.span } : {}),
      ...(balance.span !== undefined ? { balance: balance.span } : {}),
    },
    warnings,
  }

  const identity = identityFor(observation)
  const draft = draftFor(observation)

  if (direction.type === 'card_payment') {
    return { status: 'review', observation, reason: 'card_payment', confidence, identity }
  }
  if (currency !== 'COP') {
    return { status: 'review', observation, reason: 'foreign_currency', confidence, identity }
  }
  if (direction.type === 'transfer_out') {
    return {
      status: 'review',
      observation,
      draft,
      reason: 'external_transfer',
      confidence,
      identity,
    }
  }
  if (selection.ambiguous) {
    return {
      status: 'review',
      observation,
      draft,
      reason: 'ambiguous_amount',
      confidence,
      identity,
    }
  }
  if (dates.dateISO > addDaysISO(received, 1)) {
    return { status: 'review', observation, draft, reason: 'future_date', confidence, identity }
  }
  if (direction.isInstallment && /\bcuotas?\s+de\b/.test(folded) && !/\btotal\b/.test(folded)) {
    return {
      status: 'review',
      observation,
      draft,
      reason: 'installment_amount',
      confidence,
      identity,
    }
  }
  if (confidence < 0.6) {
    return {
      status: 'review',
      observation,
      draft,
      reason: 'low_confidence',
      confidence,
      identity,
    }
  }

  return { status: 'accepted', observation, draft, confidence, identity }
}
