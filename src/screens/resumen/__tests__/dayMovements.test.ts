import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../domain/backup'
import { totalPocketBalance } from '../../../domain/pockets'
import { projectCashFlow } from '../../../domain/projection'
import type { DailyProjectionPoint, FinancialState, TimelineEvent } from '../../../domain/types'
import { buildDayMovements, indexTimelineEventsByDate } from '../dayMovements'

function event(overrides: Partial<TimelineEvent> = {}): TimelineEvent {
  return {
    id: 'event-1',
    key: 'event-1',
    dateISO: '2026-01-10',
    scheduledDateISO: '2026-01-10',
    originalDateISO: '2026-01-10',
    source: 'rule',
    kind: 'expense',
    title: 'Movimiento',
    category: 'Comida',
    amount: 10_000,
    pocketId: 'operating',
    paid: false,
    skipped: false,
    isException: false,
    balanceAfter: 0,
    ...overrides,
  }
}

function point(dateISO: string, total: number): DailyProjectionPoint {
  return {
    dateISO,
    operatingBalance: total,
    remuneratedBalance: 0,
    pocketBalances: { operating: total, remunerated: 0 },
    total,
    belowFloor: false,
  }
}

function projectionState(): FinancialState {
  const state = createEmptyFinancialState('2026-01-01')
  const operating = state.pockets.find((pocket) => pocket.id === 'operating')!
  const remunerated = state.pockets.find((pocket) => pocket.id === 'remunerated')!
  operating.balance = 1_000_000
  remunerated.balance = 500_000
  remunerated.rateEA = 0.12
  state.rules = [
    {
      id: 'salary',
      title: 'Salario',
      kind: 'income',
      amount: 2_000_000,
      frequency: 'monthly',
      startDateISO: '2026-01-01',
      dayOfMonth: 15,
      pocketId: 'operating',
      category: 'Ingresos',
      active: true,
    },
    {
      id: 'rent',
      title: 'Arriendo',
      kind: 'expense',
      amount: 1_200_000,
      frequency: 'monthly',
      startDateISO: '2026-01-01',
      dayOfMonth: 5,
      pocketId: 'operating',
      category: 'Vivienda',
      active: true,
    },
  ]
  return state
}

describe('indexTimelineEventsByDate', () => {
  test('groups events by date preserving insertion order', () => {
    const events = [
      event({ key: 'first', balanceAfter: 100 }),
      event({ key: 'other-day', dateISO: '2026-01-11', balanceAfter: 200 }),
      event({ key: 'second', balanceAfter: 300 }),
    ]

    const byDate = indexTimelineEventsByDate(events)

    expect([...byDate.keys()]).toEqual(['2026-01-10', '2026-01-11'])
    expect(byDate.get('2026-01-10')?.map((item) => item.key)).toEqual(['first', 'second'])
    expect(byDate.get('2026-01-11')?.map((item) => item.key)).toEqual(['other-day'])
  })

  test('returns no bucket for missing dates and an empty map for no events', () => {
    const byDate = indexTimelineEventsByDate([event(), event({ key: 'another' })])

    expect(byDate.get('2026-01-12')).toBeUndefined()
    expect(indexTimelineEventsByDate([]).size).toBe(0)
  })
})

