import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { appendLedgerEntry } from '../../ledger'
import { projectCashFlow } from '../../projection'
import type { FinancialState, MovementRule } from '../../types'
import { type InterpretOptions, interpretChatMessage } from '../interpret'
import { parseChatMessage } from '../parse'
import { buildAnswer, buildSpecComparison } from '../query/engine'
import { parseQueryPeriod } from '../query/period'
import { resolveCandidates } from '../resolve'
import { type DraftCandidate, EXECUTION_SCORE_THRESHOLD } from '../types'

const TODAY = '2026-12-09' // Wednesday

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
  state.liquidityFloor = 0
  state.pockets.forEach((pocket) => {
    pocket.balance = pocket.id === 'operating' ? 3_000_000 : 0
  })
  state.rules = [
    rule({
      id: 'salary',
      title: 'Salario',
      kind: 'income',
      amount: 1_500_000,
      frequency: 'semimonthly',
      semimonthlyDays: [15, 30],
      category: 'Ingresos',
    }),
    rule({ id: 'rent', title: 'Arriendo', amount: 1_200_000, dayOfMonth: 1 }),
  ]
  state.pockets.push({
    id: 'pk-trip',
    name: 'Viaje',
    balance: 500_000,
    rateEA: 0,
    system: false,
    createdAtISO: '2026-01-01',
  })
  state.goals = [
    {
      id: 'goal-trip',
      title: 'Viaje',
      targetAmount: 2_000_000,
      pocketId: 'pk-trip',
      createdAtISO: '2026-01-01',
      status: 'active',
    },
  ]
  state.debts = [
    {
      id: 'debt-card',
      name: 'Tarjeta Nu',
      kind: 'credit_card',
      balance: 900_000,
      monthlyPayment: 100_000,
      annualRateEA: 0.24,
      cutoffDay: 10,
      paymentDay: 20,
      extraPayments: [],
      active: true,
      scheduleStartDateISO: '2026-01-01',
    },
  ]
  return state
}

function interpret(
  text: string,
  state: FinancialState = makeState(),
  extra: Partial<InterpretOptions> = {},
) {
  return interpretChatMessage(text, { state, todayISO: TODAY, ...extra })
}

function parse(text: string) {
  return parseChatMessage(text, { todayISO: TODAY })
}

/** The safe-to-spend metric amount, computed through the classic query. */
function safeAvailable(state: FinancialState): number {
  const answer = interpret('cuanto me queda libre', state).answer
  if (answer?.kind !== 'metric') throw new Error('expected a safe-to-spend metric')
  return answer.amount
}

describe('W2 fix 1: doubt never promotes mark_paid', () => {
  test('a doubtful payment caps below the threshold and stays register-only', () => {
    const parsed = parse('tal vez pague el arriendo')
    expect(parsed.candidates[0]?.score).toBeLessThan(EXECUTION_SCORE_THRESHOLD)

    const result = interpret('tal vez pague el arriendo')
    expect(result.candidates.some((candidate) => candidate.intent === 'mark_paid')).toBe(false)
    expect(result.candidates.length).toBeGreaterThan(0)
    for (const candidate of result.candidates) {
      expect(candidate.score).toBeLessThan(EXECUTION_SCORE_THRESHOLD)
    }
  })

  test('resolveCandidates refuses promotion below the threshold (direct callers)', () => {
    const state = makeState()
    const doubtful: DraftCandidate = {
      id: 'c1',
      intent: 'create_movement',
      label: 'Arriendo',
      score: EXECUTION_SCORE_THRESHOLD - 0.05,
      missing: [],
      draft: {
        kind: 'expense',
        title: 'Arriendo',
        frequency: 'once',
        startDateISO: TODAY,
        pocketId: 'operating',
        provenance: { kind: 'explicit' },
        ambiguousAmount: false,
      },
    }
    const refused = resolveCandidates([doubtful], { state, todayISO: TODAY })
    expect(refused.some((candidate) => candidate.intent === 'mark_paid')).toBe(false)

    const sure = resolveCandidates([{ ...doubtful, score: 0.9 }], { state, todayISO: TODAY })
    expect(sure.some((candidate) => candidate.intent === 'mark_paid')).toBe(true)
  })
})

