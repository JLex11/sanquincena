import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { interpretChatMessage } from '../interpret'
import type { QuerySpec } from '../query/types'

const todayISO = '2026-12-13'
function ask(input: string, lastQuery?: QuerySpec) {
  const state = createEmptyFinancialState(todayISO)
  state.vehicles = [{ id: 'v', kind: 'moto', alias: 'Moto', createdAtISO: todayISO }]
  state.rules = [
    {
      id: 's',
      title: 'SOAT',
      kind: 'expense',
      vehicleId: 'v',
      vehicleExpenseKind: 'soat',
      frequency: 'annual',
      startDateISO: '2027-01-10',
      active: true,
      category: 'Moto',
      pocketId: 'operating',
      amount: 600000,
    },
  ]
  state.pockets.push({
    id: 'viaje',
    name: 'Viaje',
    balance: 100000,
    rateEA: 0,
    createdAtISO: todayISO,
    system: false,
  })
  state.goals = [
    {
      id: 'vac',
      title: 'Viaje',
      targetAmount: 500000,
      targetDateISO: '2027-01-10',
      pocketId: 'viaje',
      status: 'active',
      createdAtISO: todayISO,
    },
  ]
  return interpretChatMessage(input, { todayISO, state, lastQuery, payCycleDays: [17, 28] })
}

test('a vehicle conversation keeps the actual cycle, the expense and then the requested measure', () => {
  const first = ask('¿Cuánto aparto para mi moto?')
  expect(first.answer).toMatchObject({ kind: 'metric', amount: 300000 })
  const next = ask('¿Y el SOAT?', first.query)
  expect(next.query).toMatchObject({
    kind: 'vehicle',
    vehicleExpense: 'soat',
    vehicleView: 'contribution',
  })
  expect(next.answer).toMatchObject({ kind: 'metric', amount: 300000 })
  const dates = ask('¿Y cuándo vence?', next.query)
  expect(dates.answer).toMatchObject({ kind: 'metric', amount: 600000 })
  expect(dates.query?.vehicleView).toBe('dues')
  expect(ask('¿Y la técnico-mecánica?', dates.query).query?.vehicleExpense).toBe('tecnomecanica')
  const spent = ask('¿Cuánto gasté en mi moto este mes?', dates.query)
  expect(ask('¿Y el mes pasado?', spent.query).query?.period?.startISO).toBe('2026-11-01')
  const payment = ask('Pagué 200 mil por el SOAT', next.query)
  expect(payment.query).toBeUndefined()
  expect(payment.parsed.intent).toBe('create_movement')
})

test('a specific goal stays selected while asking about its contribution, pace and balance', () => {
  const goal = ask('¿Cómo va mi meta de viaje?')
  expect(goal.answer).toMatchObject({ kind: 'metric', title: 'Viaje', amount: 400000 })
  expect(ask('¿Cuánto debo aportar?', goal.query).answer).toMatchObject({
    kind: 'metric',
    amount: 200000,
  })
  expect(ask('¿Y un cobro antes?', goal.query).answer).toMatchObject({
    kind: 'metric',
    amount: 400000,
  })
  expect(ask('¿Cuánto llevo?', goal.query).answer).toMatchObject({ kind: 'metric', amount: 100000 })
  expect(ask('¿Cuánto gasté este mes?', goal.query).query?.kind).toBe('movements')
})