describe('buildDayMovements', () => {
  test('index 0 uses the rounded starting total as the previous balance', () => {
    const points = [point('2026-01-10', 1_200), point('2026-01-11', 900)]
    const model = buildDayMovements({
      points,
      index: 0,
      events: [event({ key: 'income', title: 'Salario', balanceAfter: 1_200 })],
      startingTotal: 1_000.4,
    })

    if (!model) throw new Error('expected day movements')
    expect(model.dateISO).toBe('2026-01-10')
    expect(model.rows.map((row) => row.amount)).toEqual([200])
    expect(model.net).toBe(200)
    expect(model.omittedCount).toBe(0)
  })

  test('index > 0 starts from the previous point total and ignores startingTotal', () => {
    const points = [point('2026-01-10', 1_200), point('2026-01-11', 900)]
    const model = buildDayMovements({
      points,
      index: 1,
      events: [event({ key: 'expense', title: 'Arriendo', balanceAfter: 900 })],
      startingTotal: 1_000_000,
    })

    if (!model) throw new Error('expected day movements')
    expect(model.dateISO).toBe('2026-01-11')
    expect(model.rows.map((row) => row.amount)).toEqual([-300])
    expect(model.rows[0]?.tone).toBe('expense')
    expect(model.net).toBe(-300)
  })

  test('returns null when the index has no projection point', () => {
    const points = [point('2026-01-10', 100)]

    expect(buildDayMovements({ points, index: 1, events: [], startingTotal: 0 })).toBeNull()
    expect(buildDayMovements({ points, index: -1, events: [], startingTotal: 0 })).toBeNull()
    expect(buildDayMovements({ points: [], index: 0, events: [], startingTotal: 0 })).toBeNull()
  })

  test('accepts an undefined event list as an empty day', () => {
    const model = buildDayMovements({
      points: [point('2026-01-10', 100)],
      index: 0,
      events: undefined,
      startingTotal: 100,
    })

    expect(model).toEqual({ dateISO: '2026-01-10', rows: [], net: 0, omittedCount: 0 })
  })

  test('net always matches the projected delta of the day', () => {
    const state = projectionState()
    const result = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 90 })
    const points = result.points
    const byDate = indexTimelineEventsByDate(result.timelineEvents)
    const startingTotal = Math.round(totalPocketBalance(state))
    let sawIncome = false
    let sawExpense = false

    expect(points.length).toBe(90)
    for (let i = 0; i < points.length; i++) {
      const current = points[i]!
      const model = buildDayMovements({
        points,
        index: i,
        events: byDate.get(current.dateISO),
        startingTotal,
      })
      if (!model) throw new Error(`expected day movements for ${current.dateISO}`)

      for (const row of model.rows) {
        if (row.tone === 'income') sawIncome = true
        if (row.tone === 'expense') sawExpense = true
      }

      const previousTotal = i > 0 ? points[i - 1]!.total : Math.round(startingTotal)
      expect(model.dateISO).toBe(current.dateISO)
      expect(model.net).toBe(current.total - previousTotal)
      expect(model.net).toBe(model.rows.reduce((sum, row) => sum + row.amount, 0))
    }

    expect(sawIncome).toBe(true)
    expect(sawExpense).toBe(true)
  })

  test('drops zero-delta events and counts them as omitted', () => {
    const points = [point('2026-01-10', 800)]
    const events = [
      event({
        key: 'transfer-out',
        source: 'transfer',
        category: 'Transferencia',
        balanceAfter: 1_000,
      }),
      event({
        key: 'transfer-in',
        source: 'transfer',
        category: 'Transferencia',
        balanceAfter: 1_000,
      }),
      event({ key: 'rent', title: 'Arriendo', balanceAfter: 800 }),
    ]

    const model = buildDayMovements({ points, index: 0, events, startingTotal: 1_000 })

    if (!model) throw new Error('expected day movements')
    expect(model.rows.map((row) => row.key)).toEqual(['rent'])
    expect(model.rows.map((row) => row.amount)).toEqual([-200])
    expect(model.net).toBe(-200)
    expect(model.omittedCount).toBe(2)
  })

  test('builds subtitles from overdue, adjusted and source labels', () => {
    const events = [
      event({ key: 'late', scheduledDateISO: '2026-01-05', balanceAfter: 1_100 }),
      event({ key: 'adjusted', isException: true, balanceAfter: 1_200 }),
      event({ key: 'skipped', isException: true, skipped: true, balanceAfter: 1_300 }),
      event({ key: 'yield', source: 'yield', balanceAfter: 1_400 }),
      event({ key: 'debt', source: 'debt', balanceAfter: 1_500 }),
      event({ key: 'receivable', source: 'receivable', balanceAfter: 1_600 }),
      event({ key: 'card', source: 'card_purchase', balanceAfter: 1_700 }),
      event({ key: 'transfer', source: 'transfer', balanceAfter: 1_800 }),
      event({ key: 'trimmed', category: '  Comida  ', balanceAfter: 1_900 }),
      event({ key: 'blank', category: '   ', balanceAfter: 2_000 }),
    ]

    const model = buildDayMovements({
      points: [point('2026-01-10', 2_000)],
      index: 0,
      events,
      startingTotal: 1_000,
    })

    if (!model) throw new Error('expected day movements')
    expect(model.rows.map((row) => row.subtitle)).toEqual([
      'Vencido · Comida',
      'Ajustado · Comida',
      'Comida',
      'Rendimiento estimado',
      'Deuda',
      'Por cobrar',
      'Compra con tarjeta',
      'Entre bolsillos',
      'Comida',
      'Movimiento',
    ])
  })

  test('keeps event identity and sets tone from the delta sign', () => {
    const events = [
      event({ key: 'salary', title: 'Salario', balanceAfter: 1_300 }),
      event({
        key: 'rent',
        title: 'Arriendo',
        source: 'debt',
        category: 'Deuda',
        balanceAfter: 1_100,
      }),
      event({
        key: 'yield',
        title: 'Rendimiento',
        source: 'yield',
        balanceAfter: 1_150,
      }),
    ]

    const model = buildDayMovements({
      points: [point('2026-01-10', 1_150)],
      index: 0,
      events,
      startingTotal: 1_000,
    })

    if (!model) throw new Error('expected day movements')
    expect(model.rows.map((row) => row.key)).toEqual(['salary', 'rent', 'yield'])
    expect(model.rows.map((row) => row.title)).toEqual(['Salario', 'Arriendo', 'Rendimiento'])
    expect(model.rows.map((row) => row.source)).toEqual(['rule', 'debt', 'yield'])
    expect(model.rows.map((row) => row.tone)).toEqual(['income', 'expense', 'income'])
    expect(model.rows.map((row) => row.amount)).toEqual([300, -200, 50])
    expect(model.net).toBe(150)
  })

  test('labels scenario overlays as Escenario', () => {
    const model = buildDayMovements({
      points: [point('2026-01-10', 900)],
      index: 0,
      startingTotal: 1_000,
      events: [
        event({
          key: 'scenario-1',
          source: 'scenario',
          title: 'Gasto simulado',
          amount: -100,
          balanceAfter: 900,
        }),
      ],
    })

    if (!model) throw new Error('expected day movements')
    expect(model.rows[0]?.subtitle).toContain('Escenario')
    expect(model.rows[0]?.title).toBe('Gasto simulado')
    expect(model.net).toBe(-100)
  })
})
