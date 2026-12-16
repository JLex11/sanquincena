import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { type Interpretation, interpretChatMessage } from '../../chat/interpret'
import type { MovementDraft } from '../../chat/types'
import { draftFor } from '../../inbox/interpret'
import { analyzeMessage } from '../../inbox/pipeline'
import type { EngineResult, MessageEnvelope, TransactionObservation } from '../../inbox/types'
import { identityFor as receiptIdentityFor } from '../../receipt/identity'
import type { ReceiptAnalysis, ReceiptAnalyzeInput, ReceiptObservation } from '../../receipt/types'
import type { FinancialState, MovementRule, Pocket } from '../../types'
import { applyChatFallback, type ChatFallbackOptions, shouldFallbackChat } from '../chatFallback'
import { applyInboxFallback, shouldFallbackInbox } from '../inboxFallback'
import { applyReceiptFallback, shouldFallbackReceipt } from '../receiptFallback'

const TODAY = '2026-12-04'

function makeState(todayISO = TODAY): FinancialState {
  const state = createEmptyFinancialState(todayISO)
  state.initialized = true
  return state
}

function fallbackOptions(state: FinancialState): ChatFallbackOptions {
  return { state, todayISO: TODAY }
}

function pocket(id: string, name: string, rateEA = 0): Pocket {
  return { id, name, balance: 0, rateEA, createdAtISO: TODAY }
}

function rentRule(): MovementRule {
  return {
    id: 'rent',
    title: 'Arriendo',
    kind: 'expense',
    amount: 1_200_000,
    frequency: 'monthly',
    startDateISO: '2026-01-01',
    dayOfMonth: 1,
    pocketId: 'operating',
    category: 'Vivienda',
    active: true,
  }
}

function lexicalExpense(state: FinancialState): Interpretation {
  return interpretChatMessage('gaste 45 mil en almuerzo', {
    state,
    todayISO: TODAY,
  })
}

describe('shouldFallbackChat', () => {
  test('is false for a confident lexical candidate', () => {
    const state = makeState()
    expect(shouldFallbackChat(lexicalExpense(state))).toBe(false)
  })

  test('is false when a query answer already exists with no candidates', () => {
    const state = makeState()
    const result = interpretChatMessage('cuanto gaste este mes', {
      state,
      todayISO: TODAY,
    })
    expect(result.candidates).toEqual([])
    expect(result.answer).toBeDefined()
    expect(shouldFallbackChat(result)).toBe(false)
  })

  test('is true for unknown intents even if something else is present', () => {
    const state = makeState()
    const base = lexicalExpense(state)
    const unknown: Interpretation = {
      ...base,
      parsed: { ...base.parsed, intent: 'unknown' },
    }
    expect(shouldFallbackChat(unknown)).toBe(true)
  })

  test('is true when there are no candidates, no answer and no handoff', () => {
    const state = makeState()
    const base = lexicalExpense(state)
    const empty: Interpretation = {
      ...base,
      candidates: [],
      answer: undefined,
      parsed: { ...base.parsed, intent: 'create_movement', handoff: undefined },
    }
    expect(shouldFallbackChat(empty)).toBe(true)
  })

  test('is true when the best candidate scores below the execution threshold', () => {
    const state = makeState()
    const base = lexicalExpense(state)
    const candidate = base.candidates[0]
    if (candidate === undefined) throw new Error('expected a lexical candidate')
    const low: Interpretation = {
      ...base,
      candidates: [{ ...candidate, score: 0.4 }],
    }
    expect(shouldFallbackChat(low)).toBe(true)
  })

  test('is false when a handoff exists with no candidates', () => {
    const state = makeState()
    const result = interpretChatMessage('le debo 500 mil al banco', {
      state,
      todayISO: TODAY,
    })
    if (result.parsed.handoff === undefined) {
      const base = lexicalExpense(state)
      const withHandoff: Interpretation = {
        ...base,
        candidates: [],
        answer: undefined,
        parsed: {
          ...base.parsed,
          handoff: { intent: 'create_debt', label: 'Deuda', prefill: { balance: 500000 } },
        },
      }
      expect(shouldFallbackChat(withHandoff)).toBe(false)
      return
    }
    expect(shouldFallbackChat(result)).toBe(false)
  })
})

