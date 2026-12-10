import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import type { FinancialState, MovementRule } from '../../types'
import { buildChatHandoff } from '../handoff'
import { interpretChatMessage } from '../interpret'
import { parseChatMessage } from '../parse'
import { resolveCandidates } from '../resolve'
import { segmentGluedText } from '../segment'
import type { AmountEntity, DraftCandidate, MovementDraft, ParsedEntities } from '../types'

const TODAY = '2026-12-09'

function rule(overrides: Partial<MovementRule>): MovementRule {
  return {
    id: 'rule',
    title: 'Regla',
    kind: 'expense',
    amount: 100_000,
    frequency: 'monthly',
    startDateISO: '2026-01-01',
    dayOfMonth: 1,
    pocketId: 'operating',
    category: 'Vivienda',
    active: true,
    ...overrides,
  }
}

function makeState(): FinancialState {
  const state = createEmptyFinancialState(TODAY)
  state.initialized = true
  state.rules = [
    rule({ id: 'rent', title: 'Arriendo', amount: 1_200_000, dayOfMonth: 1 }),
    rule({
      id: 'internet',
      title: 'Internet',
      amount: 120_000,
      startDateISO: '2026-01-10',
      dayOfMonth: 10,
      category: 'Servicios',
    }),
  ]
  return state
}

function interpret(text: string) {
  return interpretChatMessage(text, { state: makeState(), todayISO: TODAY })
}

function parse(text: string) {
  return parseChatMessage(text, { todayISO: TODAY })
}

describe('W1 lexical P0: questions never create or pay', () => {
  test('payment questions stay queries with no candidates', () => {
    for (const text of [
      'qué debo pagar del internet',
      'cuánto debo pagar el arriendo',
      'cuánto vale el arriendo',
      'cuánto cuesta el internet',
      'en qué categoría está el arriendo',
      'cuanto puedo gastar',
      'cuanto me queda',
      'en q se me fue',
      'q tengo q pagar',
    ]) {
      const result = interpret(text)
      expect(result.parsed.intent.startsWith('query_')).toBe(true)
      expect(result.candidates).toEqual([])
    }
  })

  test('specific question intents', () => {
    expect(parse('cuanto puedo gastar').intent).toBe('query_balance')
    expect(parse('cuanto me queda').intent).toBe('query_balance')
    expect(parse('cmo voy').intent).toBe('query_projection')
    expect(parse('plata libre').intent).toBe('query_balance')
    expect(parse('me pagaron ya').intent).toBe('query_movements')
    expect(parse('me pagaron ya').candidates).toEqual([])
  })

  test('a trailing question mark asks; without it the verb pays', () => {
    const asked = interpret('pagué el arriendo?')
    expect(asked.parsed.intent.startsWith('query_')).toBe(true)
    expect(asked.candidates).toEqual([])

    const paid = interpret('pagué el arriendo')
    expect(paid.candidates[0]?.intent).toBe('mark_paid')
  })

  test('bare category and pocket nouns are queries', () => {
    expect(parse('comida').intent).toBe('query_movements')
    expect(parse('comida').candidates).toEqual([])
    expect(parse('transporte').intent).toBe('query_movements')
    expect(parse('bolsillos').intent).toBe('query_balance')
    expect(parse('resumen').intent).toBe('query_projection')
    expect(interpret('arriendo?').candidates).toEqual([])
  })
})

describe('W1 lexical P0: negated and hypothetical phrases never execute', () => {
  test('compound and pronominal negations are unknown without candidates', () => {
    for (const text of [
      'no me consignaron la quincena todavía',
      'no me pagaron todavía',
      'no me devolvieron la plata todavía',
      'no me transfirieron nada todavía',
      'no me acreditaron el sueldo todavía',
      'no me han consignado todavía',
    ]) {
      const result = parse(text)
      expect(result.intent).toBe('unknown')
      expect(result.candidates).toEqual([])
    }
  })

  test('hypothetical and conditional phrases produce no executable candidates', () => {
    for (const text of [
      'si gasto 50k en uber',
      'si pago el arriendo mañana',
      'voy a poder pagar el arriendo',
      'tengo plata para pagar el arriendo',
    ]) {
      const result = interpret(text)
      expect(result.candidates).toEqual([])
      expect(result.parsed.intent).not.toBe('create_movement')
    }
  })
})