describe('W2 fix 2: installment counts never become the amount', () => {
  test('"3 cuotas de 100 de la tarjeta" reads the post-count amount', () => {
    const result = parse('3 cuotas de 100 de la tarjeta')
    expect(result.intent).toBe('create_debt')
    if (result.handoff?.intent !== 'create_debt') throw new Error('expected a debt handoff')
    expect(result.handoff.prefill.monthlyPayment).toBe(100_000)
    expect(result.handoff.prefill.balance).toBe(300_000)
  })

  test('"3 cuotas de 100k cada una" tolerates the "cada una" suffix', () => {
    const result = parse('3 cuotas de 100k cada una de la tarjeta')
    if (result.handoff?.intent !== 'create_debt') throw new Error('expected a debt handoff')
    expect(result.handoff.prefill.monthlyPayment).toBe(100_000)
    expect(result.handoff.prefill.balance).toBe(300_000)
  })

  test('"3 cuotas de 100k c/u" tolerates the "c/u" suffix on the raw unit', () => {
    const result = parse('3 cuotas de 100k c/u de la tarjeta')
    if (result.handoff?.intent !== 'create_debt') throw new Error('expected a debt handoff')
    expect(result.handoff.prefill.monthlyPayment).toBe(100_000)
    expect(result.handoff.prefill.balance).toBe(300_000)
  })

  test('"3 cuotas de 100k" keeps working', () => {
    const result = parse('3 cuotas de 100k de la tarjeta')
    if (result.handoff?.intent !== 'create_debt') throw new Error('expected a debt handoff')
    expect(result.handoff.prefill.monthlyPayment).toBe(100_000)
    expect(result.handoff.prefill.balance).toBe(300_000)
  })
})

describe('W2 fix 3: shared parses and step dedupe', () => {
  test('explicitly repeated movements keep both steps', () => {
    const result = interpret('gaste 20 mil en almuerzo y gaste 20 mil en almuerzo')
    expect(result.steps).toHaveLength(2)
    expect(result.steps?.map((step) => step.candidates[0]?.draft.amount)).toEqual([20_000, 20_000])
    expect(result.candidates.map((candidate) => candidate.draft.amount)).toEqual([20_000, 20_000])
  })

  test('a handoff reaffirmed in another clause collapses to one', () => {
    const result = interpret('me prestaron 500k y le debo 500k al banco')
    expect(result.steps).toHaveLength(2)
    const withHandoff = result.steps!.filter((step) => step.parsed.handoff !== undefined)
    expect(withHandoff).toHaveLength(1)
    expect(result.steps?.[0]?.parsed.handoff?.label).toContain('500')
  })

  test('identical clauses do not share (and lose) one parsed result', () => {
    const result = interpret('le debo 500k al banco y le debo 500k al banco')
    expect(result.steps).toHaveLength(2)
    expect(result.steps?.[0]?.parsed).not.toBe(result.steps?.[1]?.parsed)
    expect(result.steps?.[0]?.parsed.handoff).toBeDefined()
    expect(result.steps?.[1]?.parsed.handoff).toBeUndefined()
  })
})

