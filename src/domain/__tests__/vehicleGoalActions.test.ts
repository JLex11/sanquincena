import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { registerOccurrencePartialPayment, setOccurrencePaid } from '../occurrencePayment'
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

const today = '2026-12-15'
const due = '2027-03-30'
const key = `soat:${due}`
let id = 0
const generateId = (prefix: string) => prefix + ++id
function setup() {
  const state = createEmptyFinancialState(today)
  state.pockets.find((p) => p.id === 'operating')!.balance = 1000
  state.vehicles = [{ kind: 'moto', id: 'm', alias: 'Mi moto', createdAtISO: today }]
  state.rules = ['soat', 'service'].map((id, i) => ({
    id,
    title: id,
    kind: 'expense',
    amount: 400,
    startDateISO: due,
    frequency: i ? 'once' : 'annual',
    active: true,
    category: 'Moto',
    pocketId: 'operating',
    vehicleId: 'm',
    vehicleExpenseKind: i ? 'mantenimiento' : 'soat',
  }))
  return state
}
function unwrap(result: { ok: true; state: FinancialState } | { ok: false; error: string }) {
  if (!result.ok) throw Error(result.error)
  return result.state
}
function configured() {
  return unwrap(
    configureVehicleGoals(
      setup(),
      'm',
      [{ ruleId: 'soat' }, { ruleId: 'service', savingsLeadDays: 7 }],
      today,
      generateId,
    ),
  )
}
test('batch configuration creates independent pockets and links an existing goal only once', () => {
  const state = configured()
  const [a, b] = state.goals!
  expect(a!.pocketId).not.toBe(b!.pocketId)
  expect(a!.targetDateISO).toBe('2027-03-29')
  expect(b!.targetDateISO).toBe('2027-03-23')
  delete a!.vehicleRuleId
  const relink = unwrap(
    configureVehicleGoals(
      state,
      'm',
      [{ ruleId: 'soat', goalId: a!.id, savingsLeadDays: 9 }],
      today,
      generateId,
    ),
  )
  expect(relink.goals).toHaveLength(2)
  expect(relink.goals![0]!.targetDateISO).toBe('2027-03-21')
  expect(
    configureVehicleGoals(relink, 'm', [{ ruleId: 'service', goalId: a!.id }], today, generateId)
      .ok,
  ).toBe(false)
  expect(
    configureVehicleGoals(
      setup(),
      'm',
      [{ ruleId: 'soat' }, { ruleId: 'service', savingsLeadDays: 0 }],
      today,
      generateId,
    ).ok,
  ).toBe(false)
})
test('a failed batch transfers nothing and a successful batch keeps net expenditure zero', () => {
  const state = configured()
  const [a, b] = state.goals!
  const submit = (amount: number) =>
    contributeToVehicleGoals(
      state,
      [
        { goalId: a!.id, amount: 500 },
        { goalId: b!.id, amount },
      ],
      today,
      generateId,
    )
  expect(submit(501).ok).toBe(false)
  expect(state.transfers).toHaveLength(0)
  const funded = unwrap(submit(100))
  expect(funded.ledger?.map((e) => e.amount)).toEqual([0, 0])
  expect(vehicleSavingsItems(funded, today).find((i) => i.ruleId === 'service')!.remaining).toBe(
    300,
  )
  const prepared = prepareVehiclePayment(
    funded,
    ruleOccurrenceEventFor(funded, key)!,
    400,
    undefined,
    today,
    generateId,
  )
  if (!prepared.ok) throw Error(prepared.error)
  const paid = syncVehicleGoals(
    setOccurrencePaid(prepared.state, key, true, prepared.event, true, today),
    today,
  )
  expect(paid.pockets.find((p) => p.id === a!.pocketId)?.balance).toBe(100)
  expect(paid.goals![0]!.targetDateISO).toBe('2028-03-29')
  const reversed = syncVehicleGoals(
    setOccurrencePaid(paid, key, false, undefined, true, today),
    today,
  )
  expect(reversed.pockets.find((p) => p.id === a!.pocketId)?.balance).toBe(500)
  expect(reversed.goals![0]!.targetDateISO).toBe('2027-03-29')
})
test('partial payments lock the chosen source and frozen total, completion closes one-off and reversal reopens it', () => {
  const state = configured()
  const serviceKey = `service:${due}`
  const event = ruleOccurrenceEventFor(state, serviceKey)!
  const choice = vehiclePaymentSource(state, serviceKey, 200)!
  expect(choice.topUp).toBe(200)
  expect(prepareVehiclePayment(state, event, 300, choice, today, generateId).ok).toBe(false)
  const prepared = prepareVehiclePayment(state, event, 200, choice, today, generateId)
  if (!prepared.ok) throw Error(prepared.error)
  const partial = unwrap(
    registerOccurrencePartialPayment(
      prepared.state,
      serviceKey,
      prepared.event,
      { amount: 200, dateISO: today },
      today,
    ),
  )
  partial.rules[1]!.amount = 500
  expect(syncVehicleGoals(partial, today).goals![1]!.targetAmount).toBe(200)
  const source = vehiclePaymentSource(partial, serviceKey, 200, true)!
  expect(source.locked).toBe(true)
  expect(source.pocketId).toBe(choice.pocketId)
  const last = prepareVehiclePayment(partial, event, 200, source, today, generateId)
  if (!last.ok) throw Error(last.error)
  const done = syncVehicleGoals(
    setOccurrencePaid(last.state, serviceKey, true, last.event, true, today),
    today,
  )
  expect(done.goals![1]!.status).toBe('done')
  const reopened = syncVehicleGoals(
    setOccurrencePaid(done, serviceKey, false, undefined, true, today),
    today,
  )
  expect(reopened.goals![1]!.status).toBe('active')
  expect(reopened.pockets.find((p) => p.id === choice.pocketId)?.balance).toBe(400)
})
test('paying from operating leaves savings untouched and deletion archives the link only', () => {
  const state = configured()
  const prepared = prepareVehiclePayment(
    state,
    ruleOccurrenceEventFor(state, key)!,
    400,
    vehiclePaymentSource(state, key, 400, true),
    today,
    generateId,
  )
  if (!prepared.ok) throw Error(prepared.error)
  expect(prepared.event.pocketId).toBe('operating')
  expect(prepared.state.transfers).toHaveLength(0)
  const next = syncVehicleGoals({ ...state, rules: [] }, today)
  expect(next.goals?.every((g) => g.status === 'archived')).toBe(true)
  expect(next.pockets).toEqual(state.pockets)
})
