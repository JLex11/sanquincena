import { describe, expect, test } from 'bun:test'
import type { MovementDraft } from '../../chat/types'
import type { Debt, Pocket } from '../../types'
import { inboxPromptEligibility, resolveInboxAction } from '../actionable'
import type { InboxItem } from '../inboxItem'
import type { EngineResult, TransactionObservation } from '../types'

const ANCHOR = '2026-12-01'
const TODAY = '2026-12-05'

function makePocket(overrides: Partial<Pocket> & { id: string; name: string }): Pocket {
  return { balance: 1_250_000, rateEA: 0, createdAtISO: '2026-01-15', ...overrides }
}

function makeCard(overrides: Partial<Debt> & { id: string; name: string }): Debt {
  return {
    kind: 'credit_card',
    balance: 500_000,
    monthlyPayment: 200_000,
    annualRateEA: 0.28,
    cutoffDay: 15,
    paymentDay: 5,
    extraPayments: [],
    active: true,
    ...overrides,
  }
}

const NEQUI = makePocket({ id: 'nequi', name: 'Nequi', accountRef: '3001234567' })
const VISA = makeCard({ id: 'visa', name: 'Visa', cardLast4: '4321' })

function observation(overrides: Partial<TransactionObservation> = {}): TransactionObservation {
  return {
    issuerId: 'daviplata',
    type: 'purchase',
    direction: 'expense',
    amount: 45_900,
    currency: 'COP',
    occurredAtISO: TODAY,
    dateSource: 'message',
    merchant: 'D1',
    accountLast4: '4567',
    accountLast4Provenance: 'account',
    isInstallment: false,
    confidence: 0.9,
    evidence: { amount: { start: 0, end: 10 } },
    warnings: [],
    ...overrides,
  }
}

function draft(overrides: Partial<MovementDraft> = {}): MovementDraft {
  return {
    kind: 'expense',
    title: 'D1',
    amount: 45_900,
    frequency: 'once',
    startDateISO: TODAY,
    category: 'Mercado',
    pocketId: 'operating',
    provenance: {
      kind: 'explicit',
      title: 'explicit',
      amount: 'explicit',
      frequency: 'default',
      startDate: 'explicit',
      category: 'explicit',
      pocket: 'default',
    },
    ambiguousAmount: false,
    ...overrides,
  }
}

function accepted(overrides: Partial<TransactionObservation> = {}): EngineResult {
  const value = observation(overrides)
  return {
    status: 'accepted',
    observation: value,
    draft: draft({ amount: value.amount, title: value.merchant ?? 'Movimiento' }),
    confidence: value.confidence,
    identity: { strongKey: 'strong-1', softKey: 'soft-1' },
  }
}

function item(result: EngineResult, status: InboxItem['status'] = 'pending'): InboxItem {
  return {
    id: 'item-1',
    createdAtISO: `${TODAY}T12:00:00.000Z`,
    source: 'notification',
    rawPreview: 'D1 por $45.900',
    result,
    status,
  }
}

const CONTEXT = {
  debts: [VISA],
  pockets: [NEQUI],
  anchorDateISO: ANCHOR,
}

describe('resolveInboxAction', () => {
  test('resolves a cash expense to the matched pocket and the current cycle', () => {
    const view = resolveInboxAction(item(accepted()), CONTEXT)
    expect(view.state).toBe('ready')
    expect(view.plan).toEqual({ affectsCash: true, pocketId: 'nequi' })
    expect(view.matchedPocket?.id).toBe('nequi')
    expect(view.cardPurchase).toBe(false)
  })

  test('keeps an old movement as history-only but still points at its pocket', () => {
    const view = resolveInboxAction(
      item(accepted({ occurredAtISO: '2026-11-20', merchant: 'Exito' })),
      CONTEXT,
    )
    expect(view.state).toBe('ready')
    expect(view.affectsCash).toBe(false)
    expect(view.plan).toEqual({ affectsCash: false, pocketId: 'nequi' })
  })

  test('honours an explicit cash override, like the inbox card switch', () => {
    const view = resolveInboxAction(item(accepted({ occurredAtISO: '2026-11-20' })), CONTEXT, true)
    expect(view.plan).toEqual({ affectsCash: true, pocketId: 'nequi' })
  })

  test('charges a matched credit-card purchase to the card and never to cash', () => {
    const view = resolveInboxAction(
      item(
        accepted({
          accountLast4: '4321',
          accountLast4Provenance: 'credit',
          cardKind: 'credit',
          installmentsCount: 3,
        }),
      ),
      CONTEXT,
    )
    expect(view.cardPurchase).toBe(true)
    expect(view.affectsCash).toBe(false)
    expect(view.installmentsTotal).toBe(3)
    expect(view.plan).toEqual({
      affectsCash: false,
      cardPurchase: { debtId: 'visa', installmentsTotal: 3 },
    })
  })

  test('blocks a card payment without a matching card and resolves it with one', () => {
    const cardPayment: EngineResult = {
      status: 'review',
      observation: observation({
        type: 'card_payment',
        direction: 'expense',
        merchant: undefined,
        accountLast4: '4321',
        accountLast4Provenance: 'masked',
      }),
      reason: 'card_payment',
      confidence: 0.9,
    }
    const withoutCard = resolveInboxAction(item(cardPayment, 'review'), {
      ...CONTEXT,
      debts: [],
    })
    expect(withoutCard.state).toBe('blocked')

    const matched = resolveInboxAction(item(cardPayment, 'review'), CONTEXT)
    expect(matched.state).toBe('ready')
    expect(matched.plan).toEqual({
      affectsCash: true,
      cardPayment: { debtId: 'visa' },
    })
  })

  test('blocks foreign currency and requires an amount choice when it is ambiguous', () => {
    expect(resolveInboxAction(item(accepted({ currency: 'USD' })), CONTEXT).state).toBe('blocked')
    const ambiguous: EngineResult = {
      status: 'review',
      observation: observation({ warnings: ['amount_ambiguous'] }),
      draft: draft(),
      reason: 'ambiguous_amount',
      confidence: 0.6,
    }
    expect(resolveInboxAction(item(ambiguous, 'review'), CONTEXT).state).toBe('chooseAmount')
  })

  test('blocks a rejected result', () => {
    const view = resolveInboxAction(
      item({ status: 'rejected', reason: 'marketing', confidence: 0.9 }),
      CONTEXT,
    )
    expect(view.state).toBe('blocked')
    expect(view.plan).toBeNull()
  })
})

