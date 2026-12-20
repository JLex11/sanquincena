import { expect, test } from 'bun:test'
import type { DailyProjectionPoint, TimelineEvent } from '../../../domain/types'
import { planDay } from '../planDay'

function points(...values: number[]): DailyProjectionPoint[] {
  return values.map((total, index) => ({
    dateISO: `2026-01-0${index + 1}`,
    operatingBalance: total,
    remuneratedBalance: 0,
    pocketBalances: { operating: total },
    belowFloor: total < 0,
    total,
  }))
}

function event(balanceAfter: number, options: Partial<TimelineEvent> = {}): TimelineEvent {
  return {
    id: 'rent',
    key: 'rent',
    dateISO: '2026-01-01',
    scheduledDateISO: '2026-01-01',
    originalDateISO: '2026-01-01',
    source: 'rule',
    kind: 'expense',
    title: 'Arriendo',
    category: 'Vivienda',
    amount: -1000,
    pocketId: 'operating',
    paid: false,
    skipped: false,
    isException: false,
    balanceAfter,
    ...options,
  }
}

test('hoy compara el cierre con la caja real y solo cuenta el impacto pendiente', () => {
  expect(planDay([], 0, 0, [], false)).toBeNull()
  expect(planDay(points(500), 1, 0, [], false)).toBeNull()
  const events = [
    event(700, { paid: true }),
    event(700, { skipped: true }),
    event(700, { kind: 'transfer', source: 'transfer' }),
    event(700, { source: 'card_purchase' }),
    event(-100, { remainingAmount: -800 }),
  ]
  expect(planDay(points(-100), 0, 700, events, false)).toEqual({ change: -800, label: 'Arriendo' })
})

test('compensa ingresos y gastos y distingue los rendimientos del movimiento principal', () => {
  const interest = event(1005, { source: 'yield', kind: 'income', amount: 5 })
  expect(planDay(points(1005), 0, 1000, [interest], false)).toEqual({
    change: 5,
    label: 'Rendimientos',
  })
  expect(planDay(points(1005), 0, 2000, [event(1000), interest], false)).toEqual({
    change: -995,
    label: 'Arriendo y rendimientos',
  })
  expect(
    planDay(points(1000), 0, 1000, [event(0), event(1000, { kind: 'income' })], false),
  ).toEqual({ change: 0, label: '2 movimientos' })
})

test('compara el gasto habitual de cada día sin volver a restar lo de ayer', () => {
  const original = points(2000, 2000, 1000, 1005, 1005)
  const displayed = points(2000, 1900, 900, 805, 805)
  const selected = (index: number, events: TimelineEvent[] = []) =>
    planDay(displayed, index, 2000, events, true, original)
  expect(selected(1)).toEqual({ change: -100, label: 'Gasto estimado' })
  expect(selected(2, [event(1000, { dateISO: '2026-01-03' })])).toEqual({
    change: -1000,
    label: 'Arriendo',
  })
  expect(
    selected(3, [event(1005, { dateISO: '2026-01-04', kind: 'income', source: 'yield' })]),
  ).toEqual({ change: -95, label: 'Rendimientos y gasto estimado' })
  expect(selected(4)).toEqual({ change: 0, label: 'Sin cambios' })
  expect(selected(2)).toEqual({ change: -1000, label: 'Cambio previsto' })
})
