import { expect, test } from 'bun:test'
import { generateDebtSchedule } from '../amortization'
import { createEmptyFinancialState } from '../backup'
import { recordDebtInstallment, reverseDebtInstallment } from '../debtPayment'
import type { Debt, FinancialState } from '../types'

const due = '2026-12-15'
function fixture(overrides: Partial<Debt> = {}) {
  const s = createEmptyFinancialState('2026-12-01')
  s.initialized = true
  s.debts = [
    {
      id: 'd',
      kind: 'loan',
      name: 'Colegio',
      balance: 1000000,
      monthlyPayment: 400000,
      paymentDay: 15,
      cutoffDay: 1,
      annualRateEA: 0.2,
      active: true,
      extraPayments: [],
      ...overrides,
    },
  ]
  return s
}
function schedule(s: FinancialState) {
  const debt = s.debts[0]!
  return generateDebtSchedule(debt, debt.scheduleStartDateISO ?? s.anchorDateISO, 4).rows
}
function pay(s: FinancialState, id: string, amount?: number) {
  const result = recordDebtInstallment(s, 'd', due, id, due, true, amount)
  if (!result.ok) throw Error(result.error)
  return result.state
}
function undo(s: FinancialState, id: string) {
  const result = reverseDebtInstallment(s, 'd', due, id)
  if (!result.ok) throw Error(result.error)
  return result.state
}
test('partials cover outstanding interest once and keep the same due date until paid', () => {
  const s = fixture()
  const first = schedule(s)[0]!
  expect(first.interest).toBeGreaterThan(1000)
  const interestOnly = pay(s, 'a', 1000)
  expect(interestOnly.debts[0]!.balance).toBe(1000000)
  expect(schedule(interestOnly)[0]).toMatchObject({
    dateISO: due,
    payment: 399000,
    interest: first.interest - 1000,
  })
  const partial = pay(interestOnly, 'b', 199000)
  expect(schedule(partial)[0]).toMatchObject({ dateISO: due, payment: 200000, interest: 0 })
  expect(schedule(partial).slice(1)).toEqual(schedule(s).slice(1))
  const full = pay(partial, 'c')
  expect(schedule(full)).toEqual(schedule(pay(s, 'one')))
  expect(full.pockets).toEqual(pay(s, 'one').pockets)
  const restored = undo(full, 'c')
  expect(schedule(restored)).toEqual(schedule(partial))
  expect(schedule(undo(undo(restored, 'b'), 'a'))).toEqual(schedule(s))
})

test('multiple tracked purchases advance once each even across partial payments', () => {
  const s = fixture({
    kind: 'credit_card',
    annualRateEA: 0,
    balance: 600000,
    installmentPlans: ['a', 'b'].map((id) => ({
      id,
      title: id,
      category: 'Hogar',
      purchaseDateISO: '2026-11-15',
      firstDueDateISO: due,
      principalAmount: 300000,
      remainingPrincipal: 300000,
      installmentsTotal: 3,
      installmentsPaid: 0,
      interestFree: true,
    })),
  })
  const first = pay(s, 'a', 50000)
  expect(first.debts[0]!.installmentPlans![0]!.installmentsPaid).toBe(0)
  const second = pay(first, 'b', 100000)
  expect(second.debts[0]!.installmentPlans!.map((p) => p.installmentsPaid)).toEqual([1, 0])
  expect(schedule(second)[0]).toMatchObject({ dateISO: due, payment: 50000 })
  expect(schedule(second).slice(1)).toEqual(schedule(s).slice(1))
  const full = pay(second, 'c')
  expect(full.debts[0]!.installmentPlans).toEqual(pay(s, 'one').debts[0]!.installmentPlans)
  expect(undo(full, 'c').debts[0]!.installmentPlans).toEqual(second.debts[0]!.installmentPlans)
  expect(undo(second, 'b').debts[0]!.installmentPlans).toEqual(first.debts[0]!.installmentPlans)
})

test('an adjusted card statement keeps its remaining interest and total through reversal', () => {
  const s = fixture({
    kind: 'credit_card',
    currentStatementOverride: { dueDateISO: due, amount: 250000 },
  })
  const first = schedule(s)[0]!
  const partial = pay(s, 'a', 100)
  expect(schedule(partial)[0]).toMatchObject({
    dateISO: due,
    payment: 249900,
    interest: first.interest - 100,
  })
  const full = pay(partial, 'b')
  expect(full.debts[0]!.currentStatementOverride).toBeUndefined()
  expect(schedule(full)).toEqual(schedule(pay(s, 'one')))
  expect(schedule(undo(full, 'b'))).toEqual(schedule(partial))
})

test('a grouped installment cannot be independently reversed', () => {
  const result = recordDebtInstallment(fixture(), 'd', due, 'p', due, true, 40000, {
    groupId: 'group',
    paidDateISO: due,
    pocketId: 'operating',
  })
  if (!result.ok) throw Error(result.error)
  expect(reverseDebtInstallment(result.state, 'd', due, 'p').ok).toBe(false)
  expect(reverseDebtInstallment(result.state, 'd', due, 'p', 'other').ok).toBe(false)
  expect(reverseDebtInstallment(result.state, 'd', due, 'p', 'group').ok).toBe(true)
})