describe('applyChatFallback', () => {
  test('requires unambiguous evidence for each amount and keeps scenarios read-only', () => {
    const options = fallbackOptions(makeState())
    for (const [rawText, amount] of [
      ['gasté dos millones y medio', 2000000],
      ['almuerzo', 45000],
      ['el 12/11/2026', 12112026],
      ['el 2026-12-04', 20261204],
      ['dentro de 2 meses', 2],
      ['en 1200 días', 1200],
      ['si gasto 45 mil en almuerzo', 45000],
      ['podría ganar 45 mil', 45000],
      ['gana hasta 45 mil con Uber', 45000],
      ['no registrés nada, solo estaba mirando un precio de 45 mil', 45000],
      ['el precio era 45 mil pero no lo compré', 45000],
      ['¿gasté 45 mil?', 45000],
      ['pagué 45', 45000],
    ] as const) {
      const base = interpretChatMessage(rawText, options)
      const output = JSON.stringify({
        intent: 'create_movement',
        amount,
        title: 'Almuerzo',
        kind: 'expense',
      })
      expect(applyChatFallback(output, base, { ...options, rawText })).toBeNull()
    }
    const debt = '{"intent":"create_debt","amount":2500000,"monthlyPayment":250000}'
    expect(
      applyChatFallback(debt, interpretChatMessage('debo dos millones y medio', options), options),
    ).toBeNull()
  })

  test('keeps the requested weekend or horizon for local projections', () => {
    const options = fallbackOptions(makeState())
    const base = interpretChatMessage('consulta', options)
    const weekend = applyChatFallback(
      '{"intent":"query_projection","period":"weekend"}',
      base,
      options,
    )
    expect(weekend?.query?.period).toMatchObject({ id: 'weekend', endISO: '2026-12-06' })
    const previous = applyChatFallback(
      '{"intent":"query_movements","period":"last_weekend"}',
      base,
      options,
    )
    expect(previous?.query?.period).toMatchObject({ id: 'last_weekend', endISO: '2026-11-29' })
    const horizon = applyChatFallback(
      '{"intent":"query_projection","horizonDays":60}',
      base,
      options,
    )
    expect(horizon?.query).toEqual({ kind: 'projection', horizonDays: 60 })
  })

  test('returns null for invalid JSON and for the unknown intent', () => {
    const state = makeState()
    const base = lexicalExpense(state)
    expect(applyChatFallback('not json', base, fallbackOptions(state))).toBeNull()
    expect(applyChatFallback('{"intent":"unknown"}', base, fallbackOptions(state))).toBeNull()
    expect(
      applyChatFallback('{"intent":"create_movement","amount":0}', base, fallbackOptions(state)),
    ).toBeNull()
  })

  test('converts a valid create_movement output into an executable candidate', () => {
    const state = makeState()
    const base = interpretChatMessage('gasté 105 mil en almuerzo', fallbackOptions(state))
    const result = applyChatFallback(
      '```json\n{"intent":"create_movement","kind":"expense","title":"Bar","amount":105000,"category":"Ocio","date":"2026-12-04","paid":true}\n```',
      base,
      fallbackOptions(state),
    )
    if (result === null) throw new Error('expected an Interpretation')
    expect(result.parsed.intent).toBe('create_movement')
    expect(result.candidates).toHaveLength(1)
    const candidate = result.candidates[0]!
    expect(candidate.intent).toBe('create_movement')
    expect(candidate.label).toContain('Bar')
    expect(candidate.score).toBeGreaterThanOrEqual(0.55)
    expect(candidate.missing).toEqual([])
    expect(candidate.draft).toMatchObject({
      kind: 'expense',
      title: 'Bar',
      amount: 105000,
      category: 'Ocio',
      frequency: 'once',
      startDateISO: TODAY,
      pocketId: 'operating',
    })
    const draftCandidate = candidate
    if (draftCandidate.intent === 'create_movement') {
      expect(draftCandidate.registrationMode).toBe('register_and_pay')
    }
    // The base lexical interpretation must not be mutated.
    expect(base.parsed.intent).toBe('create_movement')
    expect(base.candidates[0]?.draft.title).toBe('Almuerzo')
  })

  test('resolves pocket names to real pocket ids', () => {
    const state = makeState()
    state.pockets = [
      { ...state.pockets[0]!, name: 'Principal' },
      pocket('pk-ahorro', 'Ahorro', 0.1),
    ]
    const base = interpretChatMessage('me pagaron 1.500.000', fallbackOptions(state))
    const result = applyChatFallback(
      '{"intent":"create_movement","kind":"income","title":"Quincena","amount":1500000,"category":"Ingresos","date":"2026-12-04","pocket":"Ahorro"}',
      base,
      fallbackOptions(state),
    )
    if (result === null) throw new Error('expected an Interpretation')
    expect(result.candidates[0]?.draft.pocketId).toBe('pk-ahorro')
    expect(result.candidates[0]?.draft.kind).toBe('income')
  })

  test('marks recurring drafts with a derived day of month', () => {
    const state = makeState()
    const base = interpretChatMessage('internet 90 mil', fallbackOptions(state))
    const result = applyChatFallback(
      '{"intent":"create_movement","kind":"expense","title":"Internet","amount":90000,"category":"Servicios","date":"2026-12-10","frequency":"monthly"}',
      base,
      fallbackOptions(state),
    )
    if (result === null) throw new Error('expected an Interpretation')
    const draft = result.candidates[0]?.draft
    expect(draft?.frequency).toBe('monthly')
    expect(draft?.dayOfMonth).toBe(10)
    expect(result.candidates[0]?.missing).toEqual([])
  })

  test('promotes mark_paid through resolveCandidates when a rule matches', () => {
    const state = makeState()
    state.rules = [rentRule()]
    const base = interpretChatMessage('pagué arriendo 1200000', fallbackOptions(state))
    const result = applyChatFallback(
      '{"intent":"mark_paid","kind":"expense","title":"Arriendo","amount":1200000,"category":"Vivienda","date":"2026-12-04","paid":true}',
      base,
      fallbackOptions(state),
    )
    if (result === null) throw new Error('expected an Interpretation')
    expect(result.parsed.intent).toBe('mark_paid')
    const candidate = result.candidates[0]
    expect(candidate?.intent).toBe('mark_paid')
    if (candidate?.intent === 'mark_paid') {
      expect(candidate.ruleId).toBe('rent')
      expect(candidate.occurrenceDateISO).toBe('2026-12-01')
    }
  })

  test('builds query specs and answers for query_movements breakdowns', () => {
    const state = makeState()
    state.rules = [
      {
        id: 'streaming',
        title: 'Netflix',
        kind: 'expense',
        amount: 60000,
        frequency: 'monthly',
        startDateISO: '2026-11-05',
        dayOfMonth: 5,
        pocketId: 'operating',
        category: 'Ocio',
        active: true,
      },
    ]
    state.ledger = [
      {
        id: 'ledger-netflix-nov',
        kind: 'rule_payment',
        effectiveDateISO: '2026-11-05',
        recordedDateISO: TODAY,
        amount: -60000,
        pocketDeltas: { operating: -60000 },
        cashAffected: true,
        title: 'Netflix',
        category: 'Ocio',
        sourceId: 'streaming',
      },
    ]
    const base = interpretChatMessage('cuanto gaste este mes', {
      state,
      todayISO: TODAY,
    })
    const result = applyChatFallback(
      '{"intent":"query_movements","queryKind":"breakdown","movementKind":"expense","period":"last_month","scope":"paid"}',
      base,
      fallbackOptions(state),
    )
    if (result === null) throw new Error('expected an Interpretation')
    expect(result.parsed.intent).toBe('query_movements')
    expect(result.query?.kind).toBe('breakdown')
    expect(result.query?.period?.id).toBe('last_month')
    expect(result.query?.scope).toBe('paid')
    expect(result.answer?.kind).toBe('breakdown')
    expect(result.candidates).toEqual([])

    const byCategory = applyChatFallback(
      '{"intent":"query_movements","queryKind":"movements","movementKind":"expense","category":"Comida","period":"last_month","scope":"paid"}',
      base,
      fallbackOptions(state),
    )
    if (byCategory === null) throw new Error('expected an Interpretation')
    expect(byCategory.query?.kind).toBe('movements')
    expect(byCategory.query?.category).toBe('Comida')
    expect(byCategory.answer).toBeDefined()
  })

  test('maps balance and upcoming intents to their query kinds', () => {
    const state = makeState()
    const base = lexicalExpense(state)

    const balance = applyChatFallback(
      '{"intent":"query_balance","queryKind":"balance"}',
      base,
      fallbackOptions(state),
    )
    if (balance === null) throw new Error('expected an Interpretation')
    expect(balance.query?.kind).toBe('balance')
    expect(balance.answer).toBeDefined()

    const upcoming = applyChatFallback(
      '{"intent":"query_upcoming","period":"next_7_days"}',
      base,
      fallbackOptions(state),
    )
    if (upcoming === null) throw new Error('expected an Interpretation')
    expect(upcoming.query?.kind).toBe('upcoming')
    expect(upcoming.query?.period?.id).toBe('next_7_days')
    expect(upcoming.query?.period?.direction).toBe('future')
    expect(upcoming.answer).toBeDefined()
  })

  test('builds debt, receivable and transfer handoffs', () => {
    const state = makeState()
    state.pockets = [
      { ...state.pockets[0]!, name: 'Principal' },
      pocket('pk-ahorro', 'Ahorro', 0.1),
    ]
    const debt = applyChatFallback(
      '{"intent":"create_debt","title":"Tarjeta Nu","amount":2500000,"monthlyPayment":250000}',
      interpretChatMessage('deuda dos millones y medio cuota 250 mil', fallbackOptions(state)),
      fallbackOptions(state),
    )
    if (debt === null) throw new Error('expected an Interpretation')
    expect(debt.parsed.handoff).toMatchObject({
      intent: 'create_debt',
      prefill: { name: 'Tarjeta Nu', balance: 2500000, monthlyPayment: 250000 },
    })
    expect(debt.parsed.handoff?.label).toContain('Tarjeta Nu')
    expect(debt.candidates).toEqual([])

    const receivable = applyChatFallback(
      '{"intent":"create_receivable","debtor":"Laura","amount":350000,"date":"2026-12-20"}',
      interpretChatMessage('le presté 350 mil a Laura', fallbackOptions(state)),
      fallbackOptions(state),
    )
    if (receivable === null) throw new Error('expected an Interpretation')
    expect(receivable.parsed.handoff).toMatchObject({
      intent: 'create_receivable',
      prefill: { debtor: 'Laura', amount: 350000, expectedDateISO: '2026-12-20' },
    })

    const transfer = applyChatFallback(
      '{"intent":"transfer_pockets","from":"Principal","to":"Ahorro","amount":250000}',
      interpretChatMessage('transferí 250 mil', fallbackOptions(state)),
      fallbackOptions(state),
    )
    if (transfer === null) throw new Error('expected an Interpretation')
    expect(transfer.parsed.handoff).toMatchObject({
      intent: 'transfer_pockets',
      prefill: { from: 'operating', to: 'pk-ahorro', amount: 250000 },
    })
    expect(transfer.parsed.handoff?.label).toContain('Principal')
    expect(transfer.parsed.handoff?.label).toContain('Ahorro')
  })

  test('uses an explicit credit card mention to review a local payment without creating an expense', () => {
    const state = makeState()
    const base = interpretChatMessage('tarjeta Nu 100 mil', fallbackOptions(state))
    const result = applyChatFallback(
      '{"intent":"mark_paid","kind":"expense","title":"Nu","amount":100000}',
      base,
      fallbackOptions(state),
    )
    expect(result?.settlement).toMatchObject({ direction: 'pay', party: 'Nu', amount: 100000 })
    expect(result?.candidates).toEqual([])
  })

  test('only proposes a collection for a person named in the message', () => {
    const state = makeState()
    const base = interpretChatMessage('recibí 100 mil de Andrés', fallbackOptions(state))
    const result = applyChatFallback(
      '{"intent":"collect_receivable","debtor":"Andres","amount":100000}',
      base,
      fallbackOptions(state),
    )
    if (result === null) throw new Error('expected an Interpretation')
    expect(result.parsed.intent).toBe('collect_receivable')
    expect(result.settlement).toMatchObject({
      direction: 'collect',
      party: 'Andres',
      amount: 100000,
    })
    expect(shouldFallbackChat(result)).toBe(false)
    expect(
      applyChatFallback(
        '{"intent":"collect_receivable","debtor":"Juan","amount":100000}',
        base,
        fallbackOptions(state),
      ),
    ).toBeNull()
    expect(result.candidates).toEqual([])
    expect(result.parsed.handoff).toBeUndefined()
    expect(result.answer).toBeUndefined()
  })
})

