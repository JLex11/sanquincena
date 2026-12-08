import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import type { FinancialState, LedgerEntry, MovementRule } from '../../types'
import { detectRecurrencePatterns } from '../detect'

interface EntryInput {
  id?: string
  dateISO: string
  amount: number
  kind?: LedgerEntry['kind']
  title?: string
  category?: string
  operatingDelta?: number
  remuneratedDelta?: number
  sourceId?: string
  reversesId?: string
}

function entry(input: EntryInput): LedgerEntry {
  const kind = input.kind ?? 'rule_payment'
  const resulting = input.operatingDelta ?? input.amount
  const entryValue: LedgerEntry = {
    id: input.id ?? `le-${input.dateISO}`,
    kind,
    effectiveDateISO: input.dateISO,
    recordedDateISO: input.dateISO,
    amount: input.amount,
    pocketDeltas: {
      operating: resulting,
      ...(input.remuneratedDelta ? { remunerated: input.remuneratedDelta } : {}),
    },
    cashAffected: true,
    title: input.title ?? 'Arriendo',
    category: input.category ?? 'Vivienda',
  }
  if (input.sourceId !== undefined) entryValue.sourceId = input.sourceId
  if (input.reversesId !== undefined) entryValue.reversesId = input.reversesId
  return entryValue
}

function series(dates: readonly string[], amount: number, overrides: Partial<EntryInput> = {}) {
  return dates.map((dateISO, index) =>
    entry({ id: `le-${index + 1}`, dateISO, amount, ...overrides }),
  )
}

function seriesWithAmounts(dates: readonly string[], amounts: readonly number[]) {
  return dates.map((dateISO, index) =>
    entry({ id: `le-${index + 1}`, dateISO, amount: amounts[index]! }),
  )
}

function stateWith(entries: readonly LedgerEntry[], todayISO = '2026-03-10'): FinancialState {
  const state = createEmptyFinancialState(todayISO)
  state.ledger = [...entries]
  return state
}

function rule(overrides: Partial<MovementRule> = {}): MovementRule {
  return {
    id: 'rent',
    title: 'Arriendo',
    kind: 'expense',
    amount: 1_200_000,
    frequency: 'monthly',
    startDateISO: '2026-01-05',
    dayOfMonth: 5,
    pocketId: 'operating',
    category: 'Vivienda',
    active: true,
    ...overrides,
  }
}

