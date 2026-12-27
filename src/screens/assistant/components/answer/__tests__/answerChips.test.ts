import { describe, expect, test } from 'bun:test'
import type { ChatAnswer } from '../../../../../domain/chat/query/types'
import { queryPatchLabel } from '../../../chatSessionCopy'
import {
  breakdownQuickChips,
  eventsQuickChips,
  metricQuickChips,
  quickPeriodChips,
  trendQuickChips,
} from '../answerChips'

const TODAY = '2026-12-17'

describe('answer quick chips (Fase 1)', () => {
  test('quickPeriodChips omits the active period and returns at most two chips', () => {
    const onThisMonth = quickPeriodChips({ startISO: '2026-12-01', endISO: TODAY }, TODAY)
    expect(onThisMonth.map((c) => c.label)).toEqual(['Semana pasada', 'Mes pasado'])

    const onLastWeek = quickPeriodChips({ startISO: '2026-12-07', endISO: '2026-12-13' }, TODAY)
    expect(onLastWeek.map((c) => c.label)).toEqual(['Este mes', 'Mes pasado'])
  })

  test('metricQuickChips offers Por categoría without category filter, or Ver lista with one', () => {
    const baseMetric: Extract<ChatAnswer, { kind: 'metric' }> = {
      kind: 'metric',
      title: 'Gastos',
      overline: 'Diciembre',
      amount: 350_000,
      caption: 'Pagado',
      scope: 'paid',
      filter: {
        kind: 'expense',
        period: { startISO: '2026-12-01', endISO: TODAY },
      },
    }
    expect(metricQuickChips(baseMetric, TODAY).map((c) => c.label)).toEqual([
      'Por categoría',
      'Semana pasada',
      'Mes pasado',
    ])

    const filteredMetric: Extract<ChatAnswer, { kind: 'metric' }> = {
      ...baseMetric,
      filter: { ...baseMetric.filter, category: 'Comida' },
    }
    expect(metricQuickChips(filteredMetric, TODAY).map((c) => c.label)).toEqual([
      'Ver lista',
      'Por comercio',
      'Semana pasada',
      'Mes pasado',
    ])
  })

  test('breakdownQuickChips and eventsQuickChips switch views and periods', () => {
    const breakdown: Extract<ChatAnswer, { kind: 'breakdown' }> = {
      kind: 'breakdown',
      title: 'Desglose',
      total: 200_000,
      scope: 'paid',
      caption: 'Semana pasada',
      rows: [
        {
          label: 'Comida',
          amount: 200_000,
          share: 1,
          filter: {
            kind: 'expense',
            category: 'Comida',
            period: { startISO: '2026-12-07', endISO: '2026-12-13' },
          },
        },
      ],
    }
    expect(breakdownQuickChips(breakdown, TODAY).map((c) => c.label)).toEqual([
      'Ver lista',
      'Por comercio',
      'Este mes',
      'Mes pasado',
    ])

    const merchantBreakdown: Extract<ChatAnswer, { kind: 'breakdown' }> = {
      ...breakdown,
      title: 'Por comercio',
      rows: [
        {
          label: 'Rappi',
          amount: 200_000,
          share: 1,
          filter: {
            kind: 'expense',
            search: 'Rappi',
            period: { startISO: '2026-12-07', endISO: '2026-12-13' },
          },
        },
      ],
    }
    expect(breakdownQuickChips(merchantBreakdown, TODAY).map((c) => c.label)).toEqual([
      'Ver lista',
      'Por categoría',
      'Este mes',
      'Mes pasado',
    ])

    const events: Extract<ChatAnswer, { kind: 'events' }> = {
      kind: 'events',
      title: 'Movimientos',
      events: [],
      hasMore: false,
      scope: 'paid',
      filter: { period: { startISO: '2026-12-01', endISO: TODAY } },
    }
    expect(eventsQuickChips(events, TODAY).map((c) => c.label)).toEqual([
      'Por categoría',
      'Semana pasada',
      'Mes pasado',
    ])
  })

  test('trendQuickChips offers breakdown and period range toggle', () => {
    const trend: Extract<ChatAnswer, { kind: 'trend' }> = {
      kind: 'trend',
      title: 'Tendencia',
      scope: 'paid',
      caption: 'Últimos 6 meses',
      months: [
        { monthISO: '2026-07', label: 'Jul', income: 0, expense: 100 },
        { monthISO: '2026-08', label: 'Ago', income: 0, expense: 100 },
        { monthISO: '2026-09', label: 'Sep', income: 0, expense: 100 },
        { monthISO: '2026-10', label: 'Oct', income: 0, expense: 100 },
        { monthISO: '2026-11', label: 'Nov', income: 0, expense: 100 },
        { monthISO: '2026-12', label: 'Dic', income: 0, expense: 100 },
      ],
      filter: { kind: 'expense' },
    }
    expect(trendQuickChips(trend, TODAY).map((c) => c.label)).toEqual([
      'Por categoría',
      'Últimos 3 meses',
    ])
  })

  test('queryPatchLabel names view and period patches cleanly', () => {
    expect(queryPatchLabel({ kind: 'breakdown', compare: undefined })).toBe('Por categoría')
    expect(queryPatchLabel({ kind: 'events', compare: undefined })).toBe('Ver lista')
    expect(
      queryPatchLabel({
        period: {
          id: 'last_week',
          startISO: '2026-12-07',
          endISO: '2026-12-13',
          label: 'Semana pasada',
          direction: 'past',
        },
        compare: undefined,
      }),
    ).toBe('Semana pasada')
  })
})