const envelope: MessageEnvelope = {
  id: 'msg-1',
  source: 'notification',
  issuerHint: 'Nequi',
  body: 'Nequi: Enviaste $64.500 a PEDRO GOMEZ. Si no reconoces el movimiento avisanos.',
  receivedAtISO: '2026-12-04T15:00:00.000Z',
}

function baseObservation(): TransactionObservation {
  return {
    issuerId: 'generic',
    type: 'purchase',
    direction: 'expense',
    amount: 1,
    currency: 'COP',
    occurredAtISO: '2026-12-03',
    dateSource: 'received',
    merchant: 'Base Merchant',
    accountLast4: '1234',
    accountLast4Provenance: 'account',
    reference: 'REF-1',
    isInstallment: false,
    confidence: 0.4,
    evidence: { amount: { start: 2, end: 5 } },
    warnings: ['amount_ambiguous'],
  }
}

describe('shouldFallbackInbox', () => {
  const purchase = { ...envelope, body: 'Compraste en LA TIENDA.' }

  test('is true only for the four rescue review reasons', () => {
    for (const reason of [
      'low_confidence',
      'direction_unknown',
      'missing_merchant',
      'ambiguous_amount',
    ] as const) {
      const result: EngineResult = { status: 'review', reason, confidence: 0.5 }
      expect(shouldFallbackInbox(result, purchase)).toBe(true)
    }
    expect(
      shouldFallbackInbox({ status: 'review', reason: 'card_payment', confidence: 0.5 }, purchase),
    ).toBe(false)
    expect(
      shouldFallbackInbox(
        { status: 'review', reason: 'foreign_currency', confidence: 0.5 },
        purchase,
      ),
    ).toBe(false)
    expect(
      shouldFallbackInbox({ status: 'rejected', reason: 'otp', confidence: 0.9 }, purchase),
    ).toBe(false)
  })

  test('is false for accepted results', () => {
    const observation = baseObservation()
    const accepted: EngineResult = {
      status: 'accepted',
      observation,
      draft: draftFor(observation),
      confidence: 0.9,
      identity: { strongKey: 's', softKey: 'w' },
    }
    expect(shouldFallbackInbox(accepted, purchase)).toBe(false)
  })

  test.each([
    'Pagaste tu tarjeta de credito.',
    'Transferiste a tu contacto.',
    'Compraste en LA TIENDA en USD.',
  ])('keeps special transactions in lexical review when amount is missing: %s', (body) => {
    const message = { ...envelope, body }
    const result = analyzeMessage(message)
    expect(result).toMatchObject({ status: 'review', reason: 'ambiguous_amount' })
    expect(shouldFallbackInbox(result, message)).toBe(false)
  })
})

