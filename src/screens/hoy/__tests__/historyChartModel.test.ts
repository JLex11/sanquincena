import { expect, test } from 'bun:test'
import type { ThemePalette } from '../../../theme/tokens'
import {
  historyCategoryColor,
  historyCategorySegments,
  historyComparison,
  historyDailyChart,
  previousMonth,
} from '../historyChartModel'
import type { HistoryRow } from '../movementHistory'

const today = '2026-12-10'

// The tokens module pulls the native runtime, so the tests use a plain palette stub.
const palette = {
  primary: '#006950',
  warning: '#8A5A00',
  accent: '#7B4FA6',
  outline: '#5F6B66',
  secondary: '#3D5AFE',
  tertiary: '#C2185B',
} as ThemePalette

function row(
  date: string,
  economicAmount: number,
  overrides: Partial<HistoryRow> = {},
): HistoryRow {
  return {
    id: `${date}-${economicAmount}`,
    recurring: false,
    debtGroupId: undefined,
    date,
    title: 'Movimiento',
    category: 'Otros',
    account: '',
    breakdown: undefined,
    amount: economicAmount,
    economicAmount,
    receivableId: undefined,
    refund: undefined,
    occurrenceKey: undefined,
    search: '',
    ...overrides,
  }
}

const quincena = { startISO: '2026-12-01', endISO: '2026-12-15' }

test('reparte ingresos y gastos por día y recorta el rango de la quincena al día de hoy', () => {
  const chart = historyDailyChart(
    [
      row('2026-12-01', 2_500_000, { category: 'Nómina' }),
      row('2026-12-05', -500_000),
      row('2026-12-05', -120_000),
      row('2026-12-20', -900_000),
    ],
    quincena,
    today,
  )
  expect(chart?.days.map((day) => day.dateISO)).toHaveLength(10)
  expect(chart?.days[0]).toEqual({ dateISO: '2026-12-01', income: 2_500_000, expense: 0 })
  expect(chart?.days[4]).toEqual({ dateISO: '2026-12-05', income: 0, expense: 620_000 })
  expect(chart?.incomeTotal).toBe(2_500_000)
  expect(chart?.expenseTotal).toBe(620_000)
  expect(chart?.peak).toBe(2_500_000)
})

test('usa el mes completo sin inventar días futuros y descarta filas fuera del rango', () => {
  const chart = historyDailyChart(
    [row('2026-11-30', -10_000), row('2026-12-09', -45_000)],
    '2026-12',
    today,
  )
  expect(chart?.days.map((day) => day.dateISO)).toHaveLength(10)
  expect(chart?.days[0]).toEqual({ dateISO: '2026-12-01', income: 0, expense: 0 })
  expect(chart?.days[8]).toEqual({ dateISO: '2026-12-09', income: 0, expense: 45_000 })
  expect(chart?.peak).toBe(45_000)
})

test('devuelve null para «Todos los meses» y para rangos que ya terminaron antes de empezar', () => {
  expect(historyDailyChart([row(today, -1_000)], 'all', today)).toBeNull()
  expect(historyDailyChart([], { startISO: '2026-12-20', endISO: '2026-12-15' }, today)).toBeNull()
})

test('los reembolsos no cuentan como ingreso y dejan el pico en cero', () => {
  const chart = historyDailyChart([row(today, 0, { refund: 5_000, amount: 0 })], quincena, today)
  expect(chart?.peak).toBe(0)
  expect(chart?.incomeTotal).toBe(0)
})

test('compara los gastos con el período anterior solo cuando ambos tienen gastos', () => {
  expect(historyComparison({ expenses: 600_000 }, { expenses: 500_000 })?.expensesPercent).toBe(20)
  expect(historyComparison({ expenses: 400_000 }, { expenses: 500_000 })?.expensesPercent).toBe(-20)
  expect(historyComparison({ expenses: 500_000 }, undefined)).toBeUndefined()
  expect(historyComparison({ expenses: 500_000 }, { expenses: 0 })).toBeUndefined()
  expect(historyComparison({ expenses: 0 }, { expenses: 500_000 })).toBeUndefined()
})

test('calcula el mes anterior cruzando el año', () => {
  expect(previousMonth('2026-12')).toBe('2026-11')
  expect(previousMonth('2026-01')).toBe('2025-12')
})

test('reparte las categorías de gasto por su porción, sin los ingresos', () => {
  const segments = historyCategorySegments([
    row('2026-12-01', -300_000, { category: 'Alimentación' }),
    row('2026-12-02', -100_000, { category: 'Transporte' }),
    row('2026-12-03', 900_000, { category: 'Nómina' }),
  ])
  expect(segments).toEqual([
    { category: 'Alimentación', amount: 300_000, share: '75 %' },
    { category: 'Transporte', amount: 100_000, share: '25 %' },
  ])
  expect(historyCategorySegments([row(today, 500_000)])).toEqual([])
})

test('asigna un color estable y válido a cada categoría', () => {
  const allowed = Object.values(palette)
  const first = historyCategoryColor(palette, 'Alimentación')
  expect(first).toBe(historyCategoryColor(palette, 'Alimentación'))
  expect(allowed).toContain(first)
  expect(allowed).toContain(historyCategoryColor(palette, 'Transporte'))
})
