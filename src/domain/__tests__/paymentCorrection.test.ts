import { expect, test } from 'bun:test'
import { createEmptyFinancialState, exportBackupJson, importBackupJson } from '../backup'
import { monthlyExpensesByCategory } from '../budgets'
import { findOpenOccurrencePayment, summarizeLedger } from '../ledger'
import {
  registerOccurrencePartialPayment,
  reverseLastOccurrencePartialPayment,
  setOccurrencePaid,
} from '../occurrencePayment'
import { projectCashFlow } from '../projection'
import { reconcileRealBalanceToday } from '../reconciliation'
import {
  correctPayment,
  editablePayment,
  paymentChanges,
  removeRecording,
  restorePayment,
} from '../recordedEdit'
import { buildRuleOccurrenceEvent } from '../ruleOccurrence'
import type { MovementRule } from '../types'

const due = '2026-12-01'
const paid = '2026-11-30'
const today = '2026-12-15'
const rent: MovementRule = {
  id: 'rent',
  kind: 'expense',
  title: 'Arriendo',
  category: 'Vivienda',
  amount: 900_000,
  pocketId: 'operating',
  frequency: 'monthly',
  startDateISO: due,
  dayOfMonth: 1,
  active: true,
}
const edit = {
  title: 'Arriendo diciembre',
  category: 'Vivienda',
  amount: 880_000,
  pocketId: 'remunerated',
}

function scenario(rule = rent) {
  const state = createEmptyFinancialState(paid)
  state.initialized = true
  state.rules.push({ ...rule })
  state.pockets[0]!.balance = 145_000
  state.pockets[1]!.balance = 4_200_000
  const event = buildRuleOccurrenceEvent(rule, due)!
  return {
    state,
    event,
    key: event.key,
    original: setOccurrencePaid(state, event.key, true, event, true, paid),
  }
}

test('corregir el arriendo anticipado cambia de bolsillo y respeta el mes del pago', () => {
  const { original, key } = scenario()
  expect(editablePayment(original, key)).toMatchObject({ amount: 900_000, pocketId: 'operating' })
  expect(paymentChanges(original, key, edit)).toEqual([
    { pocket: original.pockets[0], before: -755_000, after: 145_000, overdrawn: false },
    { pocket: original.pockets[1], before: 4_200_000, after: 3_320_000, overdrawn: false },
  ])
  const fixed = correctPayment(original, key, edit, today)
  expect(fixed.rules).toEqual([rent])
  expect(fixed.pockets.map((p) => p.balance)).toEqual([145_000, 3_320_000])
  expect(fixed.ledger).toHaveLength(3)
  expect(fixed.ledger?.[0]).toBe(original.ledger?.[0])
  expect(fixed.ledger?.[1]).toMatchObject({
    kind: 'rule_payment_reversal',
    amount: 900_000,
    reversesId: original.ledger?.[0]?.id,
    effectiveDateISO: paid,
    recordedDateISO: today,
  })
  expect(findOpenOccurrencePayment(fixed, key)).toMatchObject({
    amount: -880_000,
    effectiveDateISO: paid,
    recordedDateISO: today,
    pocketDeltas: { remunerated: -880_000 },
  })
  expect(monthlyExpensesByCategory(fixed, paid)).toEqual({ Vivienda: 880_000 })
  expect(monthlyExpensesByCategory(fixed, today)).toEqual({})
  const restored = importBackupJson(exportBackupJson(fixed))
  if (!restored.ok) throw new Error(restored.error)
  expect(editablePayment(restored.state, key)).toMatchObject(edit)
  const { timelineEvents } = projectCashFlow(restored.state, { startDateISO: due, horizonDays: 35 })
  expect(timelineEvents.find((e) => e.key === key)).toMatchObject({
    paid: true,
    amount: -880_000,
    pocketId: 'remunerated',
  })
  expect(timelineEvents.find((e) => e.key === 'rent:2027-01-01')).toMatchObject({
    paid: false,
    amount: -900_000,
    pocketId: 'operating',
  })
  expect(removeRecording(restored.state, key, today)).toBe(restored.state)
  expect(paymentChanges(restored.state, key)).toEqual([
    { pocket: restored.state.pockets[1], before: 3_320_000, after: 4_200_000, overdrawn: false },
  ])
  const undone = setOccurrencePaid(restored.state, key, false, undefined, true, today)
  expect(undone.pockets.map((p) => p.balance)).toEqual([145_000, 4_200_000])
  expect(undone.rules).toEqual(restored.state.rules)
  expect(summarizeLedger(undone, paid, paid).expense).toBe(0)
  expect(summarizeLedger(undone, today, today).expense).toBe(0)
  expect(undone.ledger?.at(-1)).toMatchObject({ effectiveDateISO: paid, recordedDateISO: today })
  const redone = restorePayment(undone, restored.state, key, today)
  expect(redone.pockets).toEqual(fixed.pockets)
  expect(redone.paidOccurrenceSnapshots).toEqual(fixed.paidOccurrenceSnapshots)
  expect(redone.rules).toEqual(fixed.rules)
})