describe('applyInboxFallback', () => {
  test('returns null for invalid JSON', () => {
    const base: EngineResult = { status: 'review', reason: 'low_confidence', confidence: 0.5 }
    expect(applyInboxFallback('nope', envelope, base)).toBeNull()
  })

  test('a card payment inferred by the model has no generic expense draft', () => {
    const base: EngineResult = { status: 'review', reason: 'direction_unknown', confidence: 0.5 }
    const result = applyInboxFallback(
      '{"status":"tx","type":"card_payment","direction":"expense","amount":64500,"currency":"COP"}',
      envelope,
      base,
    )
    expect(result).toMatchObject({ status: 'review', reason: 'card_payment' })
    if (result?.status !== 'review') throw new Error('expected review')
    expect(result.draft).toBeUndefined()
  })

  test('turns a valid tx into a review with a prefilled draft, never accepted', () => {
    const base: EngineResult = { status: 'review', reason: 'low_confidence', confidence: 0.5 }
    const result = applyInboxFallback(
      '{"status":"tx","type":"purchase","direction":"expense","amount":64500,"currency":"COP","merchant":"Pedro Gomez","category":"Variables","date":"2026-12-04"}',
      envelope,
      base,
    )
    if (result === null) throw new Error('expected an EngineResult')
    expect(result.status).toBe('review')
    expect(result.confidence).toBe(0.65)
    if (result.status !== 'review') throw new Error('expected review')
    expect(result.reason).toBe('low_confidence')
    expect(result.observation).toMatchObject({
      issuerId: 'nequi',
      type: 'purchase',
      direction: 'expense',
      amount: 64500,
      currency: 'COP',
      merchant: 'Pedro Gomez',
      occurredAtISO: TODAY,
      dateSource: 'message',
    })
    expect(result.draft).toMatchObject({
      kind: 'expense',
      title: 'Pedro Gomez',
      amount: 64500,
      category: 'Variables',
      startDateISO: TODAY,
      frequency: 'once',
    })
    expect(result.identity?.strongKey).toContain('64500')
    expect(result.identity?.strongKey).toContain(TODAY)
    expect(result.identity?.softKey).toContain('purchase')
  })

  test('preserves lexical evidence when the model omits merchant and date', () => {
    const base: EngineResult = {
      status: 'review',
      observation: baseObservation(),
      reason: 'ambiguous_amount',
      confidence: 0.4,
    }
    const result = applyInboxFallback(
      '{"status":"tx","type":"purchase","direction":"expense","amount":50000,"currency":"COP","isInstallment":true,"installmentsCount":2}',
      envelope,
      base,
    )
    if (result === null) throw new Error('expected an EngineResult')
    if (result.status !== 'review') throw new Error('expected review')
    expect(result.reason).toBe('ambiguous_amount')
    expect(result.observation?.merchant).toBe('Base Merchant')
    expect(result.observation?.occurredAtISO).toBe('2026-12-03')
    expect(result.observation?.accountLast4).toBe('1234')
    expect(result.observation?.reference).toBe('REF-1')
    expect(result.observation?.isInstallment).toBe(true)
    expect(result.observation?.installmentsCount).toBe(2)
    expect(result.observation?.evidence.amount).toEqual({ start: 2, end: 5 })
  })

  test('returns rejected when the model rejects the message', () => {
    const base: EngineResult = { status: 'review', reason: 'low_confidence', confidence: 0.5 }
    const result = applyInboxFallback('{"status":"reject","reason":"otp"}', envelope, base)
    expect(result).toEqual({ status: 'rejected', reason: 'otp', confidence: 0.65 })
  })
})

