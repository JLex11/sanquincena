import { expect, test } from 'bun:test'
import type { SafeToSpendResult } from '../../../domain/safeToSpend'
import type { ThemePalette } from '../../../theme/tokens'
import { colchonDisponibleColor, colchonDisponibleSegments } from '../colchonDisponibleModel'
import { spendingSummary } from '../spendingSummary'

// The tokens module pulls the native runtime, so the tests use a plain palette stub.
const palette = {
  primary: '#006950',
  warning: '#8A5A00',
  tertiary: '#9A3F35',
  onSurfaceVariant: '#5D5D5D',
} as ThemePalette

function safeResult(overrides: Partial<SafeToSpendResult> = {}): SafeToSpendResult {
  return {
    source: 'manual',
    daysUntilNextPayday: 10,
    nextPaydayISO: '2026-12-15',
    totalBalance: 350_000,
    goalReserved: 0,
    floor: 0,
    committed: 0,
    available: 350_000,
    dailyBase: 35_000,
    spentToday: 0,
    remainingToday: 35_000,
    futurePerDay: 38_888,
    perDay: 35_000,
    status: 'ok',
    topCommitments: [],
    ...overrides,
  }
}

test('la barra reparte exactamente las filas que lista el desglose, en su orden', () => {
  const summary = spendingSummary(
    safeResult({
      goalReserved: 120_000,
      floor: 50_000,
      committed: 80_000,
      available: 100_000,
      perDay: 10_000,
    }),
  )
  expect(colchonDisponibleSegments(summary.rows)).toEqual([
    { id: 'metas', rowIndex: 1, balance: 120_000, label: 'Metas' },
    { id: 'colchon', rowIndex: 2, balance: 50_000, label: 'Reserva' },
    { id: 'pagos', rowIndex: 3, balance: 80_000, label: 'Pagos hasta el 15 Dic' },
    { id: 'disponible', rowIndex: 4, balance: 100_000, label: 'Disponible para 10 días' },
  ])
})

test('los segmentos suman el saldo actual: el reparto cierra contra la fila del saldo', () => {
  const summary = spendingSummary(
    safeResult({
      goalReserved: 120_000,
      floor: 50_000,
      committed: 80_000,
      available: 100_000,
    }),
  )
  const segments = colchonDisponibleSegments(summary.rows)
  expect(segments?.reduce((sum, segment) => sum + segment.balance, 0)).toBe(summary.rows[0]?.amount)
})

test('las deducciones en cero se omiten igual que en las filas', () => {
  const summary = spendingSummary(
    safeResult({ goalReserved: 0, floor: 50_000, committed: 0, available: 300_000 }),
  )
  expect(summary.rows.map((row) => row.id)).toEqual(['saldo', 'colchon', 'disponible'])
  expect(colchonDisponibleSegments(summary.rows)).toEqual([
    { id: 'colchon', rowIndex: 1, balance: 50_000, label: 'Reserva' },
    { id: 'disponible', rowIndex: 2, balance: 300_000, label: 'Disponible para 10 días' },
  ])
})

test('sin deducciones listadas no hay barra que reflejar', () => {
  const summary = spendingSummary(safeResult({ available: 350_000 }))
  expect(summary.rows.map((row) => row.id)).toEqual(['saldo'])
  expect(colchonDisponibleSegments(summary.rows)).toBeNull()
})

test('con faltante no hay barra: el saldo no cubre las deducciones y no hay libre', () => {
  const summary = spendingSummary(
    safeResult({
      goalReserved: 80_000,
      committed: 340_000,
      available: -70_000,
      perDay: -10_000,
      status: 'short',
    }),
  )
  expect(summary.rows.at(-1)?.id).toBe('faltante')
  expect(colchonDisponibleSegments(summary.rows)).toBeNull()
})

test('disponible en cero deja la barra solo con las deducciones', () => {
  const summary = spendingSummary(
    safeResult({ goalReserved: 120_000, committed: 230_000, available: 0, perDay: 0 }),
  )
  expect(summary.rows.at(-1)?.amount).toBe(0)
  expect(colchonDisponibleSegments(summary.rows)).toEqual([
    { id: 'metas', rowIndex: 1, balance: 120_000, label: 'Metas' },
    { id: 'pagos', rowIndex: 2, balance: 230_000, label: 'Pagos hasta el 15 Dic' },
  ])
})

test('cada concepto mantiene su color estable y los cuatro son distinguibles', () => {
  expect(colchonDisponibleColor(palette, 'colchon')).toBe(palette.warning)
  expect(colchonDisponibleColor(palette, 'disponible')).toBe(palette.primary)
  expect(colchonDisponibleColor(palette, 'metas')).toBe(palette.tertiary)
  expect(colchonDisponibleColor(palette, 'pagos')).toBe(palette.onSurfaceVariant)
  const ids = ['metas', 'colchon', 'pagos', 'disponible'] as const
  expect(new Set(ids.map((id) => colchonDisponibleColor(palette, id))).size).toBe(ids.length)
})