describe('W2 fix 4: weekend before Saturday means the past weekend', () => {
  test('colloquial projections distinguish finde and finde mes', () => {
    for (const text of ['llegó a finde?', 'llego al finde', '¿me alcanza hasta el finde?']) {
      const result = interpret(text)
      expect(result.parsed.intent).toBe('query_projection')
      expect(result.query?.period).toMatchObject({ id: 'weekend', endISO: '2026-12-13' })
      expect(result.answer).toBeDefined()
      expect(result.candidates).toEqual([])
    }
    for (const text of ['llegó a finde mes?', 'llego al finde de mes']) {
      expect(interpret(text).query?.period).toMatchObject({
        id: 'this_month',
        endISO: '2026-12-31',
      })
    }
    expect(interpret('¿cuánto gasté el finde?').query?.period?.id).toBe('last_weekend')
    expect(interpret('¿qué pagos vienen el finde?').query?.period?.id).toBe('weekend')
    expect(interpret('me llegó 50000 el finde').parsed.intent).toBe('create_movement')
  })

  test('relative projection horizons take precedence over the default month', () => {
    for (const text of [
      '¿cómo voy dentro de 2 meses?',
      'cómo estoy dentro de dos meses?',
      'cuánto me queda en dos meses',
    ]) {
      const query = interpret(text).query
      expect(query).toMatchObject({ kind: 'projection', horizonDays: 60 })
      expect(query?.period).toBeUndefined()
    }
    expect(interpret('¿me aguanta la plata dos semanas?').query?.horizonDays).toBe(14)
    expect(interpret('¿tengo pa sobrevivir una quincena?').query?.horizonDays).toBe(15)
    expect(interpret('¿cómo voy dentro de 500 días?').query?.horizonDays).toBeUndefined()
  })

  test('current/past directions resolve to the previous Sat–Sun', () => {
    for (const direction of ['current', 'past'] as const) {
      const period = parseQueryPeriod('cuanto gaste el fin de semana', TODAY, direction, false)
      expect(period?.id).toBe('last_weekend')
      expect(period?.startISO).toBe('2026-12-05')
      expect(period?.endISO).toBe('2026-12-06')
      expect(period?.direction).toBe('past')
    }
  })

  test('only an explicit future direction returns the coming weekend', () => {
    const period = parseQueryPeriod('que pagos vienen el fin de semana', TODAY, 'future', false)
    expect(period?.id).toBe('weekend')
    expect(period?.startISO).toBe('2026-12-12')
    expect(period?.endISO).toBe('2026-12-13')
    expect(period?.direction).toBe('future')
  })

  test('a spending query over the weekend carries the past period', () => {
    const result = interpret('cuanto gaste el fin de semana')
    expect(result.query?.period?.id).toBe('last_weekend')
    expect(result.query?.period?.startISO).toBe('2026-12-05')
  })
})

describe('W2 fix 5: a "total" clause with its own verb is a real movement', () => {
  test('"total gaste … y …" splits into both movements', () => {
    const result = interpret('total gaste 50 mil en almuerzo y 30 mil en uber')
    expect(result.steps).toHaveLength(2)
    expect(result.steps?.map((step) => step.candidates[0]?.draft.amount)).toEqual([50_000, 30_000])
  })

  test('a bare summary tail is still dropped', () => {
    const result = interpret('gaste 50 mil en uber y 30 mil en taxi, en total 80k')
    expect(result.steps).toHaveLength(2)
    expect(result.steps?.map((step) => step.candidates[0]?.draft.amount)).toEqual([50_000, 30_000])
  })
})

describe('W2 copilot: quincena briefing', () => {
  test('briefing phrases answer with the safe-to-spend metric', () => {
    const state = makeState()
    const expected = safeAvailable(state)
    for (const text of [
      'como voy esta quincena',
      'resumen de la quincena',
      'briefing',
      'como voy este mes',
    ]) {
      const result = interpret(text, state)
      expect(result.query?.kind).toBe('briefing')
      expect(result.candidates).toEqual([])
      const answer = result.answer
      if (answer?.kind !== 'metric') throw new Error(`expected a metric for: ${text}`)
      const month = text === 'como voy este mes'
      expect(answer.overline).toBe(month ? 'Resumen del mes' : 'Resumen de quincena')
      expect(answer.title).toBe(month ? 'Cómo vas este mes' : 'Cómo vas esta quincena')
      expect(answer.amount).toBe(expected)
      expect(answer.secondary?.label).toBe('Por día')
      expect(answer.secondary?.caption).toMatch(/Faltan \d+ días al próximo pago/)
      expect(answer.caption).toMatch(/Vas (bien|justo|corto)/)
      expect(answer.caption).toContain('antes del corte')
    }
  })

  test('a bare "como voy" keeps the projection answer', () => {
    const result = interpret('como voy')
    expect(result.query?.kind).toBe('projection')
    expect(result.answer?.kind).toBe('projection')
  })
})