const receiptInput: ReceiptAnalyzeInput = {
  text: 'HOMECENTER\nTOTAL A PAGAR: $38.000',
  receivedAtISO: '2026-12-04T15:00:00.000Z',
  todayISO: TODAY,
}

function baseReceiptObservation(): ReceiptObservation {
  return {
    kind: 'purchase',
    direction: 'expense',
    currency: 'COP',
    occurredAtISO: TODAY,
    dateSource: 'received',
    merchant: 'Base Store',
    nit: '900123456',
    paymentMethod: 'Efectivo',
    cardLast4: '4321',
    confidence: 0.4,
    evidence: { totalLineIndex: 1 },
    warnings: ['total_ambiguous', 'ocr_noise'],
  }
}

describe('shouldFallbackReceipt', () => {
  test('is true only for the five rescue review reasons', () => {
    for (const reason of [
      'total_ambiguous',
      'total_missing',
      'low_confidence',
      'merchant_missing',
      'direction_unknown',
    ] as const) {
      const analysis: ReceiptAnalysis = { status: 'review', reason, confidence: 0.5 }
      expect(shouldFallbackReceipt(analysis)).toBe(true)
    }
    expect(
      shouldFallbackReceipt({ status: 'review', reason: 'date_missing', confidence: 0.9 }),
    ).toBe(false)
    expect(
      shouldFallbackReceipt({ status: 'review', reason: 'foreign_currency', confidence: 0.9 }),
    ).toBe(false)
    expect(shouldFallbackReceipt({ status: 'rejected', reason: 'empty', confidence: 0.99 })).toBe(
      false,
    )
  })

  test('is false for accepted analyses', () => {
    const draft: MovementDraft = {
      kind: 'expense',
      title: 'Homecenter',
      amount: 38000,
      frequency: 'once',
      startDateISO: TODAY,
      category: 'Vivienda',
      pocketId: 'operating',
      provenance: {},
      ambiguousAmount: false,
    }
    const accepted: ReceiptAnalysis = {
      status: 'accepted',
      observation: {
        kind: 'purchase',
        direction: 'expense',
        amount: 38000,
        currency: 'COP',
        occurredAtISO: TODAY,
        dateSource: 'document',
        merchant: 'Homecenter',
        confidence: 0.9,
        evidence: {},
        warnings: [],
      },
      draft,
      confidence: 0.9,
      identity: { strongKey: 's', softKey: 'w' },
    }
    expect(shouldFallbackReceipt(accepted)).toBe(false)
  })
})

