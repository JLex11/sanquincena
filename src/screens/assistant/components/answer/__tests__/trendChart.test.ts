import { describe, expect, test } from 'bun:test'
import type { AnswerTrendMonth } from '../../../../../domain/chat/query/types'
import {
  trendBarRatio,
  trendBarScale,
  trendMonthAccessibleLabel,
  trendMonthLabel,
  trendTotals,
} from '../answerLabels'

function makeMonth(overrides: Partial<AnswerTrendMonth> = {}): AnswerTrendMonth {
  return {
    monthISO: '2026-12',
    label: 'Dic',
    income: 800_000,
    expense: 500_000,
    ...overrides,
  }
}

describe('trend chart helpers', () => {
  test('uses the provided month label and falls back to the ISO month', () => {
    expect(trendMonthLabel(makeMonth())).toBe('Dic')
    expect(trendMonthLabel(makeMonth({ label: '  Nov  ' }))).toBe('Nov')
    expect(trendMonthLabel(makeMonth({ monthISO: '2026-03', label: '' }))).toBe('Mar')
    expect(trendMonthLabel(makeMonth({ monthISO: 'sin-fecha', label: '' }))).toBe('—')
  })

  test('sums valid amounts and ignores invalid or negative outliers', () => {
    const totals = trendTotals([
      makeMonth({ monthISO: '2026-11', expense: 120_000, income: 300_000 }),
      makeMonth({
        monthISO: '2026-12',
        expense: -50_000,
        income: Number.NaN,
      }),
    ])
    expect(totals).toEqual({ expense: 120_000, income: 300_000 })
  })

  test('scales bars by the visible series only', () => {
    const months = [
      makeMonth({ monthISO: '2026-11', expense: 900_000, income: 100_000 }),
      makeMonth({ monthISO: '2026-12', expense: 300_000, income: 700_000 }),
    ]
    expect(trendBarScale(months)).toBe(900_000)
    expect(trendBarScale(months, 'expense')).toBe(900_000)
    expect(trendBarScale(months, 'income')).toBe(700_000)
    expect(trendBarScale([makeMonth({ expense: 0, income: 0 })])).toBe(1)
  })

  test('normalizes bar heights and clamps the top of the scale', () => {
    expect(trendBarRatio(0, 100)).toBe(0)
    expect(trendBarRatio(-10, 100)).toBe(0)
    expect(trendBarRatio(Number.NaN, 100)).toBe(0)
    expect(trendBarRatio(50, 0)).toBe(0)
    expect(trendBarRatio(50, 100)).toBe(0.5)
    expect(trendBarRatio(250, 100)).toBe(1)
  })

  test('builds a per-month accessible label with both amounts', () => {
    expect(trendMonthAccessibleLabel(makeMonth())).toBe('Dic. Gasto $500.000. Ingreso $800.000')
    expect(trendMonthAccessibleLabel(makeMonth(), 'expense')).toBe('Dic. Gasto $500.000')
    expect(trendMonthAccessibleLabel(makeMonth(), 'income')).toBe('Dic. Ingreso $800.000')
    expect(trendMonthAccessibleLabel(makeMonth({ expense: 0, income: 0 }), 'both')).toBe(
      'Dic. Gasto $0. Ingreso $0',
    )
  })
})