describe('W2 copilot: what-if simulation', () => {
  test('a hypothetical expense subtracts from the available money, never confirming', () => {
    const state = makeState()
    const available = safeAvailable(state)
    const result = interpret('si gasto 200 mil mas en comida cuanto me queda libre', state)
    expect(result.query?.kind).toBe('what_if')
    expect(result.candidates).toEqual([])
    const answer = result.answer
    if (answer?.kind !== 'metric') throw new Error('expected a metric')
    expect(answer.amount).toBe(available - 200_000)
    expect(answer.caption).toContain('quedar')
  })

  test('paying a card simulates the debt plan (months and interest saved)', () => {
    const state = makeState()
    const available = safeAvailable(state)
    const result = interpret('y si pago 300k a la tarjeta', state)
    expect(result.query?.kind).toBe('what_if')
    expect(result.candidates).toEqual([])
    const answer = result.answer
    if (answer?.kind !== 'metric') throw new Error('expected a metric')
    expect(answer.amount).toBe(available - 300_000)
    expect(answer.caption).toContain('Tarjeta Nu')
    expect(answer.caption).toContain('meses')
    expect(answer.secondary?.label).toBe('Interés ahorrado')
    expect(answer.secondary?.amount).toBeGreaterThan(0)
  })

  test('"me alcanza si pago…" is a what-if too', () => {
    const state = makeState()
    const available = safeAvailable(state)
    const result = interpret('me alcanza si pago 120k de internet', state)
    expect(result.query?.kind).toBe('what_if')
    expect(result.candidates).toEqual([])
    expect(result.answer?.kind).toBe('metric')
    if (result.answer?.kind === 'metric') {
      expect(result.answer.amount).toBe(available - 120_000)
    }
  })

  test('buildAnswer simulates from a hand-built spec (both amount spellings)', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 60 })
    const available = safeAvailable(state)
    for (const spec of [
      { kind: 'what_if' as const, whatIfAmount: 50_000 },
      { kind: 'what_if' as const, hypotheticalAmount: 50_000 },
    ]) {
      const answer = buildAnswer(spec, state, TODAY, projection)
      if (answer.kind !== 'metric') throw new Error('expected a metric')
      expect(answer.amount).toBe(available - 50_000)
    }
  })
})

describe('W2 copilot: goals, payroll and budgets', () => {
  test('goal queries report progress and how much is missing', () => {
    for (const text of ['como va mi meta', 'cuanto me falta para la meta']) {
      const result = interpret(text)
      expect(result.query?.kind).toBe('goals')
      const answer = result.answer
      if (answer?.kind !== 'metric') throw new Error(`expected a metric for: ${text}`)
      expect(answer.amount).toBe(1_500_000)
      expect(answer.caption).toContain('25%')
      expect(answer.secondary).toMatchObject({ label: 'Ahorrado', amount: 500_000 })
    }
  })

  test('without goals the answer asks to create one', () => {
    const state = makeState()
    state.goals = []
    const result = interpret('como va mi meta', state)
    expect(result.answer?.kind).toBe('clarify')
  })

  test('payroll queries estimate the next prima (June/December)', () => {
    for (const text of ['cuando me llega la prima', 'cuanto me llega de prima', 'prestaciones']) {
      const result = interpret(text)
      expect(result.query?.kind).toBe('payroll')
      const answer = result.answer
      if (answer?.kind !== 'metric') throw new Error(`expected a metric for: ${text}`)
      expect(answer.overline).toBe('Prestaciones')
      expect(answer.amount).toBeGreaterThan(0)
      expect(answer.caption.toLowerCase()).toContain('diciembre')
      expect(answer.caption).toContain('20 Dic')
    }
  })

  test('without a salary the payroll answer clarifies instead of inventing', () => {
    const state = makeState()
    state.rules = state.rules.filter((item) => item.id !== 'salary')
    state.payroll = undefined
    const result = interpret('cuando me llega la prima', state)
    expect(result.answer?.kind).toBe('clarify')
  })

  test('budget queries read the envelope for the asked category', () => {
    let state = makeState()
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-02',
      recordedDateISO: '2026-12-02',
      amount: -80_000,
      pocketDeltas: { operating: -80_000 },
      title: 'Almuerzo',
      category: 'Comida',
    })
    const budgets = [{ category: 'Comida', monthlyLimit: 500_000 }]
    const result = interpret('como va mi presupuesto de comida', state, { budgets })
    expect(result.query?.kind).toBe('budgets')
    const answer = result.answer
    if (answer?.kind !== 'metric') throw new Error('expected a metric')
    expect(answer.amount).toBe(420_000)
    expect(answer.secondary).toMatchObject({ label: 'Gastado', amount: 80_000 })

    // buildAnswer accepts budgets as an options object or a bare array.
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })
    const spec = { kind: 'budgets' as const, category: 'Comida' }
    const viaOptions = buildAnswer(spec, state, TODAY, projection, { budgets })
    const viaArray = buildAnswer(spec, state, TODAY, projection, budgets)
    expect(viaOptions.kind).toBe('metric')
    expect(viaArray.kind).toBe('metric')
    if (viaOptions.kind === 'metric' && viaArray.kind === 'metric') {
      expect(viaOptions.amount).toBe(420_000)
      expect(viaArray.amount).toBe(420_000)
    }
  })

  test('without budgets configured the answer clarifies', () => {
    const result = interpret('como va mi presupuesto de comida')
    expect(result.query?.kind).toBe('budgets')
    expect(result.answer?.kind).toBe('clarify')
  })
})

