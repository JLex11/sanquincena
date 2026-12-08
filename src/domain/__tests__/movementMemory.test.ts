import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { findLastRecordedAmount, suggestedTemplateAmount } from '../movementMemory'
import { getMovementTemplate } from '../movementTemplates'
import type { FinancialState, LedgerEntry } from '../types'

function entry(
  overrides: Partial<LedgerEntry> & Pick<LedgerEntry, 'id' | 'kind' | 'effectiveDateISO'>,
): LedgerEntry {
  return {
    recordedDateISO: overrides.effectiveDateISO,
    amount: -100_000,
    pocketDeltas: { operating: -100_000 },
    cashAffected: true,
    title: 'Energía',
    category: 'Servicios',
    ...overrides,
  }
}

function stateWith(entries: LedgerEntry[]): FinancialState {
  const state = createEmptyFinancialState('2026-12-06')
  return { ...state, ledger: entries }
}

describe('findLastRecordedAmount', () => {
  test('returns the most recent recorded amount for the same title', () => {
    const state = stateWith([
      entry({ id: 'a', kind: 'rule_payment', effectiveDateISO: '2026-11-12', amount: -182_000 }),
      entry({ id: 'b', kind: 'rule_payment', effectiveDateISO: '2026-12-12', amount: -194_000 }),
      entry({ id: 'c', kind: 'rule_payment', effectiveDateISO: '2026-10-12', amount: -170_000 }),
    ])
    expect(
      findLastRecordedAmount(state, { kind: 'expense', category: 'Servicios', title: 'Energía' }),
    ).toEqual({ amount: 194_000, dateISO: '2026-12-12', title: 'Energía' })
  })

  test('ignores reversals, other titles/categories and the wrong sign', () => {
    const state = stateWith([
      entry({ id: 'reverse', kind: 'rule_payment_reversal', effectiveDateISO: '2026-12-01' }),
      entry({ id: 'water', kind: 'rule_payment', effectiveDateISO: '2026-12-02', title: 'Agua' }),
      entry({
        id: 'otherCategory',
        kind: 'rule_payment',
        effectiveDateISO: '2026-12-03',
        category: 'Ocio',
      }),
      entry({
        id: 'income',
        kind: 'rule_payment',
        effectiveDateISO: '2026-12-04',
        amount: 500_000,
      }),
      entry({
        id: 'valid',
        kind: 'rule_payment',
        effectiveDateISO: '2026-11-12',
        amount: -180_000,
      }),
    ])
    expect(
      findLastRecordedAmount(state, { kind: 'expense', category: 'Servicios', title: 'Energía' }),
    ).toEqual({ amount: 180_000, dateISO: '2026-11-12', title: 'Energía' })
  })

  test('matches incomes with a positive amount', () => {
    const state = stateWith([
      entry({
        id: 'salary',
        kind: 'rule_payment',
        effectiveDateISO: '2026-11-30',
        amount: 2_300_000,
        pocketDeltas: { operating: 2_300_000 },
        title: 'Salario',
        category: 'Ingresos',
      }),
    ])
    expect(
      findLastRecordedAmount(state, { kind: 'income', category: 'Ingresos', title: 'Salario' }),
    ).toEqual({ amount: 2_300_000, dateISO: '2026-11-30', title: 'Salario' })
  })

  test('empty titles and empty ledgers resolve to undefined', () => {
    expect(
      findLastRecordedAmount(stateWith([]), {
        kind: 'expense',
        category: 'Servicios',
        title: '  ',
      }),
    ).toBeUndefined()
    expect(
      findLastRecordedAmount(stateWith([]), {
        kind: 'expense',
        category: 'Servicios',
        title: 'Energía',
      }),
    ).toBeUndefined()
  })

  test('falls back to a whole-word match in longer legacy titles', () => {
    const state = stateWith([
      entry({
        id: 'legacy',
        kind: 'rule_payment',
        effectiveDateISO: '2026-11-05',
        amount: -1_550_000,
        title: 'Arriendo vivienda',
        category: 'Vivienda',
      }),
    ])
    expect(
      findLastRecordedAmount(state, { kind: 'expense', category: 'Vivienda', title: 'Arriendo' }),
    ).toEqual({ amount: 1_550_000, dateISO: '2026-11-05', title: 'Arriendo vivienda' })
  })

  test('an exact title wins over a newer partial match', () => {
    const state = stateWith([
      entry({
        id: 'exact',
        kind: 'rule_payment',
        effectiveDateISO: '2026-10-05',
        amount: -1_500_000,
        title: 'Arriendo',
        category: 'Vivienda',
      }),
      entry({
        id: 'partial',
        kind: 'rule_payment',
        effectiveDateISO: '2026-11-05',
        amount: -1_550_000,
        title: 'Arriendo vivienda',
        category: 'Vivienda',
      }),
    ])
    expect(
      findLastRecordedAmount(state, { kind: 'expense', category: 'Vivienda', title: 'Arriendo' })
        ?.amount,
    ).toBe(1_500_000)
  })

  test('does not match a title inside another word', () => {
    const state = stateWith([
      entry({
        id: 'gastos',
        kind: 'rule_payment',
        effectiveDateISO: '2026-11-05',
        title: 'Gastos varios',
      }),
    ])
    expect(
      findLastRecordedAmount(state, { kind: 'expense', category: 'Servicios', title: 'Gas' }),
    ).toBeUndefined()
  })

  test('fixed templates prefill the last recorded amount', () => {
    const state = stateWith([
      entry({
        id: 'rent',
        kind: 'rule_payment',
        effectiveDateISO: '2026-11-05',
        amount: -1_550_000,
        title: 'Arriendo vivienda',
        category: 'Vivienda',
      }),
    ])
    expect(suggestedTemplateAmount(state, getMovementTemplate('rent')!, 'Arriendo')).toBe(1_550_000)
  })

  test('variable templates start empty even when a last amount exists', () => {
    const state = stateWith([
      entry({
        id: 'energy',
        kind: 'rule_payment',
        effectiveDateISO: '2026-11-05',
        amount: -182_000,
        title: 'Energía',
      }),
    ])
    expect(suggestedTemplateAmount(state, getMovementTemplate('utilities')!, 'Energía')).toBe(0)
  })

  test('prefers the later entry when two payments share a date', () => {
    const state = stateWith([
      entry({
        id: 'first',
        kind: 'rule_payment',
        effectiveDateISO: '2026-12-12',
        amount: -100_000,
      }),
      entry({
        id: 'second',
        kind: 'rule_payment',
        effectiveDateISO: '2026-12-12',
        amount: -120_000,
      }),
    ])
    expect(
      findLastRecordedAmount(state, { kind: 'expense', category: 'Servicios', title: 'Energía' })
        ?.amount,
    ).toBe(120_000)
  })
})