describe('W1 lexical P0: installments debt handoff', () => {
  test('"3 cuotas de 100k" is a debt with monthlyPayment and balance', () => {
    const result = parse('3 cuotas de 100k de la tarjeta')
    expect(result.intent).toBe('create_debt')
    expect(result.handoff?.intent).toBe('create_debt')
    if (result.handoff?.intent === 'create_debt') {
      expect(result.handoff.prefill.monthlyPayment).toBe(100_000)
      expect(result.handoff.prefill.balance).toBe(300_000)
      expect(result.handoff.prefill.name).toBe('Tarjeta')
    }
  })

  test('cuota handoff also works from an unscaled unit amount', () => {
    const amountEntity: AmountEntity = {
      start: 14,
      end: 20,
      value: 100_000,
      raw: '100 k',
      ambiguous: false,
    }
    const handoff = buildChatHandoff({
      intent: 'create_debt',
      text: '3 cuotas de 100 k de la tarjeta',
      entities: {
        amounts: [amountEntity],
        dates: [],
        frequencies: [],
        pockets: [],
        categories: [],
        contentTokens: [],
      },
      title: '3 Cuotas de la tarjeta',
      confidence: 0.7,
    })
    expect(handoff?.intent).toBe('create_debt')
    if (handoff?.intent === 'create_debt') {
      expect(handoff.prefill).toEqual({
        name: 'Tarjeta',
        balance: 300_000,
        monthlyPayment: 100_000,
      })
    }
  })
})

describe('W1 lexical P0: tolerant clause splitting', () => {
  test('noise-only clauses do not veto a three-way split', () => {
    const result = interpret(
      'hoy gasté 25 mil en uber y 80k en el d1, ah y me pagaron 300 lucas de un trabajo',
    )
    expect(result.steps).toHaveLength(3)
    expect(result.steps?.map((s) => s.candidates[0]?.draft.amount)).toEqual([
      25_000, 80_000, 300_000,
    ])
    expect(result.steps?.map((s) => s.candidates[0]?.draft.kind)).toEqual([
      'expense',
      'expense',
      'income',
    ])
  })

  test('kind plus amount clauses split without an explicit concept', () => {
    const consigned = interpret('ayer me consignaron 2.5 millones y hoy gasté 45 mil en gasolina')
    expect(consigned.steps).toHaveLength(2)
    expect(consigned.steps?.[0]?.candidates[0]?.draft).toMatchObject({
      kind: 'income',
      amount: 2_500_000,
    })
    expect(consigned.steps?.[1]?.candidates[0]?.draft).toMatchObject({
      kind: 'expense',
      amount: 45_000,
    })

    const refunded = interpret('pagué 45000 de uber, luego me devolvieron 10000')
    expect(refunded.steps).toHaveLength(2)
    expect(refunded.steps?.[0]?.candidates[0]?.draft).toMatchObject({
      kind: 'expense',
      amount: 45_000,
    })
    expect(refunded.steps?.[1]?.candidates[0]?.draft).toMatchObject({
      kind: 'income',
      amount: 10_000,
    })
  })

  test('"pero" splits when both sides are independent operations', () => {
    const result = interpret('ayer fui a mercar y me salieron 240 mil pero me devolvieron 20')
    expect(result.steps).toHaveLength(2)
    expect(result.steps?.[0]?.candidates[0]?.draft).toMatchObject({
      kind: 'expense',
      amount: 240_000,
    })
    expect(result.steps?.[1]?.candidates[0]?.draft).toMatchObject({
      kind: 'income',
      amount: 20_000,
    })
  })

  test('summary clauses do not duplicate expenses', () => {
    const result = interpret('gasté 50 mil en uber y 30 mil en taxi, en total 80k')
    expect(result.steps).toHaveLength(2)
    expect(result.steps?.map((s) => s.candidates[0]?.draft.amount)).toEqual([50_000, 30_000])
  })

  test('corrections keep the post-"sino" amount inheriting the first scale', () => {
    expect(parse('no eran 50 mil de gasolina sino 65').candidates[0]?.draft.amount).toBe(65_000)
    expect(parse('no eran 50 sino 65 mil de gasolina').candidates[0]?.draft.amount).toBe(65_000)
    expect(parse('no fue 50 mil de gasolina sino 65').candidates[0]?.draft.amount).toBe(65_000)
  })
})

