import { describe, expect, test } from 'bun:test'
import type { ChatAnswer } from '../../../../../domain/chat/query/types'
import {
  comparisonDeltaLabel,
  comparisonDirectionLabel,
  comparisonPercentLabel,
  comparisonSummary,
} from '../answerLabels'

type ComparisonAnswer = Extract<ChatAnswer, { kind: 'comparison' }>

function makeComparison(overrides: Partial<ComparisonAnswer> = {}): ComparisonAnswer {
  return {
    kind: 'comparison',
    title: 'Gasto en diciembre',
    overline: 'Comparación',
    current: {
      period: { startISO: '2026-12-01', endISO: '2026-12-31' },
      label: 'Diciembre',
      amount: 100_000,
      caption: 'Del 1 al 31 de diciembre.',
    },
    previous: {
      period: { startISO: '2026-11-01', endISO: '2026-11-30' },
      label: 'Noviembre',
      amount: 80_000,
      caption: 'Del 1 al 30 de noviembre.',
    },
    delta: 20_000,
    deltaPercent: 25,
    direction: 'up',
    scope: 'paid',
    caption: 'Comparación del período actual con el anterior.',
    filter: { period: { startISO: '2026-12-01', endISO: '2026-12-31' }, scope: 'paid' },
    ...overrides,
  }
}

describe('comparison helpers', () => {
  test('describes an increase with both amounts', () => {
    const answer = makeComparison()
    expect(comparisonDirectionLabel(answer)).toBe('más')
    expect(comparisonDeltaLabel(answer)).toBe('$20.000 más')
    expect(comparisonPercentLabel(answer)).toBe('+25 %')
    const summary = comparisonSummary(answer)
    expect(summary).toContain('$20.000 más')
    expect(summary).toContain('Noviembre')
    expect(summary).toContain('+25 %')
  })

  test('describes a decrease with the absolute delta', () => {
    const answer = makeComparison({
      current: {
        period: { startISO: '2026-12-01', endISO: '2026-12-31' },
        label: 'Diciembre',
        amount: 60_000,
        caption: 'Del 1 al 31 de diciembre.',
      },
      delta: -20_000,
      deltaPercent: 25,
      direction: 'down',
    })
    expect(comparisonDirectionLabel(answer)).toBe('menos')
    expect(comparisonDeltaLabel(answer)).toBe('$20.000 menos')
    expect(comparisonPercentLabel(answer)).toBe('−25 %')
    expect(comparisonSummary(answer)).toContain('menos')
  })

  test('reports no change when both periods are equal', () => {
    const answer = makeComparison({
      current: {
        period: { startISO: '2026-12-01', endISO: '2026-12-31' },
        label: 'Diciembre',
        amount: 80_000,
        caption: 'Del 1 al 31 de diciembre.',
      },
      delta: 0,
      deltaPercent: 0,
      direction: 'equal',
    })
    expect(comparisonDirectionLabel(answer)).toBe('Sin cambio')
    expect(comparisonDeltaLabel(answer)).toBe('Sin cambio')
    expect(comparisonSummary(answer)).toContain('Sin cambio')
  })

  test('says "Sin base" when the previous period is zero', () => {
    const answer = makeComparison({
      previous: {
        period: { startISO: '2026-11-01', endISO: '2026-11-30' },
        label: 'Noviembre',
        amount: 0,
        caption: 'Del 1 al 30 de noviembre.',
      },
      delta: 100_000,
      deltaPercent: null,
    })
    expect(comparisonPercentLabel(answer)).toBe('Sin base')
    expect(comparisonDeltaLabel(answer)).toBe('$100.000 más')
    const summary = comparisonSummary(answer)
    expect(summary.toLowerCase()).toContain('sin base')
    expect(summary).not.toContain('NaN')
    expect(summary).not.toContain('Infinity')
    expect(summary).not.toContain('null')
  })

  test('guards non-finite amounts, deltas and percentages', () => {
    const answer = makeComparison({
      current: {
        period: { startISO: '2026-12-01', endISO: '2026-12-31' },
        label: 'Diciembre',
        amount: Number.NaN,
        caption: 'Del 1 al 31 de diciembre.',
      },
      previous: {
        period: { startISO: '2026-11-01', endISO: '2026-11-30' },
        label: 'Noviembre',
        amount: Number.POSITIVE_INFINITY,
        caption: 'Del 1 al 30 de noviembre.',
      },
      delta: Number.NaN,
      deltaPercent: Number.POSITIVE_INFINITY,
    })
    expect(comparisonDeltaLabel(answer)).toBe('Sin cambio')
    expect(comparisonPercentLabel(answer)).toBe('Sin base')
    expect(comparisonSummary(answer)).not.toContain('NaN')
    expect(comparisonSummary(answer)).not.toContain('Infinity')
  })
})
