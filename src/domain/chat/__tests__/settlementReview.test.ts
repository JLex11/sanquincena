import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import type { Debt, Receivable } from '../../types'
import type { SettlementDraft } from '../settlement'
import { reviewSettlement } from '../settlementReview'

const today = '2026-12-01'
function account(id: string, amount: number, debtor = 'José Pérez'): Receivable {
  return {
    id,
    title: id,
    debtor,
    amount,
    expectedDateISO: today,
    includedInProjection: true,
    collected: false,
  }
}
function loan(id: string, balance: number, changes: Partial<Debt> = {}): Debt {
  return {
    id,
    name: id,
    creditor: 'José Pérez',
    kind: 'loan',
    active: true,
    balance,
    annualRateEA: 0,
    monthlyPayment: 20000,
    paymentDay: 10,
    cutoffDay: 1,
    extraPayments: [],
    ...changes,
  }
}
function fixture(receivables: Receivable[] = [], debts: Debt[] = []) {
  const state = { ...createEmptyFinancialState(today), debts, receivables }
  const review = (patch: Partial<SettlementDraft> = {}) =>
    reviewSettlement(
      {
        direction: debts.length ? 'pay' : 'collect',
        dateISO: today,
        party: 'jose',
        affectsCash: true,
        ...patch,
      },
      state,
      today,
    )
  return { state, review }
}
describe('settlement review', () => {
  test('keeps different people separate despite a unique amount and accepts an explicit selection', () => {
    const { review } = fixture([account('uno', 30000), account('dos', 50000, 'José Luna')])
    const draft = { amount: 30000 }
    const result = review(draft)
    expect(result.order).toBeUndefined()
    const selected = result.choices.find((c) => c.patch.targetId === 'dos')
    expect(review({ ...draft, ...selected?.patch }).remaining).toBe(20000)
    expect(review({ ...draft, party: 'jose perez' }).remaining).toBe(0)
  })
  test('offers independent movement for unknown party; stale target and parsing errors cannot submit', () => {
    const { review } = fixture([account('uno', 30000)])
    const result = review({ party: 'Luis', amount: 10000 })
    expect(result.order).toBeUndefined()
    expect(result.choices.some((c) => c.patch.independent)).toBe(true)
    expect(review({ targetId: 'gone', amount: 10000 }).order).toBeUndefined()
    expect(review({ mode: 'full', issue: 'Fecha inválida' }).prompt).toBe('Fecha inválida')
    expect(review({ party: undefined, amount: 30000 }).order).toBeUndefined()
  })
  test('uses remaining balances, prefers a unique exact account to a combination and permits edits', () => {
    const { review } = fixture([
      account('uno', 30000),
      account('dos', 20000),
      {
        ...account('tres', 60000),
        collections: [
          { id: 'a', amount: 10000, dateISO: today, cashAffected: true, pocketId: 'operating' },
        ],
      },
    ])
    const result = review({ amount: 50000 })
    expect(result.order?.parts).toEqual([{ id: 'tres', amount: 50000 }])
    expect(result.rows?.map((r) => r.amount)).toEqual([0, 0, 50000])
    expect(result.before).toBe(100000)
    expect(result.remaining).toBe(50000)
    const allocations = [
      { id: 'uno', amount: 30000 },
      { id: 'dos', amount: 20000 },
      { id: 'tres', amount: 0 },
    ]
    expect(review({ amount: 50000, allocations }).order?.parts).toEqual(allocations.slice(0, 2))
    expect(review({ amount: 40000, allocations }).order).toBeUndefined()
  })
  test('requires a choice for ties or partial distributions and matches unique combinations', () => {
    const { review } = fixture([account('a', 30000), account('b', 30000), account('c', 50000)])
    expect(review({ amount: 30000 }).order).toBeUndefined()
    expect(review({ amount: 40000 }).order).toBeUndefined()
    expect(review({ amount: 80000 }).order).toBeUndefined()
    expect(review({ amount: 60000 }).order?.parts.map((p) => p.id)).toEqual(['a', 'b'])
    expect(review({ mode: 'full' }).principal).toBe(110000)
  })
  test('does not offer income while another account still has a balance', () => {
    const { review } = fixture([account('a', 50000), account('b', 60000)])
    const result = review({ targetId: 'a', amount: 70000 })
    expect(result.order).toBeUndefined()
    expect(result.choices.some((c) => c.patch.extraIncome)).toBe(false)
    expect(review({ targetId: 'a', amount: 70000, ...result.choices[0]?.patch }).rows).toHaveLength(
      2,
    )
  })
  test('requires one target for a scheduled or extra payment and rejects excessive amounts', () => {
    const { review } = fixture([], [loan('a', 50000), loan('b', 60000)])
    expect(review({ mode: 'installment' }).order).toBeUndefined()
    expect(review({ mode: 'extra', amount: 20000 }).order).toBeUndefined()
    expect(review({ amount: 120000 }).order).toBeUndefined()
    expect(review({ amount: 50000 }).order?.parts).toEqual([{ id: 'a', amount: 50000 }])
    expect(review({ mode: 'installment', targetId: 'a' }).principal).toBe(20000)
  })
  test('excess requires explicit income; figures exclude income from principal', () => {
    const { review } = fixture([account('a', 50000)])
    const result = review({ amount: 55000 })
    expect(result.order).toBeUndefined()
    const choice = result.choices.find((c) => c.patch.extraIncome === 5000)
    expect(review({ amount: 55000, ...choice?.patch })).toMatchObject({
      principal: 50000,
      remaining: 0,
      before: 50000,
      order: { extraIncome: 5000 },
    })
    expect(review({ mode: 'half' }).principal).toBe(25000)
  })
  test('payment by name uses schedule, previews interest and principal without changing state', () => {
    const { review, state } = fixture([], [loan('Moto', 100000, { annualRateEA: 12 })])
    const before = JSON.stringify(state)
    const payment = review({ party: 'moto', mode: 'installment' })
    expect(payment.order?.parts[0]?.amount).toBe(20000)
    expect(payment.interest).toBeGreaterThan(0)
    expect(payment.principal! + payment.interest!).toBe(20000)
    expect(review({ mode: 'full' }).remaining).toBe(0)
    expect(review({ mode: 'extra', amount: 12000 })).toMatchObject({
      interest: 0,
      remaining: 88000,
      order: { extraPrincipal: true },
    })
    expect(JSON.stringify(state)).toBe(before)
  })
  test('splits among same creditor only, preserves declared total, validates through engine', () => {
    const { review } = fixture(
      [],
      [loan('uno', 50000), loan('dos', 60000), loan('otro', 40000, { creditor: 'Pedro' })],
    )
    const allocations = [
      { id: 'uno', amount: 20000 },
      { id: 'dos', amount: 10000 },
    ]
    expect(review({ amount: 30000 }).rows).toHaveLength(2)
    expect(review({ amount: 30000, allocations }).remaining).toBe(80000)
    expect(
      review({ amount: 30000, allocations: [{ id: 'otro', amount: 30000 }] }).order,
    ).toBeUndefined()
    expect(review({ amount: 30000, allocations, dateISO: '2026-12-02' }).order).toBeUndefined()
    expect(review({ amount: 30000, allocations, pocketId: 'gone' }).order).toBeUndefined()
  })
  test('does not substitute a fixed payment for unknown statement or minimum', () => {
    const card = loan('Visa', 300000, { kind: 'credit_card' })
    const { review } = fixture([], [card])
    expect(review({ mode: 'minimum' }).order).toBeUndefined()
    expect(review({ mode: 'statement' }).order).toBeUndefined()
    const billed = fixture(
      [],
      [{ ...card, currentStatementOverride: { amount: 35000, dueDateISO: '2026-12-10' } }],
    )
    expect(billed.review({ mode: 'statement' }).principal).toBe(35000)
    const minimum = fixture([], [{ ...card, paymentStrategy: 'minimum_estimated' }])
    expect(minimum.review({ mode: 'minimum' }).principal).toBe(50000)
  })
  test('combines duplicate and overdraft warnings, ignores reversed entries and noncash overdraft', () => {
    const { review, state } = fixture([], [loan('uno', 50000)])
    const entry = {
      id: 'p',
      kind: 'debt_payment' as const,
      sourceId: 'uno',
      effectiveDateISO: today,
      recordedDateISO: today,
      amount: -20000,
      pocketDeltas: { operating: -20000 },
      cashAffected: true,
      title: 'uno',
      category: 'Deudas',
    }
    state.ledger = [entry]
    expect(review({ amount: 20000 }).warning).toMatch(/duplicado.*negativo/)
    state.ledger = [
      entry,
      { ...entry, id: 'r', kind: 'debt_payment_reversal', reversesId: 'p', amount: 20000 },
    ]
    expect(review({ amount: 20000, affectsCash: false }).warning).toBeUndefined()
  })
})
