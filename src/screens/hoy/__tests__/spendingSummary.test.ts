import { expect, test } from 'bun:test'
import type { SafeToSpendResult } from '../../../domain/safeToSpend'
import { spendingSummary } from '../spendingSummary'

const tomorrow: SafeToSpendResult = {
  source: 'detected',
  daysUntilNextPayday: 1,
  nextPaydayISO: '2026-12-15',
  totalBalance: 350_000,
  goalReserved: 0,
  floor: 0,
  committed: 0,
  available: 350_000,
  perDay: 350_000,
  status: 'ok',
  topCommitments: [],
}

test('un día o menos muestra el disponible de hoy, sin repetir el saldo ni inventar otro pago', () => {
  expect(spendingSummary(tomorrow)).toEqual({
    label: 'Disponible para hoy',
    amount: 350_000,
    payday: 'Te pagan mañana',
    rows: [{ id: 'saldo', label: 'Saldo actual', amount: 350_000 }],
  })
  expect(spendingSummary({ ...tomorrow, daysUntilNextPayday: 0 })).toMatchObject({
    label: 'Disponible para hoy',
    payday: 'Ingreso previsto hoy',
  })
})

test('una fecha estimada no convierte una proyección en un límite ni en un déficit', () => {
  const summary = spendingSummary({
    ...tomorrow,
    source: 'estimated',
    status: 'short',
    committed: 900_000,
    available: -550_000,
    perDay: -550_000,
  })
  expect(summary).toEqual({ label: 'Saldo actual', amount: 350_000, payday: null, rows: [] })
})

test('solo se presentan las partidas que explican el disponible y los días usados', () => {
  const summary = spendingSummary({
    ...tomorrow,
    source: 'manual',
    daysUntilNextPayday: 10,
    floor: 50_000,
    committed: 100_000,
    available: 200_000,
    perDay: 20_000,
  })
  expect(summary.label).toBe('Puedes gastar al día')
  expect(summary.amount).toBe(20_000)
  expect(summary.payday).toContain('10 días')
  expect(summary.rows.map((row) => row.amount)).toEqual([350_000, -50_000, -100_000, 200_000])
  expect(summary.rows[2]?.label).toBe('Pagos hasta el 15 Dic')
  expect(summary.rows[3]?.label).toBe('Disponible para 10 días')
})

test('el faltante se expresa en pesos, no como un tope diario de cero', () => {
  const summary = spendingSummary({
    ...tomorrow,
    daysUntilNextPayday: 7,
    goalReserved: 80_000,
    committed: 340_000,
    available: -70_000,
    perDay: -10_000,
    status: 'short',
  })
  expect(summary).toMatchObject({ label: 'Te faltan', amount: 70_000 })
  expect(summary.rows.map((row) => row.amount)).toEqual([350_000, -80_000, -340_000, 70_000])
  expect(summary.rows[3]?.label).toBe('Faltante')
})

test('en día de cobro se separa el saldo actual de los compromisos de hoy', () => {
  const summary = spendingSummary({
    ...tomorrow,
    daysUntilNextPayday: 0,
    totalBalance: 332_000,
    committed: 25_000,
    available: 307_000,
    perDay: 307_000,
  })
  expect(summary.amount).toBe(307_000)
  expect(summary.rows).toEqual([
    { id: 'saldo', label: 'Saldo actual', amount: 332_000 },
    { id: 'pagos', label: 'Pagos de hoy', amount: -25_000 },
    { id: 'disponible', label: 'Disponible para hoy', amount: 307_000 },
  ])
})