describe('inboxPromptEligibility', () => {
  test('prompts for a clearly registrable accepted movement', () => {
    const entry = item(accepted())
    expect(inboxPromptEligibility(entry, resolveInboxAction(entry, CONTEXT))).toEqual({
      eligible: true,
    })
  })

  test('never prompts for review items, even when the card would let them register', () => {
    const review: EngineResult = {
      status: 'review',
      observation: observation({ type: 'transfer_out', merchant: undefined }),
      draft: draft({ kind: 'expense', title: 'Transferencia' }),
      reason: 'external_transfer',
      confidence: 0.7,
    }
    const entry = item(review, 'review')
    expect(inboxPromptEligibility(entry, resolveInboxAction(entry, CONTEXT))).toEqual({
      eligible: false,
      reason: 'not-pending',
    })
  })

  test('does not prompt a credit-card purchase that matches no card', () => {
    const entry = item(
      accepted({
        accountLast4: '9999',
        accountLast4Provenance: 'credit',
        cardKind: 'credit',
      }),
    )
    // Two active cards and no ending match: the card is ambiguous, so the
    // purchase must not be registered as a cash expense from a notification.
    const view = resolveInboxAction(entry, {
      ...CONTEXT,
      debts: [VISA, makeCard({ id: 'nu', name: 'Nu', cardLast4: '1111' })],
    })
    expect(inboxPromptEligibility(entry, view)).toEqual({
      eligible: false,
      reason: 'unmatched-credit-purchase',
    })
  })

  test('never prompts a foreign-currency movement', () => {
    const entry = item(accepted({ currency: 'USD' }))
    expect(inboxPromptEligibility(entry, resolveInboxAction(entry, CONTEXT))).toEqual({
      eligible: false,
      reason: 'unsupported-currency',
    })
  })

  test('waits for the user to choose when the amount is ambiguous', () => {
    const ambiguous: EngineResult = {
      status: 'review',
      observation: observation({ warnings: ['amount_ambiguous'] }),
      draft: draft(),
      reason: 'ambiguous_amount',
      confidence: 0.6,
    }
    const entry = item(ambiguous, 'pending')
    expect(inboxPromptEligibility(entry, resolveInboxAction(entry, CONTEXT))).toEqual({
      eligible: false,
      reason: 'needs-review',
    })
  })

  test('ignores an amount that cannot be registered', () => {
    const entry = item(accepted({ amount: 0 }), 'pending')
    expect(inboxPromptEligibility(entry, resolveInboxAction(entry, CONTEXT))).toEqual({
      eligible: false,
      reason: 'invalid-amount',
    })
  })

  test('keeps matching purchases out of one-tap prompts', () => {
    const entry = item(accepted(), 'pending')
    const view = resolveInboxAction(entry, { ...CONTEXT, hasBankMatch: () => true })
    expect(inboxPromptEligibility(entry, view)).toEqual({
      eligible: false,
      reason: 'possible-bank-match',
    })
  })
  test('leaves combined transfers and previously collected payments for inbox review', () => {
    const entry = item(
      accepted({
        type: 'transfer_in',
        direction: 'income',
        amount: 420000,
        payer: undefined,
        merchant: undefined,
      }),
      'pending',
    )
    const receivables = [250000, 170000].map((amount, i) => ({
      id: String(i),
      title: 'Préstamo',
      debtor: 'Danilo',
      expectedDateISO: '2026-12-15',
      amount,
      includedInProjection: true,
      collected: false,
    }))
    for (const context of [{ receivables }, { hasRecordedCollection: () => true }]) {
      const view = resolveInboxAction(entry, { ...CONTEXT, ...context })
      expect(inboxPromptEligibility(entry, view)).toEqual({
        eligible: false,
        reason: 'possible-receivable-match',
      })
    }
  })
  test('holds back the quick prompt when an incoming transfer strongly matches a pending receivable', () => {
    const entry = item(
      accepted({
        type: 'transfer_in',
        direction: 'income',
        amount: 100_000,
        payer: 'JUAN PEREZ',
        merchant: undefined,
      }),
      'pending',
    )
    const view = resolveInboxAction(entry, {
      ...CONTEXT,
      receivables: [
        {
          id: 'rec-1',
          debtor: 'Juan Pérez',
          title: 'Préstamo',
          amount: 200_000,
          expectedDateISO: '2026-12-15',
          includedInProjection: true,
          collected: false,
        },
      ],
    })
    expect(view.suggestedReceivable?.receivable.id).toBe('rec-1')
    expect(view.suggestedReceivable?.strength).toBe('strong')
    expect(inboxPromptEligibility(entry, view)).toEqual({
      eligible: false,
      reason: 'possible-receivable-match',
    })
  })
})