describe('Review final polish: handoff dedupe keeps differently named debts', () => {
  test('"debo 500 mil de la tarjeta y debo 500 mil al banco" keeps both handoffs', () => {
    const result = interpret('debo 500 mil de la tarjeta y debo 500 mil al banco')
    expect(result.steps).toHaveLength(2)
    const names = result.steps?.map((step) =>
      step.parsed.handoff?.intent === 'create_debt' ? step.parsed.handoff.prefill.name : undefined,
    )
    expect(names).toEqual(['Tarjeta', 'Banco'])
    expect(
      result.steps?.every(
        (step) =>
          step.parsed.handoff?.intent === 'create_debt' &&
          step.parsed.handoff.prefill.balance === 500_000,
      ),
    ).toBe(true)
  })

  test('receivables for different debtors at the same amount both survive', () => {
    const result = interpret('me debe Laura 500 mil y me debe Pedro 500 mil')
    expect(result.steps).toHaveLength(2)
    const debtors = result.steps?.map((step) =>
      step.parsed.handoff?.intent === 'create_receivable'
        ? step.parsed.handoff.prefill.debtor
        : undefined,
    )
    expect(debtors).toEqual(['Laura', 'Pedro'])
  })

  test('transfers in opposite directions at the same amount both survive', () => {
    const result = interpret(
      'pase 100 mil a la remunerada y pase 100 mil de la remunerada a la operativa',
    )
    const directions = result.steps?.map((step) => {
      const prefill = step.parsed.handoff?.prefill as { from?: string; to?: string } | undefined
      return prefill === undefined ? undefined : prefill.from + '>' + prefill.to
    })
    expect(directions).toEqual(['operating>remunerated', 'remunerated>operating'])
  })
})

describe('Review final polish: affirmative sí registers, conditional si simulates', () => {
  test('"sí, gasté…" and "sí gasté…" register an expense', () => {
    for (const text of ['sí, gasté 20 mil en almuerzo', 'sí gasté 20 mil en almuerzo']) {
      const result = interpret(text)
      expect(result.query?.kind).not.toBe('what_if')
      expect(result.candidates.length).toBeGreaterThan(0)
      expect(result.candidates[0]?.draft.amount).toBe(20_000)
      expect(result.candidates[0]?.draft.kind).toBe('expense')
    }
  })

  test('"si gasto… cuanto me queda libre" stays a what-if with no candidates', () => {
    const result = interpret('si gasto 200 mil mas en comida cuanto me queda libre')
    expect(result.query?.kind).toBe('what_if')
    expect(result.candidates).toEqual([])
  })
})

describe('Review final polish: bare nouns never return a dead null query', () => {
  test('"comida" answers the expense movements of that category', () => {
    let state = makeState()
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-02',
      recordedDateISO: '2026-12-02',
      amount: -80_000,
      pocketDeltas: { operating: -80_000 },
      title: 'Almuerzo',
      category: 'Comida',
    })
    const result = interpret('comida', state)
    expect(result.query?.kind).toBe('movements')
    expect(result.query?.category).toBe('Comida')
    expect(result.query?.movementKind).toBe('expense')
    expect(result.answer?.kind).toBe('metric')
    if (result.answer?.kind === 'metric') expect(result.answer.amount).toBe(80_000)
  })

  test('"transporte", "meta" and "bolsillos" yield a spec and an answer', () => {
    const transporte = interpret('transporte')
    expect(transporte.query?.kind).toBe('movements')
    expect(transporte.query?.category).toBe('Transporte')
    expect(transporte.answer).toBeDefined()

    const meta = interpret('meta')
    expect(meta.query?.kind).toBe('goals')
    expect(meta.answer?.kind).toBe('metric')

    const bolsillos = interpret('bolsillos')
    expect(bolsillos.query?.kind).toBe('balance')
    expect(bolsillos.answer?.kind).toBe('metric')
  })
})

