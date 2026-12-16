import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { debtGroupPayments } from '../../debtGroup'
import { pocketBalance } from '../../pockets'
import { receivableEffect } from '../../receivableEffect'
import type { SettlementOrder } from '../settlement'
import { applySettlement } from '../settlementEngine'

const today = '2026-12-12'
const dateISO = '2026-12-10'
const start = '2026-12-01'
function fixture() {
  const state = createEmptyFinancialState(start)
  state.initialized = true
  state.pockets.push({ id: 'bank', name: 'Banco', balance: 500000, rateEA: 0, createdAtISO: start })
  state.debts = ['a', 'b'].map((id) => ({
    id,
    name: id,
    creditor: 'Luz',
    kind: 'loan',
    balance: 100000,
    annualRateEA: 1.01 ** 12 - 1,
    monthlyPayment: 11000,
    paymentDay: 15,
    cutoffDay: 1,
    extraPayments: [],
    active: true,
  }))
  state.receivables = ['a', 'b'].map((id) => ({
    id,
    title: id,
    debtor: 'Luz',
    amount: 100000,
    expectedDateISO: today,
    includedInProjection: true,
    collected: false,
  }))
  return state
}
const part = (id: string, amount: number) => ({ id, amount })
const pay: SettlementOrder = {
  direction: 'pay',
  parts: [part('a', 5000)],
  dateISO,
  pocketId: 'bank',
  affectsCash: true,
}
const collect: SettlementOrder = { ...pay, direction: 'collect' }
function run(state: ReturnType<typeof fixture>, order: SettlementOrder, id = 'op') {
  const result = applySettlement(state, order, today, id)
  if (!result.ok) throw Error(result.error)
  return result
}

test('partial installment keeps its due date and pays interest only once; payoff leaves no debt', () => {
  const state = fixture()
  const before = fixture()
  const partial = run(state, pay)
  expect(state).toEqual(before)
  expect(partial).toMatchObject({ principal: 4000, interest: 1000, remaining: 96000 })
  expect(partial.state.debts[0]?.payments?.[0]).toMatchObject({
    id: 'op',
    paidDateISO: dateISO,
    dueDateISO: '2026-12-15',
    remainingInstallment: { payment: 6000, interest: 0 },
  })
  expect(partial.state.ledger?.at(-1)).toMatchObject({
    recordedDateISO: today,
    effectiveDateISO: dateISO,
    pocketDeltas: { bank: -5000 },
  })
  expect(applySettlement(partial.state, pay, today, 'op').ok).toBe(false)
  const full = run(partial.state, { ...pay, parts: [part('a', 96000)], affectsCash: false }, 'next')
  expect(full).toMatchObject({ principal: 96000, interest: 0, remaining: 0 })
  expect(full.state.debts[0]?.balance).toBe(0)
  expect(full.state.pockets).toEqual(partial.state.pockets)
  expect(full.state.ledger?.at(-1)).toMatchObject({
    amount: -96000,
    cashAffected: false,
    pocketDeltas: {},
  })
})

test('split payment groups distinct records and rejects a capped final part atomically', () => {
  const state = fixture()
  const before = fixture()
  const order = { ...pay, parts: [part('a', 11000), part('b', 101001)] }
  expect(applySettlement(state, order, today, 'op').ok).toBe(false)
  expect(state).toEqual(before)
  const result = run(state, { ...order, parts: [part('a', 11000), part('b', 101000)] })
  expect(result).toMatchObject({ principal: 110000, interest: 2000, remaining: 90000 })
  expect(debtGroupPayments(result.state, 'op').map((r) => r.payment.id)).toEqual(['op:0', 'op:1'])
  expect(pocketBalance(result.state, 'bank')).toBe(388000)
})

test('card purchases amortize against the plan and cannot be paid before purchase', () => {
  const state = fixture()
  const card = state.debts[0]!
  card.kind = 'credit_card'
  card.installmentPlans = [
    {
      id: 'plan',
      title: 'Viaje',
      category: 'Otros',
      purchaseDateISO: dateISO,
      firstDueDateISO: '2026-12-15',
      principalAmount: 100000,
      remainingPrincipal: 100000,
      installmentsTotal: 2,
      installmentsPaid: 0,
      interestFree: true,
    },
  ]
  expect(applySettlement(state, { ...pay, dateISO: start }, today, 'op').ok).toBe(false)
  const paid = run(state, { ...pay, parts: [part('a', 50000)] })
  expect(paid.state.debts[0]?.installmentPlans?.[0]).toMatchObject({
    remainingPrincipal: 50000,
    installmentsPaid: 1,
  })
  expect(card.installmentPlans[0]?.remainingPrincipal).toBe(100000)
  const extra = run(state, { ...pay, extraPrincipal: true })
  expect(extra.state.ledger?.at(-1)?.coveredPurchasePrincipal).toBe(5000)
})

