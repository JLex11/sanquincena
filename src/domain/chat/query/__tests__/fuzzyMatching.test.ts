import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../backup'
import { projectCashFlow } from '../../../projection'
import type { FinancialState } from '../../../types'
import { buildAnswer, matchesTextQuery } from '../engine'

const TODAY = '2026-12-27'

function makeState(): FinancialState {
  const state = createEmptyFinancialState('2026-12-01')
  state.initialized = true
  state.pockets = [
    { id: 'operating', name: 'Nequi', balance: 500_000, rateEA: 0, createdAtISO: '2026-12-01' },
  ]
  state.receivables = [
    {
      id: 'rec-jp',
      debtor: 'Juan Pablo',
      title: 'Préstamo almuerzo',
      amount: 50_000,
      expectedDateISO: '2026-12-30',
      collected: false,
      includedInProjection: false,
    },
    {
      id: 'rec-pepe',
      debtor: 'Pedro Pérez',
      title: 'Boleta',
      amount: 80_000,
      expectedDateISO: '2026-12-31',
      collected: false,
      includedInProjection: false,
    },
  ]
  state.debts = [
    {
      id: 'debt-bc',
      name: 'Bancolombia',
      kind: 'loan',
      balance: 2_000_000,
      monthlyPayment: 200_000,
      annualRateEA: 0.2,
      cutoffDay: 15,
      paymentDay: 20,
      extraPayments: [],
      active: true,
    },
  ]
  return state
}

describe('matchesTextQuery fuzzy & shared-stem matching', () => {
  test('matches nicknames, diminutives, and typos', () => {
    expect(matchesTextQuery('Juan Pablo', 'pablera')).toBe(true)
    expect(matchesTextQuery('Juan Pablo', 'pablito')).toBe(true)
    expect(matchesTextQuery('Juan Pablo', 'pabli')).toBe(true)
    expect(matchesTextQuery('Alejandro', 'alejo')).toBe(true)
    expect(matchesTextQuery('Rappi', 'rapi')).toBe(true)
    expect(matchesTextQuery('Bancolombia', 'bancolmbia')).toBe(true)
  })

  test('rejects unrelated names and short-token fuzzy false positives', () => {
    expect(matchesTextQuery('Juan Pablo', 'pedro')).toBe(false)
    expect(matchesTextQuery('Sol', 'sal')).toBe(false)
    expect(matchesTextQuery('Col', 'sol')).toBe(false)
  })

  test('buildReceivables finds Juan Pablo for "pablera" and prefers exact matches', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })

    const fuzzyAnswer = buildAnswer(
      { kind: 'receivables', search: 'pablera' },
      state,
      TODAY,
      projection,
    )
    expect(fuzzyAnswer.kind).toBe('receivables')
    if (fuzzyAnswer.kind !== 'receivables') return
    expect(fuzzyAnswer.rows.map((row) => row.debtor)).toEqual(['Juan Pablo'])

    state.receivables.push({
      id: 'rec-exact',
      debtor: 'Pablera',
      title: 'Café',
      amount: 15_000,
      expectedDateISO: '2026-12-29',
      collected: false,
      includedInProjection: false,
    })
    const exactAnswer = buildAnswer(
      { kind: 'receivables', search: 'pablera' },
      state,
      TODAY,
      projection,
    )
    expect(exactAnswer.kind).toBe('receivables')
    if (exactAnswer.kind !== 'receivables') return
    expect(exactAnswer.rows.map((row) => row.debtor)).toEqual(['Pablera'])
  })

  test('buildDebts finds Bancolombia for typo "bancolmbia"', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })

    const answer = buildAnswer({ kind: 'debts', debtName: 'bancolmbia' }, state, TODAY, projection)
    expect(answer.kind).toBe('debts')
    if (answer.kind !== 'debts') return
    expect(answer.title).toBe('Bancolombia')
  })
})
