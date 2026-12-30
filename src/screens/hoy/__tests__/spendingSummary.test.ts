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
  dailyBase: 350_000,
  spentToday: 0,
  remainingToday: 350_000,
  futurePerDay: 0,
  perDay: 350_000,
  status: 'ok',
  topCommitments: [],
}

test('un día o menos muestra el disponible de hoy, sin repetir el saldo ni inventar otro pago', () => {
  expect(spendingSummary(tomorrow)).toEqual({
    label: 'Disponible para hoy',
    amount: 350_000,
    payday: 'Te pagan mañana',
    dailyNote: null,
    overDailyBudget: false,
    rows: [{ id: 'saldo', label: 'Saldo actual', amount: 350_000 }],
  })
  expect(spendingSummary({ ...tomorrow, daysUntilNextPayday: 0 })).toMatchObject({
    label: 'Disponible para hoy',
    payday: 'Ingreso previsto hoy',
    dailyNote: null,
    overDailyBudget: false,
  })
})

test('en el último día con gastos libres hoy agrega cuánto se gastó', () => {
  expect(
    spendingSummary({
      ...tomorrow,
      daysUntilNextPayday: 1,
      available: 320_000,
      dailyBase: 350_000,
      spentToday: 30_000,
      remainingToday: 320_000,
    }),
  ).toMatchObject({
    label: 'Disponible para hoy',
    amount: 320_000,
    dailyNote: 'Gastaste $30.000 hoy',
    overDailyBudget: false,
  })
})

test('una fecha estimada no convierte una proyección en un límite ni en un déficit', () => {
  const summary = spendingSummary({
    ...tomorrow,
    source: 'estimated',
    status: 'short',
    committed: 900_000,
    available: -550_000,
    dailyBase: -550_000,
    remainingToday: -550_000,
    futurePerDay: -550_000,
    perDay: -550_000,
  })
  expect(summary).toEqual({
    label: 'Saldo actual',
    amount: 350_000,
    payday: null,
    dailyNote: null,
    overDailyBudget: false,
    rows: [],
  })
})

test('solo se presentan las partidas que explican el disponible y los días usados', () => {
  const summary = spendingSummary({
    ...tomorrow,
    source: 'manual',
    daysUntilNextPayday: 10,
    floor: 50_000,
    committed: 100_000,
    available: 200_000,
    dailyBase: 20_000,
    spentToday: 0,
    remainingToday: 20_000,
    futurePerDay: 22_222,
    perDay: 20_000,
  })
  expect(summary.label).toBe('Puedes gastar hoy')
  expect(summary.amount).toBe(20_000)
  expect(summary.dailyNote).toBeNull()
  expect(summary.overDailyBudget).toBe(false)
  expect(summary.payday).toContain('10 días')
  expect(summary.rows.map((row) => row.amount)).toEqual([350_000, -50_000, -100_000, 200_000])
  expect(summary.rows[2]?.label).toBe('Pagos hasta el 15 Dic')
  expect(summary.rows[3]?.label).toBe('Disponible para 10 días')
})

test('con gastos libres dentro del cupo muestra lo que queda y el cupo estable en el subtítulo', () => {
  const summary = spendingSummary({
    ...tomorrow,
    daysUntilNextPayday: 10,
    available: 470_000,
    dailyBase: 50_000,
    spentToday: 30_000,
    remainingToday: 20_000,
    futurePerDay: 52_222,
    perDay: 50_000,
  })
  expect(summary).toMatchObject({
    label: 'Puedes gastar hoy',
    amount: 20_000,
    dailyNote: 'Cupo de $50.000/día · Gastaste $30.000 hoy',
    overDailyBudget: false,
  })
})

