import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { buildClosingSummary } from '../closing'
import { setOccurrencePaid } from '../occurrencePayment'
import { resolvePayCycle } from '../payCycle'
import { ruleOccurrenceEventFor } from '../ruleOccurrence'
import type { FinancialState } from '../types'
import {
  configureVehicleGoals,
  contributeToVehicleGoals,
  prepareVehiclePayment,
  syncVehicleGoals,
  vehiclePaymentSource,
} from '../vehicleGoalActions'
import { vehicleSavingsItems } from '../vehicleSavings'

const today = '2026-03-20'
const key = `soat:${today}`

function unwrap(result: { ok: true; state: FinancialState } | { ok: false; error: string }) {
  if (!result.ok) throw new Error(result.error)
  return result.state
}

test('vehículo → meta → aporte → preparación → pago explícito → cierre y reverso', () => {
  const initial = createEmptyFinancialState(today)
  initial.pockets.find((p) => p.id === 'operating')!.balance = 1_000_000
  initial.vehicles = [{ id: 'moto', kind: 'moto', alias: 'Moto', createdAtISO: today }]
  initial.rules = [
    {
      id: 'soat',
      title: 'SOAT',
      kind: 'expense',
      amount: 400_000,
      startDateISO: today,
      frequency: 'annual',
      active: true,
      category: 'Moto',
      pocketId: 'operating',
      vehicleId: 'moto',
      vehicleExpenseKind: 'soat',
    },
  ]
  const before = JSON.stringify(initial)
  let nextId = 0
  const generateId = (prefix: string) => `${prefix}-${++nextId}`
  expect(vehicleSavingsItems(initial, today)[0]).toMatchObject({
    ruleId: 'soat',
    remaining: 400_000,
  })
  expect(JSON.stringify(initial)).toBe(before)

  const configured = unwrap(
    configureVehicleGoals(initial, 'moto', [{ ruleId: 'soat' }], today, generateId),
  )
  const goal = configured.goals![0]!
  expect(goal).toMatchObject({ vehicleRuleId: 'soat', targetAmount: 400_000, status: 'active' })
  expect(initial.goals ?? []).toHaveLength(0)
  const funded = unwrap(
    contributeToVehicleGoals(configured, [{ goalId: goal.id, amount: 250_000 }], today, generateId),
  )
  expect(funded.pockets.find((p) => p.id === goal.pocketId)?.balance).toBe(250_000)
  expect(vehicleSavingsItems(funded, today)[0]?.remaining).toBe(150_000)
  expect(funded.ledger?.map((entry) => entry.amount)).toEqual([0])

  const event = ruleOccurrenceEventFor(funded, key)!
  const choice = vehiclePaymentSource(funded, key, 400_000)!
  expect(choice).toMatchObject({ pocketId: goal.pocketId, topUp: 150_000, locked: false })
  const prepared = prepareVehiclePayment(funded, event, 400_000, choice, today, generateId)
  if (!prepared.ok) throw new Error(prepared.error)
  expect(funded.paidOccurrenceKeys[key]).not.toBe(true)
  expect(prepared.state.paidOccurrenceKeys[key]).not.toBe(true)
  expect(prepared.state.pockets.find((p) => p.id === goal.pocketId)?.balance).toBe(400_000)

  const paid = syncVehicleGoals(
    setOccurrencePaid(prepared.state, key, true, prepared.event, true, today),
    today,
  )
  expect(paid.paidOccurrenceKeys[key]).toBe(true)
  expect(paid.pockets.find((p) => p.id === 'operating')?.balance).toBe(600_000)
  expect(paid.pockets.find((p) => p.id === goal.pocketId)?.balance).toBe(0)
  expect(paid.paidOccurrenceSnapshots?.[key]).toMatchObject({
    pocketId: goal.pocketId,
    vehicleId: 'moto',
    vehicleExpenseKind: 'soat',
  })
  expect(paid.ledger?.filter((entry) => entry.kind === 'rule_payment')).toHaveLength(1)
  expect(paid.goals![0]?.targetDateISO).toBe('2027-03-19')
  const closeDate = '2026-03-30'
  const closing = buildClosingSummary(
    paid,
    resolvePayCycle(paid, [15, 30], closeDate),
    [],
    closeDate,
  )
  expect(closing).toMatchObject({ expenses: 400_000, income: 0, movementCount: 1 })

  const reversed = syncVehicleGoals(
    setOccurrencePaid(paid, key, false, undefined, true, today),
    today,
  )
  expect(reversed.paidOccurrenceKeys[key]).not.toBe(true)
  expect(reversed.pockets.find((p) => p.id === goal.pocketId)?.balance).toBe(400_000)
  expect(reversed.goals![0]?.targetDateISO).toBe('2026-03-19')
  expect(reversed.ledger?.at(-1)?.reversesId).toBe(paid.ledger?.at(-1)?.id)
  expect(
    buildClosingSummary(reversed, resolvePayCycle(reversed, [15, 30], closeDate), [], closeDate),
  ).toMatchObject({ expenses: 0, movementCount: 0 })
})

test('una elección obsoleta o un aporte excesivo no comprometen cambios', () => {
  const initial = createEmptyFinancialState(today)
  initial.pockets.find((p) => p.id === 'operating')!.balance = 100_000
  initial.vehicles = [{ id: 'moto', kind: 'moto', alias: 'Moto', createdAtISO: today }]
  initial.rules = [
    {
      id: 'soat',
      title: 'SOAT',
      kind: 'expense',
      amount: 400_000,
      startDateISO: today,
      frequency: 'annual',
      active: true,
      category: 'Moto',
      pocketId: 'operating',
      vehicleId: 'moto',
      vehicleExpenseKind: 'soat',
    },
  ]
  const generateId = (prefix: string) => `${prefix}-1`
  const configured = unwrap(
    configureVehicleGoals(initial, 'moto', [{ ruleId: 'soat' }], today, generateId),
  )
  const snapshot = JSON.stringify(configured)
  expect(
    contributeToVehicleGoals(
      configured,
      [{ goalId: configured.goals![0]!.id, amount: 100_001 }],
      today,
      generateId,
    ).ok,
  ).toBe(false)
  expect(
    prepareVehiclePayment(
      configured,
      ruleOccurrenceEventFor(configured, key)!,
      400_000,
      { pocketId: configured.goals![0]!.pocketId, topUp: 399_999 },
      today,
      generateId,
    ).ok,
  ).toBe(false)
  expect(JSON.stringify(configured)).toBe(snapshot)
})