describe('W1 lexical P0: safe mark_paid promotion', () => {
  test('an explicit future date blocks mark_paid promotion', () => {
    const glued = interpret('arriendo1200000el15')
    expect(glued.candidates.some((c) => c.intent === 'mark_paid')).toBe(false)
    expect(glued.candidates[0]?.intent).toBe('create_movement')

    const tomorrow = interpret('mañana pago 120 mil de internet')
    expect(tomorrow.candidates.some((c) => c.intent === 'mark_paid')).toBe(false)
    expect(tomorrow.candidates[0]?.draft).toMatchObject({
      amount: 120_000,
      startDateISO: '2026-12-10',
    })
    expect(tomorrow.candidates[0]?.intent).toBe('create_movement')
  })

  test('a bare noun does not promote mark_paid in resolveCandidates', () => {
    const state = makeState()
    const baseDraft: MovementDraft = {
      kind: 'expense',
      title: 'Arriendo',
      frequency: 'monthly',
      pocketId: 'operating',
      startDateISO: TODAY,
      provenance: {},
      ambiguousAmount: false,
    }
    const bare: DraftCandidate = {
      id: 'c1',
      intent: 'create_movement',
      draft: baseDraft,
      label: 'candidata',
      score: 0.8,
      missing: [],
    }
    const bareResult = resolveCandidates([bare], { state, todayISO: TODAY })
    expect(bareResult.some((c) => c.intent === 'mark_paid')).toBe(false)

    const withVerb: DraftCandidate = {
      ...bare,
      draft: { ...baseDraft, provenance: { kind: 'explicit' } },
    }
    const verbResult = resolveCandidates([withVerb], { state, todayISO: TODAY })
    expect(verbResult.some((c) => c.intent === 'mark_paid')).toBe(true)

    const asked = resolveCandidates([withVerb], { state, todayISO: TODAY, isQuestion: true })
    expect(asked.some((c) => c.intent === 'mark_paid')).toBe(false)
  })
})

describe('W1 lexical P1: vocabulary, frequency and phonetics', () => {
  test('new income and expense markers', () => {
    expect(parse('consignación 300 mil').candidates[0]?.draft).toMatchObject({
      kind: 'income',
      amount: 300_000,
    })
    expect(parse('depósito 300 mil').candidates[0]?.draft).toMatchObject({
      kind: 'income',
      amount: 300_000,
    })
    expect(parse('giro de 200 mil').candidates[0]?.draft).toMatchObject({
      kind: 'income',
      amount: 200_000,
    })
    expect(parse('ayer me salieron 240 mil').candidates[0]?.draft).toMatchObject({
      kind: 'expense',
      amount: 240_000,
    })
    expect(parse('fui a mercar 240 mil').candidates[0]?.draft).toMatchObject({
      kind: 'expense',
      amount: 240_000,
      category: 'Comida',
    })
  })

  test('"todos los 15 y 30" is semimonthly with days 15 and 30, not amounts', () => {
    const result = parse('pago 400 mil de internet todos los 15 y 30')
    const draft = result.candidates[0]?.draft
    expect(draft?.frequency).toBe('semimonthly')
    expect(draft?.semimonthlyDays).toEqual([15, 30])
    expect(draft?.amount).toBe(400_000)
    expect(result.entities.amounts.map((a) => a.value)).toEqual([400_000])

    const cada = parse('pago 400 mil de internet cada 15 y 30')
    expect(cada.candidates[0]?.draft.frequency).toBe('semimonthly')
    expect(cada.candidates[0]?.draft.semimonthlyDays).toEqual([15, 30])
  })

  test('expense verbs do not inherit the Ingresos category from "quincena"', () => {
    const result = parse('gasté 45 mil de la quincena en mercado')
    expect(result.candidates[0]?.draft.kind).toBe('expense')
    expect(result.candidates[0]?.draft.category).toBe('Comida')
  })

  test('phonetic fuzzy recovers "llantas" typed with a leading y', () => {
    expect(parse('yantas 20 mil').candidates[0]?.draft).toMatchObject({
      amount: 20_000,
      category: 'Transporte',
    })
  })

  test('phonetic fuzzy recovers "kincena" as quincena without guessing kinds', () => {
    const result = parse('me pagaron la kincena 2.5m')
    expect(result.candidates[0]?.draft).toMatchObject({
      kind: 'income',
      amount: 2_500_000,
      category: 'Ingresos',
    })
  })
})

