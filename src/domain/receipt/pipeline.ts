import type { MovementDraft } from '../chat/types'
import { categoryForType } from '../inbox/category'
import { detectDirection } from '../inbox/direction'
import { draftFor } from '../inbox/interpret'
import { analyzeMessage } from '../inbox/pipeline'
import type {
  Currency,
  MessageEnvelope,
  ReviewReason,
  TransactionObservation,
  TransactionType,
} from '../inbox/types'
import { findCurrency, findTotal } from './amounts'
import { classifyDocument } from './classify'
import { extractDocumentDate, isFutureDate } from './dates'
import { identityFor } from './identity'
import { looksLikeTransactionList } from './list'
import {
  extractAccountLast4,
  extractCardLast4,
  extractMerchant,
  extractNit,
  extractPaymentMethod,
} from './merchant'
import { foldLine, looksLikeOcrNoise, repairSplitMonth, splitLines } from './text'
import type {
  ReceiptAnalysis,
  ReceiptAnalyzeInput,
  ReceiptCurrency,
  ReceiptKind,
  ReceiptObservation,
  ReceiptReviewReason,
  ReceiptWarning,
} from './types'

function clampConfidence(value: number): number {
  return Math.min(0.98, Math.max(0.05, value))
}

function receivedDate(input: ReceiptAnalyzeInput): string {
  // The local "today" is the reference, not the UTC date in receivedAtISO:
  // after 19:00 in Colombia the UTC date is already tomorrow.
  if (/^\d{4}-\d{2}-\d{2}$/.test(input.todayISO)) return input.todayISO
  const candidate = input.receivedAtISO.slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(candidate) ? candidate : input.todayISO
}

function inboxTypeFor(kind: ReceiptKind): TransactionType {
  switch (kind) {
    case 'income':
      return 'income'
    case 'refund':
      return 'refund'
    case 'transfer_out':
      return 'transfer_out'
    case 'card_payment':
      return 'card_payment'
    case 'withdrawal':
      return 'withdrawal'
    case 'purchase':
      return 'purchase'
  }
}

