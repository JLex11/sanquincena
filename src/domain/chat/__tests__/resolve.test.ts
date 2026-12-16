import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { registerOccurrencePartialPayment, setOccurrencePaid } from '../../occurrencePayment'
import { ruleOccurrenceEventFor } from '../../ruleOccurrence'
import type { FinancialState, MovementRule } from '../../types'
import { parseChatMessage } from '../parse'
import { findNearestOccurrence, resolveCandidates } from '../resolve'
import type { DraftCandidate, MovementDraft } from '../types'
import { EXECUTION_SCORE_THRESHOLD } from '../types'

function makeState(todayISO = '2026-12-04'): FinancialState {
  const state = createEmptyFinancialState(todayISO)
  state.initialized = true
  return state
}

function rule(overrides: Partial<MovementRule> = {}): MovementRule {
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
    ...overrides,
  }
}

function draft(overrides: Partial<MovementDraft> = {}): MovementDraft {
  return {
    kind: 'expense',
    frequency: 'once',
    pocketId: 'operating',
    startDateISO: '2026-12-04',
    provenance: {},
    ambiguousAmount: false,
    ...overrides,
  }
}

function candidate(overrides: Partial<DraftCandidate> & { draft: MovementDraft }): DraftCandidate {
  return {
    id: 'c1',
    intent: 'create_movement',
    label: 'candidata',
    score: 0.8,
    missing: [],
    ...overrides,
  }
}