test('deshacer la eliminación recupera el movimiento una sola vez y conserva el reverso', () => {
  const { original, key } = scenario({ ...rent, frequency: 'once' })
  const removed = removeRecording(original, key, today)
  expect(removed.rules).toHaveLength(0)
  const restored = restorePayment(removed, original, key, today)
  expect(restored.rules).toEqual(original.rules)
  expect(restored.pockets).toEqual(original.pockets)
  expect(restored.ledger?.map((item) => item.kind)).toEqual([
    'rule_payment',
    'rule_payment_reversal',
    'rule_payment',
  ])
  expect(restorePayment(restored, original, key, today)).toBe(restored)
  expect(summarizeLedger(restored, paid, paid).expense).toBe(900000)
  expect(importBackupJson(exportBackupJson(restored)).ok).toBe(true)
})

test('corregir el ingreso de un solo mes suma únicamente la diferencia y deshacer conserva el historial', () => {
  const salary: MovementRule = {
    ...rent,
    id: 'salary',
    kind: 'income',
    amount: 1_500_000,
    title: 'Salario',
    category: 'Ingresos',
  }
  const { original, key } = scenario(salary)
  const reduced = { ...salary, amount: 1_450_000 }
  expect(paymentChanges(original, key, reduced)).toEqual([
    { pocket: original.pockets[0], before: 1_645_000, after: 1_595_000, overdrawn: false },
  ])
  const fixed = correctPayment(original, key, reduced, today)
  expect(fixed.pockets[0]?.balance).toBe(1_595_000)
  expect(fixed.rules).toEqual([salary])
  expect(correctPayment(fixed, key, reduced, today)).toBe(fixed)
  const undone = correctPayment(fixed, key, salary, today)
  expect(undone.pockets).toEqual(original.pockets)
  expect(undone.ledger).toHaveLength(5)
  expect(undone.ledger?.at(-2)?.reversesId).toBe(fixed.ledger?.at(-1)?.id)
  expect(findOpenOccurrencePayment(undone, key)?.amount).toBe(1_500_000)
})

test('un pago conciliado o completado por abonos queda protegido de correcciones simples', () => {
  const { state, event, original, key } = scenario()
  const reconciled = reconcileRealBalanceToday(
    original,
    { pocketBalances: { operating: 200_000 } },
    today,
  )
  expect(paymentChanges(reconciled, key, edit)).toEqual([])
  const installment = registerOccurrencePartialPayment(state, key, event, {
    amount: 400_000,
    dateISO: paid,
  })
  if (!installment.ok) throw new Error(installment.error)
  const reversal = reverseLastOccurrencePartialPayment(installment.state, key, today)
  if (!reversal.ok) throw new Error(reversal.error)
  expect(reversal.state.pockets).toEqual(state.pockets)
  expect(reversal.state.ledger?.at(-1)).toMatchObject({
    effectiveDateISO: paid,
    recordedDateISO: today,
    reversesId: installment.state.ledger?.at(-1)?.id,
  })
  expect(summarizeLedger(reversal.state, paid, paid).expense).toBe(0)
  expect(summarizeLedger(reversal.state, today, today).expense).toBe(0)
  const completed = setOccurrencePaid(installment.state, key, true, event)
  expect(completed.paidOccurrenceKeys[key]).toBe(true)
  for (const protectedState of [reconciled, installment.state, completed]) {
    expect(editablePayment(protectedState, key)).toBeUndefined()
    expect(correctPayment(protectedState, key, edit, today)).toBe(protectedState)
    expect(removeRecording(protectedState, key, today)).toBe(protectedState)
  }
})
