import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { resolvePayCycle } from '../../payCycle'
import type { Goal } from '../../types'
import { buildGoalAnswer } from '../query/goalAnswer'
import type { QuerySpec } from '../query/types'

const today = '2026-12-13'

function fixture() {
  const state = createEmptyFinancialState(today)
  function add(title: string, saved: number, overrides: Partial<Goal> = {}) {
    const id = String(state.pockets.length)
    const pocketId = `p-${id}`
    state.pockets.push({
      id: pocketId,
      name: title,
      balance: saved,
      rateEA: 0,
      system: false,
      createdAtISO: today,
    })
    const goal: Goal = {
      id,
      pocketId,
      title,
      status: 'active',
      targetAmount: 100_000,
      targetDateISO: '2027-01-15',
      createdAtISO: today,
      ...overrides,
    }
    state.goals?.push(goal)
    return goal
  }
  function query(spec: Partial<QuerySpec> = {}, date = today, days: number[] = [15, 30]) {
    return buildGoalAnswer(
      { kind: 'goals', ...spec },
      state,
      date,
      resolvePayCycle(state, days, date),
    )
  }
  return { state, add, query }
}

test('overview sums per-goal gaps without applying a surplus to a different pocket', () => {
  const { add, query } = fixture()
  add('Viaje', 120_000)
  add('Reparación', 10_000)
  add('Cerrada', 50_000, { status: 'done' })
  add('Antigua', 10_000, { status: 'archived' })
  expect(query()).toMatchObject({
    kind: 'metric',
    amount: 90_000,
    secondary: { amount: 130_000 },
    detail: {
      kind: 'goals',
      rows: [
        { label: 'Viaje', amount: 0 },
        { label: 'Reparación', amount: 90_000 },
      ],
    },
  })
  expect(query({ goalView: 'saved' })).toMatchObject({ amount: 130_000 })
  expect(query({ category: 'reparacion' })).toMatchObject({ title: 'Reparación', amount: 90_000 })
  expect(query({ category: 'Cerrada' })).toMatchObject({
    kind: 'clarify',
    title: 'Cerrada · Meta finalizada',
  })
})

test('ambiguity selects by pocket, with exact names ahead of partial matches', () => {
  const { add, query } = fixture()
  add('Viaje', 0)
  const second = add('Viaje al mar', 1)
  expect(query({ category: 'viaje' })).toMatchObject({ title: 'Viaje' })
  const ask = query({ category: 'via' })
  if (ask.kind !== 'clarify') throw Error('Expected a goal choice')
  expect(ask.suggestions[1]?.patch.pocketId).toBe(second.pocketId)
  expect(query(ask.suggestions[1]?.patch)).toMatchObject({ title: second.title, amount: 99_999 })
  expect(query({ goalView: 'pace' }).kind).toBe('clarify')
})

test('manual payday preferences drive contributions and earlier dates without modifying goals', () => {
  const { add, query } = fixture()
  const goal = add('Viaje', 0)
  expect(query({ goalView: 'contribution' })).toMatchObject({ amount: 33_334 })
  expect(query({ goalView: 'contribution' }, today, [28])).toMatchObject({ amount: 100_000 })
  const faster = query({ goalView: 'pace' })
  if (faster.kind !== 'metric') throw Error('Expected earlier savings plan')
  expect(faster.amount).toBe(50_000)
  expect(faster.caption).toContain('30 Dic 2026')
  expect(faster.caption).toContain('$16.666')
  expect(goal.targetDateISO).toBe('2027-01-15')
})

test('immediate shortfalls take precedence over future installments and undated goals', () => {
  const { add, query } = fixture()
  add('Vencida', 30_000, { targetDateISO: '2026-12-12' })
  add('Pendiente', 0)
  add('Abierta', 10_000, { targetDateISO: undefined })
  expect(query({ goalView: 'contribution' })).toMatchObject({
    overline: 'Completa hoy',
    amount: 70_000,
    detail: { rows: [{ label: 'Vencida', amount: 70_000 }] },
  })
  expect(query({ category: 'Abierta', goalView: 'contribution' })).toMatchObject({
    overline: 'Falta por ahorrar',
    amount: 90_000,
  })
})

test('contributions made today reduce the vehicle quota and earlier scenario', () => {
  const { add, state, query } = fixture()
  const goal = add('SOAT', 40_000, { vehicleRuleId: 'rule' })
  const date = '2026-12-15'
  state.ledger = [
    {
      id: 'transfer',
      kind: 'pocket_transfer',
      cashAffected: true,
      title: 'SOAT',
      category: 'Ahorro',
      effectiveDateISO: date,
      recordedDateISO: date,
      amount: 0,
      pocketDeltas: { [goal.pocketId]: 40_000, operating: -40_000 },
    },
  ]
  expect(query({ goalView: 'contribution' }, date)).toMatchObject({ amount: 0 })
  expect(query({ goalView: 'pace' }, date)).toMatchObject({ amount: 10_000 })
})