describe('Review final polish: a clarify side wins over a fabricated comparison', () => {
  test('"cuanto fue en movimientos este mes vs el mes pasado" clarifies gastos o ingresos', () => {
    const result = interpret('cuanto fue en movimientos este mes vs el mes pasado')
    expect(result.answer?.kind).toBe('clarify')
    if (result.answer?.kind === 'clarify') {
      expect(result.answer.title).toContain('Gastos o ingresos')
    }
  })

  test('buildSpecComparison returns the clarify instead of 0 vs 0', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 60 })
    const answer = buildSpecComparison(
      {
        kind: 'movements',
        period: {
          id: 'this_month',
          startISO: '2026-12-01',
          endISO: '2026-12-09',
          label: 'Este mes',
          direction: 'current',
        },
      },
      {
        kind: 'movements',
        period: {
          id: 'last_month',
          startISO: '2026-11-01',
          endISO: '2026-11-30',
          label: 'Mes pasado',
          direction: 'past',
        },
      },
      state,
      TODAY,
      projection,
    )
    expect(answer?.kind).toBe('clarify')
  })
})

describe('Review final polish: named-debt what-if uses a plan restricted to that debt', () => {
  test('paying the tarjeta does not borrow the avalanche savings of the banco', () => {
    const state = makeState()
    state.debts.push({
      id: 'debt-bank',
      name: 'Banco Popular',
      kind: 'loan',
      balance: 2_000_000,
      monthlyPayment: 150_000,
      annualRateEA: 0.32,
      cutoffDay: 15,
      paymentDay: 25,
      extraPayments: [],
      active: true,
      scheduleStartDateISO: '2026-01-01',
    })
    const result = interpret('y si pago 300k a la tarjeta', state)
    expect(result.query?.kind).toBe('what_if')
    const answer = result.answer
    if (answer?.kind !== 'metric') throw new Error('expected a metric')
    expect(answer.caption).toContain('Tarjeta Nu')
    expect(answer.caption).toContain('terminarías en 3 meses')
    expect(answer.secondary?.amount).toBe(63_362)

    // Without a named debt the global plan honestly names its own target.
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 60 })
    const unnamed = buildAnswer(
      { kind: 'what_if', whatIfAmount: 300_000, whatIfMode: 'debt_payment' },
      state,
      TODAY,
      projection,
    )
    if (unnamed.kind !== 'metric') throw new Error('expected a metric')
    expect(unnamed.caption).toContain('Banco Popular')
    expect(unnamed.secondary?.amount).toBe(279_929)
  })
})

describe('Review final polish: goal match is partial and a miss clarifies with existing goals', () => {
  test('a partial category matches the goal title case-insensitively', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 60 })
    const answer = buildAnswer({ kind: 'goals', category: 'via' }, state, TODAY, projection)
    expect(answer.kind).toBe('metric')
    if (answer.kind === 'metric') expect(answer.title).toBe('Viaje')
  })

  test('a nonexistent goal clarifies listing the existing goals', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 60 })
    const answer = buildAnswer({ kind: 'goals', category: 'Carro' }, state, TODAY, projection)
    expect(answer.kind).toBe('clarify')
    if (answer.kind === 'clarify') {
      expect(answer.body).toContain('Viaje')
      expect(answer.suggestions.map((suggestion) => suggestion.label)).toEqual(['Viaje'])
    }

    const fromText = interpret('como va mi meta de carro', state)
    expect(fromText.answer?.kind).toBe('clarify')
    if (fromText.answer?.kind === 'clarify') {
      expect(fromText.answer.body).toContain('Viaje')
    }
  })

  test('a generic meta ask still falls back to the first goal', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 60 })
    const answer = buildAnswer({ kind: 'goals', category: 'Meta' }, state, TODAY, projection)
    expect(answer.kind).toBe('metric')
    if (answer.kind === 'metric') expect(answer.title).toBe('Viaje')
  })
})