describe('detectRecurrencePatterns', () => {
  test('detects a stable monthly series with evidence and next expected date', () => {
    const state = stateWith(series(['2026-01-05', '2026-02-05', '2026-03-05'], -1_200_000))

    const patterns = detectRecurrencePatterns(state, '2026-03-10')

    expect(patterns).toHaveLength(1)
    const pattern = patterns[0]!
    expect(pattern.cadence).toBe('monthly')
    expect(pattern.kind).toBe('expense')
    expect(pattern.title).toBe('Arriendo')
    expect(pattern.category).toBe('Vivienda')
    expect(pattern.pocketId).toBe('operating')
    expect(pattern.amount).toBe(1_200_000)
    expect(pattern.amountMin).toBe(1_200_000)
    expect(pattern.amountMax).toBe(1_200_000)
    expect(pattern.nextExpectedISO).toBe('2026-04-05')
    expect(pattern.confidence).toBeGreaterThanOrEqual(0.7)
    expect(pattern.evidence).toMatchObject({
      count: 3,
      firstDateISO: '2026-01-05',
      lastDateISO: '2026-03-05',
      amountStability: 1,
      regularity: 1,
      coverage: 1,
    })
    expect(pattern.occurrences.map((occurrence) => occurrence.dateISO)).toEqual([
      '2026-01-05',
      '2026-02-05',
      '2026-03-05',
    ])
    expect(pattern.coveredByRuleId).toBeUndefined()
  })

  test('detects a weekly series and rolls the next date to the following week', () => {
    const state = stateWith(
      series(['2026-01-05', '2026-01-12', '2026-01-19', '2026-01-26'], -45_000, {
        title: 'Netflix',
        category: 'Ocio',
      }),
    )

    const patterns = detectRecurrencePatterns(state, '2026-01-28')

    expect(patterns).toHaveLength(1)
    expect(patterns[0]!.cadence).toBe('weekly')
    expect(patterns[0]!.nextExpectedISO).toBe('2026-02-02')
    expect(patterns[0]!.evidence.count).toBe(4)
    expect(patterns[0]!.confidence).toBeGreaterThanOrEqual(0.7)
  })

  test('detects a biweekly series from 14-day gaps', () => {
    const state = stateWith(
      series(['2026-01-05', '2026-01-19', '2026-02-02'], -520_000, {
        title: 'Salario',
        category: 'Ingresos',
        amount: 520_000,
      }),
    )

    const patterns = detectRecurrencePatterns(state, '2026-02-05')

    expect(patterns).toHaveLength(1)
    expect(patterns[0]!.cadence).toBe('biweekly')
    expect(patterns[0]!.kind).toBe('income')
    expect(patterns[0]!.nextExpectedISO).toBe('2026-02-16')
  })

  test('detects a semiannual series six months apart', () => {
    const state = stateWith(
      series(['2025-01-15', '2025-07-15', '2026-01-15'], -800_000, {
        title: 'Seguro',
        category: 'Servicios',
      }),
    )

    const patterns = detectRecurrencePatterns(state, '2026-02-01')

    expect(patterns).toHaveLength(1)
    expect(patterns[0]!.cadence).toBe('semiannual')
    expect(patterns[0]!.nextExpectedISO).toBe('2026-07-15')
  })

  test('tolerates one missed monthly slot and reports lower coverage', () => {
    const state = stateWith(series(['2026-01-31', '2026-03-31', '2026-04-30'], -1_200_000))

    const patterns = detectRecurrencePatterns(state, '2026-04-10')

    expect(patterns).toHaveLength(1)
    expect(patterns[0]!.cadence).toBe('monthly')
    expect(patterns[0]!.evidence.coverage).toBeCloseTo(0.75)
    expect(patterns[0]!.nextExpectedISO).toBe('2026-05-31')
  })

  test('tolerates one missed weekly slot', () => {
    const state = stateWith(
      series(['2026-01-02', '2026-01-09', '2026-01-23'], -45_000, {
        title: 'Netflix',
        category: 'Ocio',
      }),
    )

    const patterns = detectRecurrencePatterns(state, '2026-01-30')

    expect(patterns).toHaveLength(1)
    expect(patterns[0]!.cadence).toBe('weekly')
    expect(patterns[0]!.evidence.coverage).toBeCloseTo(0.75)
  })

  test('rejects a series with varying amounts', () => {
    const state = stateWith(
      seriesWithAmounts(
        ['2026-01-12', '2026-02-12', '2026-03-12'],
        [-100_000, -120_000, -90_000],
      ).map((value) => ({ ...value, title: 'Mercado', category: 'Comida' })),
    )

    expect(detectRecurrencePatterns(state, '2026-03-15')).toEqual([])
  })

  test('keeps a series with near-stable amounts and reports the median', () => {
    const state = stateWith(
      seriesWithAmounts(
        ['2026-01-12', '2026-02-12', '2026-03-12'],
        [-100_000, -110_000, -105_000],
      ).map((value) => ({ ...value, title: 'Energia', category: 'Servicios' })),
    )

    const patterns = detectRecurrencePatterns(state, '2026-03-15')

    expect(patterns).toHaveLength(1)
    expect(patterns[0]!.amount).toBe(105_000)
    expect(patterns[0]!.amountMin).toBe(100_000)
    expect(patterns[0]!.amountMax).toBe(110_000)
    expect(patterns[0]!.evidence.amountStability).toBeLessThan(1)
    expect(patterns[0]!.evidence.amountStability).toBeGreaterThan(0)
  })

  test('rejects irregular dates', () => {
    const state = stateWith(series(['2026-01-05', '2026-02-20', '2026-03-05'], -1_200_000))

    expect(detectRecurrencePatterns(state, '2026-03-10')).toEqual([])
  })

  test('requires at least three occurrences', () => {
    const state = stateWith(series(['2026-01-05', '2026-02-05'], -1_200_000))

    expect(detectRecurrencePatterns(state, '2026-03-10')).toEqual([])
  })

  test('ignores reversals and never lets them extend the series', () => {
    const state = stateWith([
      entry({ id: 'le-1', dateISO: '2026-01-05', amount: -1_200_000 }),
      entry({ id: 'le-2', dateISO: '2026-02-05', amount: -1_200_000 }),
      entry({
        id: 'le-3',
        dateISO: '2026-03-05',
        amount: 1_200_000,
        kind: 'rule_payment_reversal',
        reversesId: 'le-1',
      }),
    ])

    expect(detectRecurrencePatterns(state, '2026-03-10')).toEqual([])
  })

  test('excludes debt payments even when they look monthly', () => {
    const state = stateWith(
      series(['2026-01-05', '2026-02-05', '2026-03-05'], -900_000, {
        kind: 'debt_payment',
        title: 'Cuota tarjeta',
        category: 'Deudas',
      }),
    )
    state.debts = [
      {
        id: 'debt-1',
        name: 'Tarjeta',
        kind: 'credit_card',
        balance: 2_000_000,
        monthlyPayment: 900_000,
        annualRateEA: 0.3,
        cutoffDay: 20,
        paymentDay: 5,
        extraPayments: [],
        active: true,
      },
    ]

    expect(detectRecurrencePatterns(state, '2026-03-10')).toEqual([])
  })

  test('excludes payments whose sourceId points to a debt', () => {
    const state = stateWith(
      series(['2026-01-05', '2026-02-05', '2026-03-05'], -900_000, {
        sourceId: 'debt-1',
        title: 'Cuota tarjeta',
        category: 'Deudas',
      }),
    )
    state.debts = [
      {
        id: 'debt-1',
        name: 'Tarjeta',
        kind: 'credit_card',
        balance: 2_000_000,
        monthlyPayment: 900_000,
        annualRateEA: 0.3,
        cutoffDay: 20,
        paymentDay: 5,
        extraPayments: [],
        active: true,
      },
    ]

    expect(detectRecurrencePatterns(state, '2026-03-10')).toEqual([])
  })

  test('collapses duplicate same-day entries before counting occurrences', () => {
    const state = stateWith([
      entry({ id: 'le-1', dateISO: '2026-01-05', amount: -1_200_000 }),
      entry({ id: 'le-2', dateISO: '2026-01-05', amount: -1_200_000 }),
      entry({ id: 'le-3', dateISO: '2026-02-05', amount: -1_200_000 }),
      entry({ id: 'le-4', dateISO: '2026-03-05', amount: -1_200_000 }),
    ])

    const patterns = detectRecurrencePatterns(state, '2026-03-10')

    expect(patterns).toHaveLength(1)
    expect(patterns[0]!.evidence.count).toBe(3)
    expect(patterns[0]!.occurrences).toHaveLength(3)
    expect(patterns[0]!.occurrences.map((occurrence) => occurrence.ledgerEntryId)).toEqual([
      'le-1',
      'le-3',
      'le-4',
    ])
  })

  test('marks a pattern covered by a matching active rule', () => {
    const state = stateWith(series(['2026-01-05', '2026-02-05', '2026-03-05'], -1_200_000))
    state.rules = [rule()]

    const patterns = detectRecurrencePatterns(state, '2026-03-10')

    expect(patterns).toHaveLength(1)
    expect(patterns[0]!.coveredByRuleId).toBe('rent')
  })

  test('marks a monthly pattern covered by a matching monthly_buffer rule', () => {
    const state = stateWith(series(['2026-01-05', '2026-02-05', '2026-03-05'], -1_200_000))
    state.rules = [rule({ id: 'rent-buffer', frequency: 'monthly_buffer' })]

    const patterns = detectRecurrencePatterns(state, '2026-03-10')

    expect(patterns).toHaveLength(1)
    expect(patterns[0]!.coveredByRuleId).toBe('rent-buffer')
  })

  test('covers a series when the matching rule started after the first payment', () => {
    const state = stateWith(series(['2026-01-05', '2026-02-05', '2026-03-05'], -1_200_000))
    state.rules = [rule({ startDateISO: '2026-02-05' })]

    const patterns = detectRecurrencePatterns(state, '2026-03-10')

    expect(patterns[0]!.coveredByRuleId).toBe('rent')
  })

  test('covers a historical series when a matching rule is scheduled in the future', () => {
    const state = stateWith(series(['2026-01-05', '2026-02-05', '2026-03-05'], -1_200_000))
    state.rules = [rule({ startDateISO: '2026-04-05' })]

    const patterns = detectRecurrencePatterns(state, '2026-03-10')

    expect(patterns[0]!.coveredByRuleId).toBe('rent')
  })

  test('does not mark coverage when cadence, day or title differ', () => {
    const state = stateWith(series(['2026-01-05', '2026-02-05', '2026-03-05'], -1_200_000))
    state.rules = [
      rule({ id: 'weekly', frequency: 'weekly' }),
      rule({ id: 'day', dayOfMonth: 20 }),
      rule({ id: 'title', title: 'Gimnasio' }),
      rule({ id: 'inactive', active: false }),
    ]

    const patterns = detectRecurrencePatterns(state, '2026-03-10')

    expect(patterns).toHaveLength(1)
    expect(patterns[0]!.coveredByRuleId).toBeUndefined()
  })

  test('derives the pocket from the ledger deltas', () => {
    const state = stateWith([
      entry({
        id: 'le-1',
        dateISO: '2026-01-05',
        amount: -1_200_000,
        operatingDelta: 0,
        remuneratedDelta: -1_200_000,
        title: 'Arriendo',
      }),
      entry({
        id: 'le-2',
        dateISO: '2026-02-05',
        amount: -1_200_000,
        operatingDelta: 0,
        remuneratedDelta: -1_200_000,
        title: 'Arriendo',
      }),
      entry({
        id: 'le-3',
        dateISO: '2026-03-05',
        amount: -1_200_000,
        operatingDelta: 0,
        remuneratedDelta: -1_200_000,
        title: 'Arriendo',
      }),
    ])

    const patterns = detectRecurrencePatterns(state, '2026-03-10')

    expect(patterns).toHaveLength(1)
    expect(patterns[0]!.pocketId).toBe('remunerated')
  })

  test('groups by normalized title, kind, category and pocket', () => {
    const accented = stateWith([
      entry({ id: 'le-1', dateISO: '2026-01-05', amount: -1_200_000, title: 'Café & Pan' }),
      entry({ id: 'le-2', dateISO: '2026-02-05', amount: -1_200_000, title: 'cafe pan' }),
      entry({ id: 'le-3', dateISO: '2026-03-05', amount: -1_200_000, title: 'CAFE, PAN' }),
    ])

    const patterns = detectRecurrencePatterns(accented, '2026-03-10')

    expect(patterns).toHaveLength(1)
    expect(patterns[0]!.evidence.count).toBe(3)
  })

  test('separates series with the same title but different category', () => {
    const state = stateWith([
      entry({ id: 'le-1', dateISO: '2026-01-05', amount: -20_000, category: 'Comida' }),
      entry({ id: 'le-2', dateISO: '2026-02-05', amount: -20_000, category: 'Comida' }),
      entry({ id: 'le-3', dateISO: '2026-03-05', amount: -20_000, category: 'Comida' }),
      entry({ id: 'le-4', dateISO: '2026-01-05', amount: -20_000, category: 'Ocio' }),
      entry({ id: 'le-5', dateISO: '2026-02-05', amount: -20_000, category: 'Ocio' }),
      entry({ id: 'le-6', dateISO: '2026-03-05', amount: -20_000, category: 'Ocio' }),
    ])

    const patterns = detectRecurrencePatterns(state, '2026-03-10')

    expect(patterns).toHaveLength(2)
    expect(patterns.map((pattern) => pattern.category).sort()).toEqual(['Comida', 'Ocio'])
    expect(new Set(patterns.map((pattern) => pattern.key)).size).toBe(2)
  })

  test('is total when the ledger is missing', () => {
    const state = createEmptyFinancialState('2026-03-10')
    delete state.ledger

    expect(detectRecurrencePatterns(state, '2026-03-10')).toEqual([])
  })

  test('is total for malformed dates and non-finite amounts', () => {
    const state = stateWith([
      entry({ id: 'le-1', dateISO: 'not-a-date', amount: -1_200_000 }),
      entry({ id: 'le-2', dateISO: '2026-02-05', amount: Number.NaN }),
      entry({ id: 'le-3', dateISO: '2026-03-05', amount: Number.POSITIVE_INFINITY }),
      entry({ id: 'le-4', dateISO: '2026-03-05', amount: -1_200_000 }),
    ])

    expect(() => detectRecurrencePatterns(state, 'also-not-a-date')).not.toThrow()
    expect(detectRecurrencePatterns(state, 'also-not-a-date')).toEqual([])
  })

  test('ignores opening balances and transfers', () => {
    const state = stateWith([
      entry({
        id: 'le-1',
        dateISO: '2026-01-05',
        amount: 5_000_000,
        kind: 'opening_balance',
        title: 'Saldo inicial',
      }),
      entry({
        id: 'le-2',
        dateISO: '2026-02-05',
        amount: 5_000_000,
        kind: 'balance_adjustment',
        title: 'Ajuste',
      }),
      entry({
        id: 'le-3',
        dateISO: '2026-03-05',
        amount: -500_000,
        kind: 'pocket_transfer',
        title: 'Transferencia',
      }),
      entry({
        id: 'le-4',
        dateISO: '2026-04-05',
        amount: 10_000,
        kind: 'yield_accrual',
        title: 'Rendimiento',
      }),
    ])

    expect(detectRecurrencePatterns(state, '2026-04-10')).toEqual([])
  })
})