describe('W1 lexical P1: glued amount suffixes', () => {
  test('segmentGluedText keeps the suffix on the amount', () => {
    expect(segmentGluedText('200kalamama')).toBe('200k a la mama')
    expect(segmentGluedText('pase200kalamama')).toBe('pase 200k a la mama')
  })

  test('a glued person transfer parses as an expense, not a pocket transfer', () => {
    const result = parse('pase200kalamama')
    expect(result.intent).toBe('create_movement')
    expect(result.candidates[0]?.draft).toMatchObject({
      kind: 'expense',
      amount: 200_000,
    })
  })
})

describe('W1 lexical P1: handoff scaling, debtor and destination', () => {
  const emptyEntities = (partial: Partial<ParsedEntities> = {}): ParsedEntities => ({
    amounts: [],
    dates: [],
    frequencies: [],
    pockets: [],
    categories: [],
    contentTokens: [],
    ...partial,
  })

  test('ambiguous bare amounts scale x1000 like parse candidates', () => {
    const beef = parse('le debo 80 a juan')
    expect(beef.intent).toBe('create_debt')
    expect(beef.handoff?.intent).toBe('create_debt')
    if (beef.handoff?.intent === 'create_debt') {
      expect(beef.handoff.prefill.balance).toBe(80_000)
    }
  })

  test('the debtor after the amount is extracted', () => {
    const result = parse('me debe 100 pedro')
    expect(result.intent).toBe('create_receivable')
    expect(result.handoff?.intent).toBe('create_receivable')
    if (result.handoff?.intent === 'create_receivable') {
      expect(result.handoff.prefill.debtor).toBe('Pedro')
      expect(result.handoff.prefill.amount).toBe(100_000)
    }

    const direct = buildChatHandoff({
      intent: 'create_receivable',
      text: 'me debe 100 pedro',
      entities: emptyEntities({
        amounts: [{ start: 8, end: 11, value: 100, raw: '100', ambiguous: true }],
      }),
      title: 'Debe Pedro',
      confidence: 0.7,
    })
    expect(direct?.intent).toBe('create_receivable')
    if (direct?.intent === 'create_receivable') {
      expect(direct.prefill.debtor).toBe('Pedro')
      expect(direct.prefill.amount).toBe(100_000)
    }
  })

  test('no destination pocket is invented for a generic transfer', () => {
    const generic = buildChatHandoff({
      intent: 'transfer_pockets',
      text: 'pase 200 mil',
      entities: emptyEntities({
        amounts: [{ start: 5, end: 12, value: 200_000, raw: '200 mil', ambiguous: false }],
      }),
      confidence: 0.7,
    })
    expect(generic?.intent).toBe('transfer_pockets')
    if (generic?.intent === 'transfer_pockets') {
      expect(generic.prefill.from).toBe('operating')
      expect(generic.prefill.to).toBeUndefined()
      expect(generic.prefill.amount).toBe(200_000)
    }

    const named = buildChatHandoff({
      intent: 'transfer_pockets',
      text: 'pasa 200 mil a la remunerada',
      entities: emptyEntities({
        amounts: [{ start: 5, end: 12, value: 200_000, raw: '200 mil', ambiguous: false }],
      }),
      confidence: 0.7,
    })
    expect(named?.intent).toBe('transfer_pockets')
    if (named?.intent === 'transfer_pockets') {
      expect(named.prefill.to).toBe('remunerated')
    }
  })
})

describe('W1 lexical P0: doubt markers degrade candidates', () => {
  test('doubt caps the score below execution and forces register', () => {
    for (const text of [
      'tal vez gaste 50k mañana',
      'creo que gasté 45 mil en almuerzo pero no estoy seguro',
      'quizas gasté 50k en uber',
      'capaz gaste 50k en uber',
    ]) {
      const candidate = parse(text).candidates[0]
      expect(candidate).toBeDefined()
      expect(candidate!.score).toBeLessThan(0.55)
      expect(candidate!.registrationMode).toBe('register')
    }
  })

  test('doubt filler is cleaned from the title', () => {
    const almuerzo = parse('creo que gasté 45 mil en almuerzo pero no estoy seguro')
      .candidates[0]
    expect(almuerzo?.draft.title).toBe('Almuerzo')

    const talVez = parse('tal vez gaste 50k mañana').candidates[0]
    expect(talVez?.draft.title ?? '').not.toContain('Tal')
    expect(talVez?.draft.title ?? '').not.toContain('vez')
  })

  test('a doubtful "pero" clause does not split into steps', () => {
    const result = interpret('creo que gasté 45 mil en almuerzo pero no estoy seguro')
    expect(result.steps).toBeUndefined()
    expect(result.candidates[0]?.score).toBeLessThan(0.55)
  })
})