test('si te pasas del cupo diario muestra el exceso y el nuevo ritmo para los días restantes', () => {
  const multiDay = spendingSummary({
    ...tomorrow,
    daysUntilNextPayday: 10,
    available: 420_000,
    dailyBase: 50_000,
    spentToday: 80_000,
    remainingToday: -30_000,
    futurePerDay: 46_666,
    perDay: 50_000,
  })
  expect(multiDay).toMatchObject({
    label: 'Te pasaste hoy',
    amount: 30_000,
    dailyNote: 'Cupo de $50.000/día · Quedan $46.666/día para los próximos 9 días',
    overDailyBudget: true,
  })

  const oneDayLeft = spendingSummary({
    ...tomorrow,
    daysUntilNextPayday: 2,
    available: 20_000,
    dailyBase: 50_000,
    spentToday: 80_000,
    remainingToday: -30_000,
    futurePerDay: 20_000,
    perDay: 50_000,
  })
  expect(oneDayLeft).toMatchObject({
    label: 'Te pasaste hoy',
    amount: 30_000,
    dailyNote: 'Cupo de $50.000/día · Quedan $20.000 para mañana',
    overDailyBudget: true,
  })
})

test('el faltante se expresa en pesos, no como un tope diario de cero', () => {
  const summary = spendingSummary({
    ...tomorrow,
    daysUntilNextPayday: 7,
    goalReserved: 80_000,
    committed: 340_000,
    available: -70_000,
    dailyBase: -10_000,
    remainingToday: -70_000,
    futurePerDay: -70_000 / 6,
    perDay: -10_000,
    status: 'short',
  })
  expect(summary).toMatchObject({
    label: 'Te faltan',
    amount: 70_000,
    dailyNote: null,
    overDailyBudget: false,
  })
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
    dailyBase: 307_000,
    remainingToday: 307_000,
    perDay: 307_000,
  })
  expect(summary.amount).toBe(307_000)
  expect(summary.rows).toEqual([
    { id: 'saldo', label: 'Saldo actual', amount: 332_000 },
    { id: 'pagos', label: 'Pagos de hoy', amount: -25_000 },
    { id: 'disponible', label: 'Disponible para hoy', amount: 307_000 },
  ])
})

test('modo negocio usa lenguaje de caja y corte en lugar de empleado', () => {
  expect(
    spendingSummary({ ...tomorrow, daysUntilNextPayday: 0 }, { isBusiness: true }),
  ).toMatchObject({
    label: 'Disponible hoy',
    payday: 'Día de pagos hoy',
    dailyNote: null,
    overDailyBudget: false,
  })
  expect(
    spendingSummary(
      { ...tomorrow, daysUntilNextPayday: 1, spentToday: 40_000 },
      { isBusiness: true },
    ),
  ).toMatchObject({
    label: 'Disponible hoy',
    payday: 'Próximo corte mañana',
    dailyNote: 'Salidas de hoy: $40.000',
  })
  expect(
    spendingSummary(
      {
        ...tomorrow,
        daysUntilNextPayday: 10,
        available: 470_000,
        dailyBase: 50_000,
        spentToday: 30_000,
        remainingToday: 20_000,
      },
      { isBusiness: true },
    ),
  ).toMatchObject({
    label: 'Caja libre hoy',
    amount: 20_000,
    payday: 'Próximo corte el 15 Dic · 10 días',
    dailyNote: 'Ritmo de $50.000/día · Salidas de hoy: $30.000',
  })
  expect(
    spendingSummary(
      {
        ...tomorrow,
        daysUntilNextPayday: 10,
        available: 420_000,
        dailyBase: 50_000,
        spentToday: 80_000,
        remainingToday: -30_000,
        futurePerDay: 46_666,
      },
      { isBusiness: true },
    ),
  ).toMatchObject({
    label: 'Salidas altas hoy',
    amount: 30_000,
    dailyNote: 'Ritmo de $50.000/día · Quedan $46.666/día para los próximos 9 días',
    overDailyBudget: true,
  })
  expect(
    spendingSummary(
      { ...tomorrow, daysUntilNextPayday: 5, available: -70_000, status: 'short' },
      { isBusiness: true },
    ),
  ).toMatchObject({
    label: 'Faltan en caja',
    amount: 70_000,
  })
})