describe('applyReceiptFallback', () => {
  test('returns null for invalid JSON', () => {
    const base: ReceiptAnalysis = { status: 'review', reason: 'total_missing', confidence: 0.5 }
    expect(applyReceiptFallback('nope', receiptInput, base)).toBeNull()
  })

  test('turns a valid tx into a review with a clean prefilled observation', () => {
    const base: ReceiptAnalysis = {
      status: 'review',
      observation: baseReceiptObservation(),
      reason: 'total_ambiguous',
      confidence: 0.4,
    }
    const result = applyReceiptFallback(
      '{"status":"tx","kind":"purchase","direction":"expense","amount":38000,"currency":"COP","merchant":"Homecenter","category":"Vivienda","date":"2026-12-03"}',
      receiptInput,
      base,
    )
    if (result === null) throw new Error('expected a ReceiptAnalysis')
    expect(result.status).toBe('review')
    expect(result.confidence).toBe(0.65)
    if (result.status !== 'review') throw new Error('expected review')
    expect(result.reason).toBe('total_ambiguous')
    expect(result.observation).toMatchObject({
      kind: 'purchase',
      direction: 'expense',
      amount: 38000,
      currency: 'COP',
      merchant: 'Homecenter',
      category: 'Vivienda',
      occurredAtISO: '2026-12-03',
      dateSource: 'document',
      nit: '900123456',
      paymentMethod: 'Efectivo',
      cardLast4: '4321',
    })
    expect(result.observation?.evidence).toEqual({})
    expect(result.observation?.warnings).toEqual([])
    expect(result.draft).toMatchObject({
      kind: 'expense',
      title: 'Homecenter',
      amount: 38000,
      category: 'Vivienda',
      startDateISO: '2026-12-03',
    })
    expect(result.identity?.strongKey).toContain('nit:900123456')
    expect(result.identity?.strongKey).toContain('38000')
  })

  test('falls back to the base merchant and today when the model omits them', () => {
    const base: ReceiptAnalysis = {
      status: 'review',
      observation: baseReceiptObservation(),
      reason: 'merchant_missing',
      confidence: 0.4,
    }
    const result = applyReceiptFallback(
      '{"status":"tx","kind":"purchase","direction":"expense","amount":12000,"currency":"USD"}',
      receiptInput,
      base,
    )
    if (result === null) throw new Error('expected a ReceiptAnalysis')
    if (result.status !== 'review') throw new Error('expected review')
    expect(result.observation?.merchant).toBe('Base Store')
    expect(result.observation?.occurredAtISO).toBe(TODAY)
    expect(result.observation?.dateSource).toBe('received')
    expect(result.observation?.warnings).toEqual(['foreign_currency'])
    expect(result.identity).toEqual(
      receiptIdentityFor({
        ...(result.observation ?? baseReceiptObservation()),
        amount: 12000,
      }),
    )
  })

  test('returns rejected for not_receipt, no_amount and empty', () => {
    const base: ReceiptAnalysis = { status: 'review', reason: 'total_missing', confidence: 0.5 }
    expect(
      applyReceiptFallback('{"status":"reject","reason":"not_receipt"}', receiptInput, base),
    ).toEqual({
      status: 'rejected',
      reason: 'not_receipt',
      confidence: 0.65,
    })
    expect(
      applyReceiptFallback('{"status":"reject","reason":"no_amount"}', receiptInput, base),
    ).toEqual({
      status: 'rejected',
      reason: 'no_amount',
      confidence: 0.65,
    })
    expect(
      applyReceiptFallback('{"status":"reject","reason":"empty"}', receiptInput, base),
    ).toEqual({
      status: 'rejected',
      reason: 'empty',
      confidence: 0.65,
    })
  })
})
