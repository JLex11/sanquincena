import { describe, expect, test } from 'bun:test'
import type { Commitment } from '../commitments'
import {
  buildHomeWidgetSnapshot,
  HOME_WIDGET_SCHEMA_VERSION,
  type HomeWidgetSnapshotInput,
  normalizedChartSeries,
  projectedChartSeries,
} from '../homeWidget'
import type { SafeToSpendStatus } from '../safeToSpend'
import type { DailyProjectionPoint } from '../types'

const NOW = new Date(2026, 11, 8, 9, 5)

function input(overrides: Partial<HomeWidgetSnapshotInput> = {}): HomeWidgetSnapshotInput {
  return {
    perDay: 12345.4,
    totalBalance: 4800000,
    daysUntilNextPayday: 5,
    nextPaydayISO: '2026-12-30',
    status: 'ok',
    now: NOW,
    ...overrides,
  }
}

describe('buildHomeWidgetSnapshot', () => {
  test('builds the frozen V2 payload used by Kotlin', () => {
    expect(buildHomeWidgetSnapshot(input())).toEqual({
      schemaVersion: 2,
      perDayText: '$12.345',
      perDayCaption: 'por día',
      totalText: '$4,8M',
      paydayText: 'Próximo pago: 30 Dic',
      daysText: '5 días',
      statusLabel: 'Sano',
      statusTone: 'ok',
      updatedAtText: 'Actualizado 09:05',
      hideAmounts: false,
      chart: [],
      cycleProgressPct: 0,
      nextPayments: [],
      breakdownLines: [],
      future: [],
    })
  })

  test('exposes exactly the contract fields, no extras', () => {
    expect(Object.keys(buildHomeWidgetSnapshot(input())).sort()).toEqual(
      [
        'schemaVersion',
        'perDayText',
        'perDayCaption',
        'totalText',
        'paydayText',
        'daysText',
        'statusLabel',
        'statusTone',
        'updatedAtText',
        'hideAmounts',
        'chart',
        'cycleProgressPct',
        'nextPayments',
        'breakdownLines',
        'future',
      ].sort(),
    )
  })

  test('formats perDay in full COP and total in compact COP', () => {
    expect(buildHomeWidgetSnapshot(input({ perDay: 950 })).perDayText).toBe('$950')
    expect(buildHomeWidgetSnapshot(input({ perDay: 1000 })).perDayText).toBe('$1.000')
    expect(buildHomeWidgetSnapshot(input({ perDay: 1234567 })).perDayText).toBe('$1.234.567')

    expect(buildHomeWidgetSnapshot(input({ totalBalance: 0 })).totalText).toBe('$0')
    expect(buildHomeWidgetSnapshot(input({ totalBalance: 950 })).totalText).toBe('$950')
    expect(buildHomeWidgetSnapshot(input({ totalBalance: 12000 })).totalText).toBe('$12K')
    expect(buildHomeWidgetSnapshot(input({ totalBalance: 1500000 })).totalText).toBe('$1,5M')
    expect(buildHomeWidgetSnapshot(input({ totalBalance: 2500000 })).totalText).toBe('$2,5M')
  })

  test('floors the daily allowance and rounds the balance for display', () => {
    const snapshot = buildHomeWidgetSnapshot(input({ perDay: 1234.5, totalBalance: 999.5 }))
    expect(snapshot.perDayText).toBe('$1.234')
    expect(snapshot.totalText).toBe('$1K')
  })

  test('preserves negative balances and shows the full shortfall', () => {
    const snapshot = buildHomeWidgetSnapshot(
      input({ status: 'short', available: -1200000, perDay: -240000, totalBalance: -1200000 }),
    )
    expect(snapshot.perDayText).toBe('$1.200.000')
    expect(snapshot.perDayCaption).toBe('Faltante')
    expect(snapshot.totalText).toBe('-$1,2M')
  })

  test('no invented payday or daily allowance without a cycle', () => {
    const snapshot = buildHomeWidgetSnapshot(input({ estimatedCycle: true }))
    expect(snapshot.perDayCaption).toBe('Saldo actual')
    expect(snapshot.perDayText).toBe('$4.800.000')
    expect(snapshot.daysText).toBe('Sin fecha')
    expect(snapshot.future).toEqual([])
    expect(snapshot.chart).toEqual([])
    expect(buildHomeWidgetSnapshot(input({ daysUntilNextPayday: 1 })).perDayCaption).toBe(
      'para hoy',
    )
  })

  test('normalizes invalid amounts to zero', () => {
    const snapshot = buildHomeWidgetSnapshot(
      input({ perDay: Number.NaN, totalBalance: Number.POSITIVE_INFINITY }),
    )
    expect(snapshot.perDayText).toBe('$0')
    expect(snapshot.totalText).toBe('$0')
  })

  test('hideAmounts masks both amounts and changes the caption', () => {
    const snapshot = buildHomeWidgetSnapshot(input({ hideAmounts: true }))
    expect(snapshot.hideAmounts).toBe(true)
    expect(snapshot.perDayText).toBe('•••••')
    expect(snapshot.totalText).toBe('•••••')
    expect(snapshot.perDayCaption).toBe('Montos ocultos')
    // Hiding amounts never hides the payday or the status.
    expect(snapshot.paydayText).toBe('Próximo pago: 30 Dic')
    expect(snapshot.daysText).toBe('5 días')
    expect(snapshot.statusLabel).toBe('Sano')
  })

  test('defaults hideAmounts to false', () => {
    const snapshot = buildHomeWidgetSnapshot(input())
    expect(snapshot.hideAmounts).toBe(false)
    expect(snapshot.perDayCaption).toBe('por día')
  })

  test('maps each status to its label and tone', () => {
    const cases: Array<[SafeToSpendStatus, string]> = [
      ['ok', 'Sano'],
      ['tight', 'Ajustado'],
      ['short', 'Corto'],
    ]
    for (const [status, label] of cases) {
      const snapshot = buildHomeWidgetSnapshot(input({ status }))
      expect(snapshot.statusTone).toBe(status)
      expect(snapshot.statusLabel).toBe(label)
    }
  })

  test('daysText covers zero, one and many days', () => {
    expect(buildHomeWidgetSnapshot(input({ daysUntilNextPayday: 0 })).daysText).toBe('hoy')
    expect(buildHomeWidgetSnapshot(input({ daysUntilNextPayday: 1 })).daysText).toBe('1 día')
    expect(buildHomeWidgetSnapshot(input({ daysUntilNextPayday: 2 })).daysText).toBe('2 días')
    expect(buildHomeWidgetSnapshot(input({ daysUntilNextPayday: 17 })).daysText).toBe('17 días')
  })

  test('rounds fractional and negative days', () => {
    expect(buildHomeWidgetSnapshot(input({ daysUntilNextPayday: 0.4 })).daysText).toBe('hoy')
    expect(buildHomeWidgetSnapshot(input({ daysUntilNextPayday: 1.6 })).daysText).toBe('2 días')
    expect(buildHomeWidgetSnapshot(input({ daysUntilNextPayday: -3 })).daysText).toBe('hoy')
  })

  test('formats the next payday with a known date', () => {
    expect(buildHomeWidgetSnapshot(input({ nextPaydayISO: '2026-01-15' })).paydayText).toBe(
      'Próximo pago: 15 Ene',
    )
    expect(buildHomeWidgetSnapshot(input({ nextPaydayISO: '2027-12-02' })).paydayText).toBe(
      'Próximo pago: 02 Dic',
    )
  })

  test('uses the injected clock for updatedAtText', () => {
    expect(
      buildHomeWidgetSnapshot(input({ now: new Date(2026, 0, 15, 18, 7) })).updatedAtText,
    ).toBe('Actualizado 18:07')
    expect(buildHomeWidgetSnapshot(input({ now: new Date(2026, 5, 1, 0, 5) })).updatedAtText).toBe(
      'Actualizado 00:05',
    )
  })

  function point(
    dateISO: string,
    total: number,
    pocketBalances: Record<string, number> = {},
  ): DailyProjectionPoint {
    return {
      dateISO,
      operatingBalance: total,
      remuneratedBalance: 0,
      pocketBalances,
      total,
      belowFloor: false,
    }
  }

  function commitment(overrides: Partial<Commitment> = {}): Commitment {
    return {
      id: 'c1',
      key: 'k1',
      dateISO: '2026-12-18',
      scheduledDateISO: '2026-12-18',
      title: 'Arriendo',
      category: 'Vivienda',
      amount: 900000,
      direction: 'out',
      source: 'rule',
      status: 'pending',
      pocketId: 'operating',
      ...overrides,
    }
  }

  test('stamps the V2 schema version', () => {
    expect(HOME_WIDGET_SCHEMA_VERSION).toBe(2)
    expect(buildHomeWidgetSnapshot(input()).schemaVersion).toBe(HOME_WIDGET_SCHEMA_VERSION)
    expect(JSON.parse(JSON.stringify(buildHomeWidgetSnapshot(input()))).schemaVersion).toBe(2)
  })

  test('normalizes the chart series and rejects flat or short ones', () => {
    expect(normalizedChartSeries([100, 50, 80, 20])).toEqual([100, 38, 75, 0])
    expect(normalizedChartSeries([5, 5, 5])).toEqual([])
    expect(normalizedChartSeries([1, 2])).toEqual([])
    expect(normalizedChartSeries([100, Number.NaN, 20, 60])).toEqual([100, 0, 50])
  })

  test('builds the chart from projected totals until the next payday', () => {
    const points = [
      point('2026-12-08', 1000000),
      point('2026-12-09', 1000000),
      point('2026-12-10', 700000),
      point('2026-12-11', 700000),
      point('2026-12-12', 400000),
      point('2026-12-13', 400000),
    ]
    const snapshot = buildHomeWidgetSnapshot(input({ points, nextPaydayISO: '2026-12-13' }))
    // The payday point itself (end-of-day, salary already in) is excluded.
    expect(snapshot.chart).toEqual([100, 100, 50, 50, 0])
  })

  test('projectedChartSeries draws the same wave for the Hoy hero card', () => {
    const points = [
      point('2026-12-09', 999999),
      point('2026-12-10', 700000),
      point('2026-12-11', 1000000),
      point('2026-12-12', 400000),
      point('2026-12-13', 4000000),
    ]
    // Excludes before-today and the payday (salary-in) points, sorts by date.
    expect(projectedChartSeries(points, '2026-12-10', '2026-12-13')).toEqual([50, 100, 0])
    expect(projectedChartSeries(points, '2026-12-13', '2026-12-10')).toEqual([])
    expect(projectedChartSeries(points.slice(0, 2), '2026-12-10', '2026-12-13')).toEqual([])
  })

  test('lists the next payments soonest first, skipping non-cash and paid ones', () => {
    const snapshot = buildHomeWidgetSnapshot(
      input({
        commitments: [
          commitment({
            id: 'a',
            title: 'Arriendo',
            amount: 900000,
            dateISO: '2026-12-18',
            scheduledDateISO: '2026-12-18',
          }),
          commitment({ id: 'b', title: 'Salario', direction: 'in', amount: 3000000 }),
          commitment({
            id: 'c',
            title: 'Luz',
            amount: 120000,
            dateISO: '2026-12-10',
            scheduledDateISO: '2026-12-10',
          }),
          commitment({
            id: 'd',
            title: 'Pagado',
            status: 'paid',
            dateISO: '2026-12-09',
            scheduledDateISO: '2026-12-09',
          }),
          commitment({
            id: 'e',
            title: 'Compra',
            source: 'card_purchase',
            dateISO: '2026-12-08',
            scheduledDateISO: '2026-12-08',
          }),
          commitment({
            id: 'f',
            title: 'Meta',
            pocketId: 'goal-pocket',
            dateISO: '2026-12-09',
            scheduledDateISO: '2026-12-09',
          }),
        ],
        goalPocketIds: ['goal-pocket'],
      }),
    )
    expect(snapshot.nextPayments).toEqual([
      { amountText: '$900K', detailText: 'Meta · Mañana' },
      { amountText: '$120K', detailText: 'Luz · 10 Dic' },
    ])
  })

  test('computes cycle progress and breakdown lines', () => {
    const snapshot = buildHomeWidgetSnapshot(
      input({
        previousPaydayISO: '2026-12-01',
        goalReserved: 1200000,
        floor: 200000,
        committed: 900000,
      }),
    )
    expect(snapshot.cycleProgressPct).toBe(24)
    expect(snapshot.breakdownLines).toEqual([
      'Metas apartadas −$1,2M',
      'Reserva −$200K',
      'Pagos pendientes −$900K',
    ])
  })

  test('precomputes future days across a payday without new movements', () => {
    const points: DailyProjectionPoint[] = []
    for (let day = 11; day <= 20; day += 1) {
      points.push(
        point(`2026-12-${String(day).padStart(2, '0')}`, day >= 15 ? 2000000 : 1000000, {
          goal: 100000,
        }),
      )
    }
    const snapshot = buildHomeWidgetSnapshot(
      input({
        now: new Date(2026, 11, 11, 9, 0),
        todayISO: '2026-12-11',
        nextPaydayISO: '2026-12-15',
        points,
        commitments: [
          commitment({
            title: 'Arriendo',
            amount: 250000,
            dateISO: '2026-12-20',
            scheduledDateISO: '2026-12-20',
          }),
        ],
        goalPocketIds: ['goal'],
        floor: 100000,
        upcomingPaydaysISO: ['2026-12-15', '2026-12-30'],
        previousPaydaysISO: ['2026-12-01'],
      }),
    )
    expect(snapshot.future).toHaveLength(6)
    expect(snapshot.future.find((day) => day.dateISO === '2026-12-15')?.cycleProgressPct).toBe(0)
    expect(snapshot.future.find((day) => day.dateISO === '2026-12-15')?.perDayText).toBe('$800.000')
    const afterPayday = snapshot.future.find((day) => day.dateISO === '2026-12-16')
    expect(afterPayday?.paydayText).toBe('Próximo pago: 30 Dic')
    expect(afterPayday?.daysText).toBe('14 días')
    expect(afterPayday?.perDayText).toBe('$110.714')
    expect(afterPayday?.statusLabel).toBe('Proyección')
    expect(afterPayday?.cycleProgressPct).toBe(7)
    expect(afterPayday?.statusTone).toBe('ok')
  })

  test('cycle progress restarts on the scheduled date regardless of cash timing', () => {
    for (const nextPaydayISO of ['2026-12-15', '2026-12-30']) {
      const snapshot = buildHomeWidgetSnapshot(
        input({
          todayISO: '2026-12-15',
          previousPaydayISO: '2026-11-30',
          nextPaydayISO,
          calendarPaydaysISO: ['2026-12-15', '2026-12-30'],
        }),
      )
      expect(snapshot.cycleProgressPct).toBe(0)
    }
  })

  test('a goal-funded bill leaves the same shortfall before, on and after its due date', () => {
    const snapshot = buildHomeWidgetSnapshot(
      input({
        points: [
          point('2026-12-08', 450000, { goal: 100000 }),
          point('2026-12-09', 450000, { goal: 100000 }),
          point('2026-12-10', -450000, { goal: -800000 }),
          point('2026-12-11', -450000, { goal: -800000 }),
        ],
        commitments: [
          commitment({ pocketId: 'goal', dateISO: '2026-12-10', scheduledDateISO: '2026-12-10' }),
        ],
        goalPocketIds: ['goal'],
        floor: 0,
      }),
    )
    expect(snapshot.future).toHaveLength(3)
    for (const day of snapshot.future) {
      expect(day.perDayCaption).toBe('Faltante')
      expect(day.perDayText).toBe('$450.000')
      expect(day.breakdownLines[0]).toBe('Metas apartadas $0')
    }
    expect(snapshot.future[1]?.nextPayments[0]?.detailText).toBe('Arriendo · Hoy')
    expect(snapshot.future[2]?.nextPayments).toEqual([])
  })

  test('hiding amounts drops the chart and masks payments and breakdown', () => {
    const snapshot = buildHomeWidgetSnapshot(
      input({
        hideAmounts: true,
        points: [
          point('2026-12-08', 1000000),
          point('2026-12-09', 500000),
          point('2026-12-10', 100000),
        ],
        nextPaydayISO: '2026-12-10',
        commitments: [commitment()],
        goalReserved: 100000,
        floor: 50000,
        committed: 200000,
      }),
    )
    expect(snapshot.chart).toEqual([])
    expect(snapshot.nextPayments[0]?.amountText).toBe('•••••')
    expect(snapshot.nextPayments[0]?.detailText).toContain('Arriendo')
    expect(snapshot.breakdownLines[0]).toContain('•••••')
  })

  test('excludes uncollected pre-payday inflows from future opening balances while keeping payday salary', () => {
    const points: DailyProjectionPoint[] = [
      // End-of-day balances already include overdue (500K on Dec 10), pending pre-payday (200K on Dec 12), and salary (3M on Dec 14).
      point('2026-12-10', 1_500_000),
      point('2026-12-11', 1_500_000),
      point('2026-12-12', 1_700_000),
      point('2026-12-13', 1_700_000),
      point('2026-12-14', 4_700_000),
      point('2026-12-15', 4_700_000),
      point('2026-12-16', 4_700_000),
    ]
    const snapshot = buildHomeWidgetSnapshot(
      input({
        now: new Date(2026, 11, 10, 9, 0),
        todayISO: '2026-12-10',
        nextPaydayISO: '2026-12-14',
        daysUntilNextPayday: 4,
        totalBalance: 1_000_000,
        available: 1_000_000,
        perDay: 250_000,
        points,
        commitments: [
          commitment({
            id: 'overdue-in',
            title: 'Saldo pendiente prima',
            direction: 'in',
            source: 'rule',
            status: 'overdue',
            amount: 500_000,
            dateISO: '2026-12-10',
            scheduledDateISO: '2026-12-09',
          }),
          commitment({
            id: 'pending-rec',
            title: 'Préstamo amigo',
            direction: 'in',
            source: 'receivable',
            status: 'pending',
            amount: 200_000,
            dateISO: '2026-12-12',
            scheduledDateISO: '2026-12-12',
          }),
          commitment({
            id: 'salary',
            title: 'Salario',
            direction: 'in',
            source: 'rule',
            status: 'pending',
            amount: 3_000_000,
            dateISO: '2026-12-14',
            scheduledDateISO: '2026-12-14',
          }),
        ],
        floor: 0,
        upcomingPaydaysISO: ['2026-12-14', '2026-12-28'],
        previousPaydaysISO: ['2026-11-30'],
      }),
    )

    // Dec 11: opening 1.5M minus 500K overdue uncollected = 1M over 3 days ($333.333/day)
    const dec11 = snapshot.future.find((d) => d.dateISO === '2026-12-11')
    expect(dec11?.totalText).toBe('$1M')
    expect(dec11?.perDayText).toBe('$333.333')

    // Dec 13: opening 1.7M minus 500K overdue minus 200K pending pre-payday = 1M over 1 day ($1.000.000)
    const dec13 = snapshot.future.find((d) => d.dateISO === '2026-12-13')
    expect(dec13?.totalText).toBe('$1M')
    expect(dec13?.perDayText).toBe('$1.000.000')

    // Dec 15 (after payday): opening 4.7M minus 500K overdue minus 200K pending pre-payday = 4M (salary of 3M stays included) over 13 days
    const dec15 = snapshot.future.find((d) => d.dateISO === '2026-12-15')
    expect(dec15?.totalText).toBe('$4M')
    expect(dec15?.perDayText).toBe('$307.692')
  })

  test('today shows remainingToday captions when discretionary spending occurred', () => {
    const within = buildHomeWidgetSnapshot(
      input({
        available: 470_000,
        perDay: 50_000,
        remainingToday: 20_000,
        spentToday: 30_000,
        totalBalance: 470_000,
        daysUntilNextPayday: 10,
      }),
    )
    expect(within.perDayText).toBe('$20.000')
    expect(within.perDayCaption).toBe('queda hoy')

    const over = buildHomeWidgetSnapshot(
      input({
        available: 420_000,
        perDay: 50_000,
        remainingToday: -30_000,
        spentToday: 80_000,
        totalBalance: 420_000,
        daysUntilNextPayday: 10,
      }),
    )
    expect(over.perDayText).toBe('$30.000')
    expect(over.perDayCaption).toBe('de más hoy')
  })
})