test('extra principal uses selected pocket and preserves both dates without advancing the installment', () => {
  const state = fixture()
  const order = { ...pay, extraPrincipal: true }
  const result = run(state, order)
  expect(result).toMatchObject({ principal: 5000, interest: 0, remaining: 95000 })
  expect(result.state.debts[0]?.extraPayments[0]).toMatchObject({ id: 'op', dateISO, amount: 5000 })
  expect(result.state.debts[0]?.payments).toBeUndefined()
  expect(pocketBalance(result.state, 'bank')).toBe(495000)
  expect(result.state.ledger?.at(-1)).toMatchObject({
    effectiveDateISO: dateISO,
    recordedDateISO: today,
    pocketDeltas: { bank: -5000 },
  })
  expect(applySettlement(state, { ...order, parts: [part('a', 100001)] }, today, 'op').ok).toBe(
    false,
  )
  expect(run(state, { ...order, affectsCash: false }).state.pockets).toEqual(state.pockets)
})

test('one collection receipt covers all allocations and only explicit surplus becomes income', () => {
  const state = fixture()
  const result = run(state, {
    ...collect,
    parts: [part('a', 100000), part('b', 100000)],
    extraIncome: 2000,
  })
  expect(result).toMatchObject({ principal: 200000, interest: 0, remaining: 0 })
  expect(result.state.ledger).toHaveLength(1)
  const receipt = result.state.ledger![0]!
  expect(receipt).toMatchObject({
    effectiveDateISO: dateISO,
    recordedDateISO: today,
    sourceRecordId: 'split:op',
    amount: 202000,
    pocketDeltas: { bank: 202000 },
  })
  expect(receivableEffect(result.state, receipt)?.economicAmount).toBe(2000)
  for (const row of result.state.receivables)
    expect(row).toMatchObject({
      collectedAtISO: dateISO,
      collections: [{ id: 'split:op', amount: 100000 }],
    })
  const partial = run(state, { ...collect, affectsCash: false })
  expect(partial.remaining).toBe(195000)
  expect(partial.state.pockets).toEqual(state.pockets)
  expect(partial.state.ledger?.at(-1)).toMatchObject({
    amount: 5000,
    pocketDeltas: {},
    cashAffected: false,
  })
})

test('rejects out-of-order changes only on the affected account', () => {
  for (const order of [pay, collect, { ...pay, extraPrincipal: true }]) {
    const { state } = run(fixture(), order)
    expect(applySettlement(state, { ...order, dateISO: start }, today, 'next').ok).toBe(false)
    expect(
      applySettlement(state, { ...order, dateISO: start, parts: [part('b', 10)] }, today, 'next')
        .ok,
    ).toBe(true)
  }
})

test('rejects invalid dates, pockets, amounts, allocations and parties', () => {
  const state = fixture()
  state.debts[1]!.creditor = 'Juan'
  state.receivables[1]!.debtor = 'Juan'
  for (const order of [pay, collect]) {
    for (const patch of [
      { dateISO: '2026-12-13' },
      { dateISO: '2026-02-29' },
      { pocketId: 'missing' },
      { parts: [] },
      { parts: [part('a', 1), part('a', 2)] },
      { parts: [part('a', 1), part('b', 2)] },
      { parts: [part('a', 1), part('b', Number.MAX_SAFE_INTEGER)] },
      { extraIncome: 1 },
      { extraIncome: -1 },
      ...[0, -1, NaN, Infinity, 1.5, 101001].map((amount) => ({ parts: [part('a', amount)] })),
    ])
      expect(applySettlement(state, { ...order, ...patch }, today, 'op').ok).toBe(false)
  }
})

test('split extra principal records distinct ids without charging installment interest', () => {
  const state = fixture()
  const order = { ...pay, extraPrincipal: true, parts: [part('a', 5000), part('b', 10000)] }
  const result = run(state, order)
  expect(result).toMatchObject({ principal: 15000, interest: 0, remaining: 185000 })
  expect(result.state.debts.map((d) => d.extraPayments[0]?.id)).toEqual(['op:0', 'op:1'])
  expect(pocketBalance(result.state, 'bank')).toBe(485000)
  expect(applySettlement(result.state, order, today, 'op').ok).toBe(false)
})
