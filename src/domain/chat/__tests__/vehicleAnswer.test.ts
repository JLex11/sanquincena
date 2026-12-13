import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { resolvePayCycle } from '../../payCycle'
import type { FinancialState, LedgerEntry, MovementRule, Vehicle } from '../../types'
import type { QuerySpec } from '../query/types'
import { buildVehicleAnswer } from '../query/vehicleAnswer'

const today = '2026-12-13'
const vehicle: Vehicle = { id: 'v', kind: 'moto', alias: 'Moto', createdAtISO: today }
const tax: MovementRule = {
  id: 'tax',
  vehicleId: 'v',
  vehicleExpenseKind: 'impuesto',
  title: 'Impuesto vehicular',
  kind: 'expense',
  active: true,
  category: 'Moto',
  amount: 198750,
  startDateISO: '2027-03-30',
  frequency: 'annual',
  pocketId: 'operating',
}
const soat: MovementRule = {
  ...tax,
  id: 'soat',
  vehicleExpenseKind: 'soat',
  title: 'SOAT',
  amount: 1072000,
  startDateISO: '2027-04-10',
}
const fuel: MovementRule = {
  ...tax,
  id: 'fuel',
  vehicleExpenseKind: 'gasolina',
  title: 'Gasolina',
  amount: 50000,
  frequency: 'monthly_buffer',
}
const state: FinancialState = {
  ...createEmptyFinancialState(today),
  vehicles: [vehicle],
  rules: [tax, soat, fuel],
}
const cycle = resolvePayCycle(state, [15, 30], today)
function answer(vehicleView: QuerySpec['vehicleView'], vehicleExpense?: string, data = state) {
  return buildVehicleAnswer({ kind: 'vehicle', vehicleView, vehicleExpense }, data, today, cycle)
}

test('vehicle contribution uses the supplied pay cycle and excludes routine costs', () => {
  const contribution = answer('contribution')
  expect(contribution).toMatchObject({
    kind: 'metric',
    amount: 162393,
    detail: {
      kind: 'vehicle',
      rows: [
        { id: 'tax', amount: 28393 },
        { id: 'soat', amount: 134000 },
      ],
    },
  })
  if (contribution.kind !== 'metric' || contribution.detail?.kind !== 'vehicle')
    throw Error('missing breakdown')
  expect(contribution.detail.rows[0]?.caption).toContain('7 cobros')
  expect(contribution.detail.rows[1]?.caption).toContain('8 cobros')
  expect(answer('contribution', 'soat')).toMatchObject({ amount: 134000 })
  expect(answer('average')).toMatchObject({ amount: 155896 })
  expect(answer('budget', 'gasolina')).toMatchObject({ amount: 50000 })
  expect(answer('dues')).toMatchObject({ amount: 1270750 })
  const estimated = buildVehicleAnswer(
    { kind: 'vehicle' },
    state,
    today,
    resolvePayCycle(state, undefined, today),
  )
  expect(estimated.kind === 'metric' && estimated.footnote).toContain('estimado')
})

test('overdue maintenance is separate from future paydays and recognizes custom titles', () => {
  const service: MovementRule = {
    ...tax,
    id: 'oil',
    title: 'Aceite y filtro',
    frequency: 'once',
    startDateISO: '2026-12-11',
    vehicleExpenseKind: 'mantenimiento',
    amount: 30000,
  }
  const data = { ...state, rules: [service, tax] }
  expect(answer('contribution', undefined, data)).toMatchObject({
    amount: 30000,
    secondary: { amount: 28393 },
  })
  const oil = answer('dues', 'cambio de aceite', data)
  expect(oil).toMatchObject({ amount: 30000 })
  expect(oil.kind === 'metric' && oil.caption).toContain('Venció')
  expect(answer('dues', 'llantas', data).kind).toBe('clarify')
})

test('a funded obligation is still due and surplus never covers another payment', () => {
  const data: FinancialState = {
    ...state,
    pockets: [
      ...state.pockets,
      { id: 'saved', name: 'Impuesto', balance: 220000, rateEA: 0, createdAtISO: today },
    ],
    goals: [
      {
        id: 'g',
        title: 'Impuesto',
        createdAtISO: today,
        status: 'active',
        vehicleRuleId: 'tax',
        pocketId: 'saved',
        targetAmount: tax.amount,
      },
    ],
  }
  expect(answer('saved', undefined, data)).toMatchObject({ amount: 220000 })
  expect(answer('remaining', undefined, data)).toMatchObject({ amount: soat.amount })
  expect(answer('contribution', 'impuesto', data)).toMatchObject({
    amount: 0,
    title: 'Dinero listo',
  })
  expect(answer('dues', 'impuesto', data)).toMatchObject({ amount: tax.amount })
})

test('paid expenses follow original vehicle labels after rule deletion and net out reversals', () => {
  const payment: LedgerEntry = {
    id: 'pay',
    vehicleId: vehicle.id,
    vehicleExpenseKind: 'gasolina',
    title: 'Tanqueo',
    category: 'Moto',
    amount: -80000,
    kind: 'rule_payment',
    effectiveDateISO: today,
    recordedDateISO: today,
    cashAffected: true,
    pocketDeltas: { operating: -80000 },
  }
  const data: FinancialState = {
    ...state,
    rules: [],
    ledger: [
      payment,
      { ...payment, id: 'undo', kind: 'rule_payment_reversal', amount: 20000 },
      { ...payment, id: 'old', effectiveDateISO: '2026-11-01' },
      { ...payment, id: 'other', vehicleId: 'other' },
      { ...payment, id: 'tax', vehicleExpenseKind: 'impuesto', title: 'Impuesto' },
    ],
  }
  expect(answer('spent_month', 'gasolina', data)).toMatchObject({ amount: 60000 })
  expect(answer('spent_year', 'gasolina', data)).toMatchObject({ amount: 140000 })
  expect(answer('spent_month', undefined, data)).toMatchObject({ amount: 140000 })
  expect(answer('spent_period', undefined, data).kind).toBe('clarify')
  expect(
    buildVehicleAnswer(
      {
        kind: 'vehicle',
        vehicleView: 'spent_period',
        period: {
          id: 'last_month',
          label: 'Noviembre',
          direction: 'past',
          startISO: '2026-11-01',
          endISO: '2026-11-30',
        },
      },
      data,
      today,
      cycle,
    ),
  ).toMatchObject({ amount: 80000 })
})

test('missing vehicle and empty schedules guide setup instead of inventing amounts', () => {
  expect(answer('contribution', undefined, createEmptyFinancialState(today)).kind).toBe('clarify')
  expect(answer('contribution', undefined, { ...state, rules: [fuel] }).kind).toBe('clarify')
})