describe('resolveCandidates', () => {
  function resolve(text: string, state: FinancialState) {
    const todayISO = '2026-12-04'
    const parsed = parseChatMessage(text, { todayISO, pockets: state.pockets })
    return resolveCandidates(parsed.candidates, { state, todayISO })
  }

  test('a named payment source survives matching without rewriting the custom category', () => {
    const state = makeState()
    state.rules = [rule({ category: 'Casa' })]
    state.pockets.push({
      id: 'reserve',
      name: 'Reserva',
      balance: 4200000,
      rateEA: 0,
      createdAtISO: '2026-01-01',
    })
    const paid = resolve('pagué el arriendo desde Reserva', state)[0]
    expect(paid).toMatchObject({
      intent: 'mark_paid',
      draft: {
        pocketId: 'reserve',
        category: 'Casa',
        provenance: { pocket: 'explicit', category: 'matched_rule' },
      },
    })
    expect(state.rules[0]?.pocketId).toBe('operating')
    const unknown = resolve('pagué el arriendo desde Falsa', state)[0]!
    expect(unknown.score).toBeLessThan(EXECUTION_SCORE_THRESHOLD)
    expect(unknown.missing).toContain('pocket')
  })

  test('a linked vehicle bill previews its dedicated pocket', () => {
    const state = makeState()
    state.rules = [rule()]
    state.goals = [
      {
        id: 'g',
        title: 'Meta',
        targetAmount: 1200000,
        createdAtISO: '2026-01-01',
        status: 'active',
        vehicleRuleId: 'rent',
        pocketId: 'remunerated',
      },
    ]
    expect(resolve('pagué el arriendo', state)[0]?.draft.pocketId).toBe('remunerated')
  })

  test('a payment uses the adjusted amount and then only the unpaid part', () => {
    const state = makeState()
    state.rules = [rule()]
    const key = 'rent:2026-12-01'
    state.exceptions[key] = {
      key,
      ruleId: 'rent',
      originalDateISO: '2026-12-01',
      overrideAmount: 900000,
    }
    expect(resolve('pagué el arriendo', state)[0]?.draft.amount).toBe(900000)
    const result = registerOccurrencePartialPayment(
      state,
      key,
      ruleOccurrenceEventFor(state, key)!,
      { amount: 100000, dateISO: '2026-12-02', remainingDateISO: '2026-12-03' },
    )
    if (!result.ok) throw Error(result.error)
    expect(resolve('pagué el arriendo ayer', result.state)[0]).toMatchObject({
      intent: 'mark_paid',
      occurrenceDateISO: '2026-12-03',
      draft: { amount: 800000, startDateISO: '2026-12-03' },
    })
    expect(
      resolve('pagué 900000 de arriendo', result.state).some((c) => c.intent === 'mark_paid'),
    ).toBe(false)
  })

  test('a recurring payment recorded yesterday is a possible duplicate by effective date', () => {
    const state = makeState()
    state.rules = [rule()]
    const key = 'rent:2026-12-01'
    const paid = setOccurrencePaid(
      state,
      key,
      true,
      ruleOccurrenceEventFor(state, key)!,
      true,
      '2026-12-03',
    )
    const results = resolve('pagué el arriendo ayer 1200000', paid)
    expect(results.some((c) => c.intent === 'mark_paid')).toBe(false)
    expect(results.find((item) => item.intent === 'create_movement')?.warning).toContain(
      'Ya existe',
    )
  })

  test('promotes mark as paid when the text matches an existing rule', () => {
    const state = makeState()
    state.rules = [rule()]
    const result = resolveCandidates(
      [
        candidate({
          draft: draft({ title: 'arriendo', provenance: { kind: 'explicit' } }),
        }),
      ],
      {
        state,
        todayISO: '2026-12-04',
      },
    )

    const paid = result.find((item) => item.intent === 'mark_paid')
    expect(paid).toBeDefined()
    expect(
      paid?.intent === 'mark_paid' && {
        ruleId: paid.ruleId,
        date: paid.occurrenceDateISO,
        key: paid.occurrenceKey,
      },
    ).toEqual({
      ruleId: 'rent',
      date: '2026-12-01',
      key: 'rent:2026-12-01',
    })
    expect(paid?.label).toContain('Marcar pagado')
    expect(result[0]?.intent).toBe('mark_paid')
  })

  test('prefers a recent past occurrence over a close future one', () => {
    const state = makeState('2026-01-31')
    const rent = rule({ startDateISO: '2026-01-01' })
    expect(findNearestOccurrence(rent, state, '2026-01-31')).toEqual({
      key: 'rent:2026-01-01',
      dateISO: '2026-01-01',
    })
  })

  test('uses the next occurrence once the current one is paid', () => {
    const state = makeState('2026-12-25')
    state.rules = [rule()]
    state.paidOccurrenceKeys['rent:2026-12-01'] = true
    expect(findNearestOccurrence(state.rules[0]!, state, '2026-12-25')).toEqual({
      key: 'rent:2027-01-01',
      dateISO: '2027-01-01',
    })
  })

  test('finds the nearest weekly and biweekly occurrences', () => {
    const weekly = rule({
      frequency: 'weekly',
      startDateISO: '2026-11-02',
      dayOfMonth: undefined,
    })
    const biweekly = rule({
      frequency: 'biweekly',
      startDateISO: '2026-11-02',
      dayOfMonth: undefined,
    })
    const state = makeState('2026-12-04')

    expect(findNearestOccurrence(weekly, state, '2026-12-04')).toEqual({
      key: 'rent:2026-11-30',
      dateISO: '2026-11-30',
    })
    expect(findNearestOccurrence(biweekly, state, '2026-12-04')).toEqual({
      key: 'rent:2026-11-30',
      dateISO: '2026-11-30',
    })
  })

  test('does not promote a rule of another kind or an unrelated title', () => {
    const state = makeState()
    state.rules = [rule()]
    const income = resolveCandidates(
      [candidate({ draft: draft({ title: 'arriendo', kind: 'income' }) })],
      { state, todayISO: '2026-12-04' },
    )
    expect(income.some((item) => item.intent === 'mark_paid')).toBe(false)

    const unrelated = resolveCandidates([candidate({ draft: draft({ title: 'netflix' }) })], {
      state,
      todayISO: '2026-12-04',
    })
    expect(unrelated.some((item) => item.intent === 'mark_paid')).toBe(false)
  })

  test('infers the category from an existing rule with the same title', () => {
    const state = makeState()
    state.rules = [
      rule({ id: 'cafe', title: 'Cafe', amount: 5000, frequency: 'once', category: 'Comida' }),
    ]
    const result = resolveCandidates([candidate({ draft: draft({ title: 'Cafe' }) })], {
      state,
      todayISO: '2026-12-04',
    })
    const created = result.find((item) => item.intent === 'create_movement')
    expect(created?.draft.category).toBe('Comida')
  })

  test('warns about an exact duplicate and lowers its score', () => {
    const state = makeState()
    state.rules = [
      rule({
        id: 'cafe',
        title: 'Cafe',
        amount: 5000,
        frequency: 'once',
        startDateISO: '2026-12-04',
        category: 'Comida',
      }),
    ]
    const result = resolveCandidates(
      [candidate({ draft: draft({ title: 'Cafe', amount: 5000, category: 'Comida' }) })],
      { state, todayISO: '2026-12-04' },
    )
    const created = result.find((item) => item.intent === 'create_movement')
    expect(created?.warning).toContain('Ya existe')
    expect(created?.score).toBeCloseTo(0.65)
  })

  test('flags a duplicate recurring rule even when startDateISO differs', () => {
    const state = makeState('2026-12-05')
    state.rules = [
      rule({
        id: 'internet',
        title: 'Internet',
        amount: 90_000,
        frequency: 'monthly',
        startDateISO: '2026-12-10',
        dayOfMonth: 10,
        category: 'Servicios',
      }),
    ]
    const result = resolveCandidates(
      [
        candidate({
          draft: draft({
            title: 'Internet',
            amount: 90_000,
            frequency: 'monthly',
            startDateISO: '2026-12-05',
            dayOfMonth: 5,
            category: 'Servicios',
          }),
        }),
      ],
      { state, todayISO: '2026-12-05' },
    )
    const created = result.find((item) => item.intent === 'create_movement')
    expect(created?.warning).toContain('Ya existe una regla recurrente')
    expect(created?.score).toBeCloseTo(0.65)
  })

  test('resolves a semiannual occurrence inside the future window', () => {
    const state = makeState('2026-06-25')
    const semiannual = rule({
      id: 'insurance',
      title: 'Seguro',
      frequency: 'semiannual',
      startDateISO: '2026-01-01',
      dayOfMonth: 1,
      semiannualMonths: [1, 7],
    })
    state.rules = [semiannual]
    expect(findNearestOccurrence(semiannual, state, '2026-06-25')).toEqual({
      key: 'insurance:2026-07-01',
      dateISO: '2026-07-01',
    })
  })

  test('does not promote a rule when the explicit amount differs', () => {
    const state = makeState()
    state.rules = [
      rule({
        id: 'internet',
        title: 'Servicios e internet',
        amount: 380_000,
        frequency: 'monthly',
        startDateISO: '2026-01-12',
        dayOfMonth: 12,
        category: 'Servicios',
      }),
    ]
    const result = resolveCandidates(
      [candidate({ draft: draft({ title: 'Internet', amount: 120_000, category: 'Servicios' }) })],
      { state, todayISO: '2026-12-04' },
    )
    expect(result.some((item) => item.intent === 'mark_paid')).toBe(false)
  })

  test('promotes a matching rule without an explicit amount', () => {
    const state = makeState()
    state.rules = [
      rule({
        id: 'internet',
        title: 'Servicios e internet',
        amount: 380_000,
        frequency: 'monthly',
        startDateISO: '2026-01-12',
        dayOfMonth: 12,
        category: 'Servicios',
      }),
    ]
    // An explicit payment verb (provenance kind) promotes even without amount.
    const result = resolveCandidates(
      [candidate({ draft: draft({ title: 'internet', provenance: { kind: 'explicit' } }) })],
      {
        state,
        todayISO: '2026-12-04',
      },
    )
    expect(result.filter((item) => item.intent === 'mark_paid')).toHaveLength(1)
  })

  test('deduplicates promoted candidates that point to the same occurrence', () => {
    const state = makeState()
    state.rules = [rule()]
    const result = resolveCandidates(
      [
        candidate({
          id: 'a',
          draft: draft({ title: 'arriendo', frequency: 'once', provenance: { kind: 'explicit' } }),
        }),
        candidate({
          id: 'b',
          draft: draft({
            title: 'arriendo',
            frequency: 'monthly',
            provenance: { kind: 'explicit' },
          }),
        }),
      ],
      { state, todayISO: '2026-12-04' },
    )
    expect(result.filter((item) => item.intent === 'mark_paid')).toHaveLength(1)
  })

  test('returns only create candidates when nothing matches', () => {
    const result = resolveCandidates([candidate({ draft: draft({ title: 'Almuerzo' }) })], {
      state: makeState(),
      todayISO: '2026-12-04',
    })
    expect(result).toHaveLength(1)
    expect(result[0]?.intent).toBe('create_movement')
  })
})
