import { expect, test } from 'bun:test'
import { createEmptyFinancialState, exportBackupJson, importBackupJson } from '../backup'
import { monthlyExpensesByCategory } from '../budgets'
import { findOpenOccurrencePayment } from '../ledger'
import { registerOccurrencePartialPayment, setOccurrencePaid } from '../occurrencePayment'
import {
  editableRecording,
  editRecording,
  historicalPayment,
  removeRecording,
} from '../recordedEdit'
import { buildRuleOccurrenceEvent } from '../ruleOccurrence'

const due = '2026-11-29'
const paid = '2026-11-30'
const today = '2026-12-15'

test('un pago de otro mes conserva la fecha de pago aunque ya no aparezca en Plan', () => {
  const state = scenario()
  expect(historicalPayment(state, key)).toMatchObject({
    key,
    paid: true,
    dateISO: paid,
    originalDateISO: due,
    title: 'Almuerzo',
    amount: -18000,
  })
  expect(historicalPayment(removeRecording(state, key, today), key)).toBeUndefined()
})
const lunch = {
  id: 'meal',
  frequency: 'once',
  active: true,
  title: 'Almuerzo',
  amount: 18000,
  category: 'Comida',
  pocketId: 'operating',
  kind: 'expense',
  startDateISO: due,
} as const
const event = buildRuleOccurrenceEvent(lunch, due)!
const key = event.key
const edit = { title: '  Taxi  ', amount: 22000, category: 'Transporte', pocketId: 'remunerated' }
function scenario(cash = true) {
  const state = createEmptyFinancialState(due)
  state.initialized = true
  state.pockets[0]!.balance = 350000
  state.pockets[1]!.balance = 60000
  state.rules.push(lunch)
  return setOccurrencePaid(state, key, true, event, cash, paid)
}

test('corregir un gasto cambia bolsillo, importe y presupuesto del mes efectivo sin borrar el original', () => {
  const original = scenario()
  const fixed = editRecording(original, key, edit, today)
  expect(original.pockets[0]?.balance).toBe(332000)
  expect(fixed.pockets.map((p) => p.balance)).toEqual([350000, 38000])
  expect(fixed.ledger?.[0]).toBe(original.ledger?.[0])
  expect(fixed.ledger?.[1]?.reversesId).toBe(original.ledger?.[0]?.id)
  expect(fixed.ledger).toHaveLength(3)
  expect(findOpenOccurrencePayment(fixed, key)).toMatchObject({
    title: 'Taxi',
    amount: -22000,
    effectiveDateISO: paid,
    recordedDateISO: today,
  })
  expect(fixed.paidOccurrenceSnapshots?.[key]?.paidAtISO).toBe(paid)
  expect(monthlyExpensesByCategory(fixed, paid)).toEqual({ Transporte: 22000 })
  expect(monthlyExpensesByCategory(fixed, today)).toEqual({})
  const restored = importBackupJson(exportBackupJson(fixed))
  if (!restored.ok) throw new Error(restored.error)
  expect(editableRecording(restored.state, key)).toMatchObject({ ...edit, title: 'Taxi' })
  const removed = removeRecording(restored.state, key, today)
  expect(removed.pockets.map((p) => p.balance)).toEqual([350000, 60000])
  expect(removed.rules).toHaveLength(0)
  expect(removed.ledger?.at(-1)?.reversesId).toBe(fixed.ledger?.[2]?.id)
  expect(removed.paidOccurrenceKeys[key]).toBeUndefined()
  expect(monthlyExpensesByCategory(removed, paid)).toEqual({})
  expect(removeRecording(removed, key, today)).toBe(removed)
})

test('un pago completado por cuotas conserva su propio flujo de reversión', () => {
  const initial = createEmptyFinancialState(due)
  initial.rules.push(lunch)
  const result = registerOccurrencePartialPayment(
    initial,
    key,
    event,
    { amount: 18000, dateISO: paid, affectBalance: true },
    paid,
  )
  if (!result.ok) throw new Error(result.error)
  expect(result.state.paidOccurrenceKeys[key]).toBe(true)
  expect(editableRecording(result.state, key)).toBeUndefined()
  expect(removeRecording(result.state, key, today)).toBe(result.state)
})

test('ya incluido conserva caja al editar y deshacer', () => {
  const initial = scenario(false)
  const fixed = editRecording(initial, key, edit, today)
  expect(fixed.pockets).toEqual(initial.pockets)
  expect(fixed.ledger?.at(-1)?.cashAffected).toBe(false)
  expect(removeRecording(fixed, key, today).pockets).toEqual(initial.pockets)
})

test('un ingreso revertido y cobrado otra vez afecta solo el pago vigente', () => {
  const initial = scenario()
  const salary = {
    ...lunch,
    id: 'salary',
    kind: 'income',
    title: 'Ingreso',
    amount: 50000,
  } as const
  const income = buildRuleOccurrenceEvent(salary, due)!
  initial.rules.push(salary)
  const first = setOccurrencePaid(initial, income.key, true, income, true, due)
  const undone = setOccurrencePaid(first, income.key, false, undefined, true, paid)
  const second = setOccurrencePaid(undone, income.key, true, income, true, paid)
  const fixed = editRecording(second, income.key, { ...salary, amount: 60000 }, today)
  expect(fixed.pockets[0]?.balance).toBe(392000)
  expect(fixed.ledger?.at(-2)?.reversesId).toBe(second.ledger?.at(-1)?.id)
  expect(removeRecording(fixed, income.key, today).pockets).toEqual(initial.pockets)
  expect(fixed.paidOccurrenceSnapshots?.[key]).toEqual(initial.paidOccurrenceSnapshots?.[key])
})

test('se rechazan datos inválidos, pagos especiales e históricos incompletos sin mutar el estado', () => {
  const state = scenario()
  for (const change of [{ amount: 0 }, { amount: NaN }, { title: '  ' }, { pocketId: 'missing' }]) {
    expect(editRecording(state, key, { ...edit, ...change }, today)).toBe(state)
  }
  for (const invalid of [
    { ...state, rules: [] },
    { ...state, ledger: [] },
    { ...state, rules: [{ ...lunch, vehicleId: 'v' }] },
    { ...state, rules: [{ ...lunch, frequency: 'monthly' as const }] },
    { ...state, pockets: state.pockets.map((p) => ({ ...p, archived: true })) },
    { ...state, paidOccurrenceAdjustments: {} },
  ]) {
    expect(editableRecording(invalid, key)).toBeUndefined()
    expect(editRecording(invalid, key, edit, today)).toBe(invalid)
    expect(removeRecording(invalid, key, today)).toBe(invalid)
  }
})