function draftFromObservation(observation: ReceiptObservation): MovementDraft | undefined {
  if (observation.amount === undefined || observation.amount <= 0) return undefined
  const type = inboxTypeFor(observation.kind)
  const inboxObservation: TransactionObservation = {
    issuerId: 'generic',
    type,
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
  return draftFor(inboxObservation)
}

function detectReceiptKind(folded: string): ReceiptKind {
  if (/\b(devoluci[oó]n|reembolso|nota\s+cr[eé]dito|anulaci[oó]n)\b/.test(folded)) return 'refund'
  if (detectDirection(folded)?.type === 'card_payment') return 'card_payment'
  return 'purchase'
}

function receiptConfidence(input: {
  labeledTotal: boolean
  totalAmbiguous: boolean
  hasCurrency: boolean
  documentDate: boolean
  dateAmbiguous: boolean
  merchant: boolean
  nit: boolean
  paymentMethod: boolean
  currency: ReceiptCurrency
  noise: boolean
}): number {
  let score = 0.4
  if (input.labeledTotal) score += 0.2
  if (!input.totalAmbiguous) score += 0.08
  if (input.hasCurrency) score += 0.04
  if (input.documentDate) score += 0.12
  if (!input.dateAmbiguous) score += 0.03
  if (input.merchant) score += 0.12
  if (input.nit) score += 0.05
  if (input.paymentMethod) score += 0.03
  if (input.currency !== 'COP') score -= 0.1
  if (!input.documentDate) score -= 0.08
  if (!input.merchant) score -= 0.1
  if (input.totalAmbiguous) score -= 0.2
  if (input.noise) score -= 0.1
  return clampConfidence(score)
}

function analyzePurchase(
  input: ReceiptAnalyzeInput,
  lines: readonly string[],
  text: string,
  foldedText: string,
  foldedLines: readonly string[],
  loweredLines: readonly string[],
): ReceiptAnalysis {
  const total = findTotal(lines, text, foldedText, foldedLines)
  const currency = total?.currency ?? findCurrency(text, foldedText)
  const date = extractDocumentDate(lines, input.receivedAtISO, input.todayISO, loweredLines)
  const nit = extractNit(lines)
  const merchant = extractMerchant(lines, total?.lineIndex)
  const paymentMethod = extractPaymentMethod(text, foldedText)
  const cardLast4 = extractCardLast4(text, foldedText)
  const accountLast4 = extractAccountLast4(text, foldedText)
  const kind = detectReceiptKind(foldedText)
  const warnings: ReceiptWarning[] = []
  const noise = looksLikeOcrNoise(lines)

  if (total?.ambiguous) warnings.push('total_ambiguous')
  if (date.source === 'received') warnings.push('date_from_received')
  if (date.ambiguous) warnings.push('date_ambiguous')
  if (merchant.merchant === undefined) warnings.push('merchant_missing')
  if (currency !== 'COP') warnings.push('foreign_currency')
  if (noise) warnings.push('ocr_noise')

  const confidence = receiptConfidence({
    labeledTotal: total !== null && total.label !== 'sin etiqueta',
    totalAmbiguous: total?.ambiguous === true,
    hasCurrency: total?.hasCurrency === true,
    documentDate: date.source === 'document',
    dateAmbiguous: date.ambiguous,
    merchant: merchant.merchant !== undefined,
    nit: nit !== undefined,
    paymentMethod: paymentMethod !== undefined,
    currency,
    noise,
  })

  const observation: ReceiptObservation = {
    kind,
    direction: kind === 'refund' ? 'income' : 'expense',
    ...(total !== null ? { amount: total.value } : {}),
    currency,
    occurredAtISO: date.dateISO,
    dateSource: date.source,
    ...(merchant.merchant !== undefined ? { merchant: merchant.merchant } : {}),
    ...(nit !== undefined ? { nit } : {}),
    ...(paymentMethod !== undefined ? { paymentMethod } : {}),
    ...(cardLast4 !== undefined ? { cardLast4 } : {}),
    ...(accountLast4 !== undefined ? { accountLast4 } : {}),
    category: categoryForType(inboxTypeFor(kind), merchant.merchant),
    confidence,
    evidence: {
      ...(total !== null ? { totalLineIndex: total.lineIndex } : {}),
      ...(date.lineIndex !== undefined ? { dateLineIndex: date.lineIndex } : {}),
      ...(merchant.lineIndex !== undefined ? { merchantLineIndex: merchant.lineIndex } : {}),
    },
    warnings,
  }

  const draft = draftFromObservation(observation)
  const identity = identityFor(observation)

  if (total === null) {
    return { status: 'review', observation, reason: 'total_missing', confidence }
  }

  if (currency !== 'COP') {
    return {
      status: 'review',
      observation,
      ...(draft !== undefined ? { draft } : {}),
      reason: 'foreign_currency',
      confidence,
      identity,
    }
  }

  if (total.ambiguous) {
    return {
      status: 'review',
      observation,
      ...(draft !== undefined ? { draft } : {}),
      reason: 'total_ambiguous',
      confidence,
      identity,
    }
  }

  if (date.source === 'received') {
    return {
      status: 'review',
      observation,
      ...(draft !== undefined ? { draft } : {}),
      reason: 'date_missing',
      confidence,
      identity,
    }
  }

  if (isFutureDate(date.dateISO, input.todayISO)) {
    return {
      status: 'review',
      observation,
      ...(draft !== undefined ? { draft } : {}),
      reason: 'future_date',
      confidence,
      identity,
    }
  }

  if (kind === 'card_payment') {
    return {
      status: 'review',
      observation,
      ...(draft !== undefined ? { draft } : {}),
      reason: 'card_payment',
      confidence,
      identity,
    }
  }

  if (merchant.merchant === undefined) {
    return {
      status: 'review',
      observation,
      ...(draft !== undefined ? { draft } : {}),
      reason: 'merchant_missing',
      confidence,
      identity,
    }
  }

  if (draft === undefined) {
    return { status: 'review', observation, reason: 'low_confidence', confidence, identity }
  }

  if (confidence < 0.75) {
    return { status: 'review', observation, draft, reason: 'low_confidence', confidence, identity }
  }

  return {
    status: 'accepted',
    observation: { ...observation, amount: total.value },
    draft,
    confidence,
    identity,
  }
}

function currencyFromInbox(currency: Currency): ReceiptCurrency {
  return currency === 'COP' || currency === 'USD' || currency === 'EUR' ? currency : 'OTHER'
}

function kindFromInbox(observation: TransactionObservation): ReceiptKind {
  switch (observation.type) {
    case 'income':
    case 'transfer_in':
      return 'income'
    case 'refund':
      return 'refund'
    case 'transfer_out':
      return 'transfer_out'
    case 'card_payment':
      return 'card_payment'
    case 'withdrawal':
      return 'withdrawal'
    case 'purchase':
      return 'purchase'
  }
}

function reviewReasonFromInbox(reason: ReviewReason): ReceiptReviewReason {
  switch (reason) {
    case 'ambiguous_amount':
      return 'ambiguous_amount'
    case 'direction_unknown':
      return 'direction_unknown'
    case 'card_payment':
      return 'card_payment'
    case 'foreign_currency':
      return 'foreign_currency'
    case 'installment_amount':
      return 'ambiguous_amount'
    case 'low_confidence':
      return 'low_confidence'
    case 'external_transfer':
      return 'external_transfer'
    case 'future_date':
      return 'future_date'
    case 'missing_merchant':
      return 'merchant_missing'
  }
}

function issuerHintFor(folded: string): string | undefined {
  if (/\bbancolombia\b/.test(folded)) return 'Bancolombia'
  if (/\bnequi\b/.test(folded)) return 'Nequi'
  if (/\bdaviplata\b/.test(folded)) return 'Daviplata'
  if (/\bdavivienda\b/.test(folded)) return 'Davivienda'
  if (/\bbbva\b/.test(folded)) return 'BBVA'
  if (/\bbanco\s+de\s+bogota\b/.test(folded)) return 'Banco de Bogotá'
  if (/\bnu\b/.test(folded)) return 'Nu'
  if (/\bcolpatria\b/.test(folded)) return 'Scotiabank Colpatria'
  if (/\bfalabella\b/.test(folded)) return 'Falabella'
  if (/\bsistecredito\b/.test(folded)) return 'Sistecrédito'
  return undefined
}

function analyzeBankScreenshot(
  input: ReceiptAnalyzeInput,
  text: string,
  foldedText: string,
): ReceiptAnalysis {
  const issuerHint = issuerHintFor(foldedText)
  const envelope: MessageEnvelope = {
    id: 'receipt-ocr',
    source: 'paste',
    ...(issuerHint !== undefined ? { issuerHint } : {}),
    body: text,
    receivedAtISO: `${receivedDate(input)}T12:00:00.000Z`,
  }
  const result = analyzeMessage(envelope, { todayISO: input.todayISO })

  if (result.status === 'rejected') {
    return { status: 'review', reason: 'not_receipt', confidence: result.confidence }
  }

  if (result.status === 'review' && result.observation === undefined) {
    return {
      status: 'review',
      reason: reviewReasonFromInbox(result.reason),
      confidence: result.confidence,
    }
  }

  const source = result.observation
  if (source === undefined) {
    return { status: 'review', reason: 'not_receipt', confidence: result.confidence }
  }

  const kind = kindFromInbox(source)
  const party = source.merchant ?? source.payer ?? source.location
  const paymentMethod = extractPaymentMethod(text, foldedText)
  const observation: ReceiptObservation = {
    kind,
    direction: source.direction,
    amount: source.amount,
    currency: currencyFromInbox(source.currency),
    occurredAtISO: source.occurredAtISO,
    dateSource: source.dateSource === 'message' ? 'document' : 'received',
    ...(party !== undefined ? { merchant: party } : {}),
    ...(source.accountLast4 !== undefined ? { cardLast4: source.accountLast4 } : {}),
    ...(source.accountLast4Provenance === 'account' && source.accountLast4 !== undefined
      ? { accountLast4: source.accountLast4 }
      : {}),
    ...(paymentMethod !== undefined ? { paymentMethod } : {}),
    category: result.status === 'accepted' ? result.draft.category : '',
    confidence: result.confidence,
    evidence: {},
    warnings: source.warnings.includes('merchant_missing') ? ['merchant_missing'] : [],
  }

  if (result.status === 'accepted') {
    if (source.dateSource === 'received') {
      return {
        status: 'review',
        observation,
        draft: result.draft,
        reason: 'date_missing',
        confidence: result.confidence,
        identity: result.identity,
      }
    }
    if (
      (source.type === 'purchase' || source.type === 'refund') &&
      source.merchant === undefined &&
      source.payer === undefined &&
      source.location === undefined
    ) {
      return {
        status: 'review',
        observation,
        draft: result.draft,
        reason: 'merchant_missing',
        confidence: result.confidence,
        identity: result.identity,
      }
    }
    return {
      status: 'accepted',
      observation: { ...observation, amount: source.amount },
      draft: result.draft,
      confidence: result.confidence,
      identity: result.identity,
    }
  }

  return {
    status: 'review',
    observation,
    ...(result.draft !== undefined ? { draft: result.draft } : {}),
    reason: reviewReasonFromInbox(result.reason),
    confidence: result.confidence,
    ...(result.identity !== undefined ? { identity: result.identity } : {}),
  }
}

/**
 * Single entry point for OCR text. Purchase receipts and bank transfer
 * screenshots take different paths, but both end in the same MovementDraft
 * contract the chat and inbox already execute.
 */
export function analyzeReceipt(input: ReceiptAnalyzeInput): ReceiptAnalysis {
  const lines = splitLines(repairSplitMonth(input.text))
  if (lines.length === 0) {
    return { status: 'rejected', reason: 'empty', confidence: 0.99 }
  }

  // Fold once per receipt instead of once per detector (list, classifier,
  // totals, payment method and card all used to repeat it).
  const text = lines.join('\n')
  const foldedText = foldLine(text)
  const foldedLines = foldedText.split('\n')
  const loweredLines = lines.map((line) => line.toLowerCase())

  if (looksLikeTransactionList(lines, foldedText)) {
    return { status: 'review', reason: 'multiple_transactions', confidence: 0.9 }
  }

  const documentClass = classifyDocument(lines, foldedText)
  if (documentClass === 'bank') return analyzeBankScreenshot(input, text, foldedText)

  const analysis = analyzePurchase(input, lines, text, foldedText, foldedLines, loweredLines)
  if (documentClass === 'unknown' && analysis.status === 'review') {
    if (analysis.reason === 'total_missing') {
      return { ...analysis, reason: 'not_receipt' }
    }
    if (analysis.reason === 'total_ambiguous') {
      // A statement screenshot is a list, not one movement. Drop the guessed
      // amount and merchant so the review starts from an honest blank slate.
      return {
        status: 'review',
        reason: 'multiple_transactions',
        confidence: analysis.confidence,
      }
    }
  }
  return analysis
}
