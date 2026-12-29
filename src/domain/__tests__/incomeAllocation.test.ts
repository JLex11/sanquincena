import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { applyIncomeAllocation } from '../incomeAllocation'
import type { FinancialState, Goal } from '../types'

function state(): FinancialState {
  const s = createEmptyFinancialState('2026-03-10')
  s.initialized = true
  s.pockets = [
    {
      id: 'operating',
      name: 'Cuenta operativa',
      balance: 0,
      rateEA: 0,
      system: true,
      createdAtISO: '2026-01-01',
    },
    { id: 'goal-pocket', name: 'Meta: Moto', balance: 0, rateEA: 0, createdAtISO: '2026-01-01' },
  ]
  s.debts = [
    {
      id: 'debt-1',
      name: 'Tarjeta',
      kind: 'credit_card',
      balance: 500_000,
      monthlyPayment: 100_000,
      annualRateEA: 0.28,
      cutoffDay: 20,
      paymentDay: 5,
      extraPayments: [],
      active: true,
      scheduleStartDateISO: '2026-03-10',
    },
  ]
  s.goals = [
    {
      id: 'goal-1',
      title: 'Moto',
      targetAmount: 3_000_000,
      pocketId: 'goal-pocket',
      createdAtISO: '2026-01-01',
      status: 'active',
    },
  ]
  return s
}

const ids = { debtRecordId: 'ep-1', transferId: 'tr-1' }

describe('incomeAllocation', () => {
  test('allocates a recorded bonus without adding a second income or using another pocket', () => {
    const dateISO = '2026-03-10'
    const bonus = applyIncomeAllocation(state(), { amount: 900_000, dateISO, title: 'Prima' }, ids)
    if (!bonus.ok) throw new Error(bonus.error)
    const result = applyIncomeAllocation(
      bonus.state,
      {
        source: 'operating',
        dateISO,
        debt: { debtId: 'debt-1', amount: 200_000 },
        goal: { goalId: 'goal-1', amount: 300_000 },
      },
      ids,
    )
    if (!result.ok) throw new Error(result.error)
    expect(result.applied).toEqual({ income: 0, debt: 200_000, goal: 300_000, kept: 400_000 })
    expect(result.state.pockets.map((p) => p.balance)).toEqual([400_000, 300_000])
    expect(result.state.debts[0]?.balance).toBe(300_000)
    expect(result.state.ledger?.filter((e) => e.kind === 'rule_payment')).toEqual(
      bonus.state.ledger,
    )
  })

  test('rejects empty, unfunded and partially invalid allocations from the operating pocket', () => {
    const s = state()
    s.pockets[0]!.balance = 100_000
    s.pockets[1]!.balance = 900_000
    const before = JSON.stringify(s)
    const base = { source: 'operating' as const, dateISO: '2026-03-10' }
    const debt = { debtId: 'debt-1', amount: 80_000 }
    for (const input of [
      base,
      { ...base, debt, goal: { goalId: 'goal-1', amount: 30_000 } },
      { ...base, debt, goal: { goalId: 'missing', amount: 10_000 } },
      { ...base, debt, goal: { goalId: 'goal-1', amount: Number.NaN } },
    ]) {
      expect(applyIncomeAllocation(s, input, ids).ok).toBe(false)
      expect(JSON.stringify(s)).toBe(before)
    }
  })

  test('lands the income, pays debt, fills a goal and keeps the rest', () => {
    const result = applyIncomeAllocation(
      state(),
      {
        amount: 1_000_000,
        dateISO: '2026-03-10',
        title: 'Prima',
        debt: { debtId: 'debt-1', amount: 300_000 },
        goal: { goalId: 'goal-1', amount: 400_000 },
      },
      ids,
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.applied).toEqual({
      income: 1_000_000,
      debt: 300_000,
      goal: 400_000,
      kept: 300_000,
    })
    expect(result.state.pockets.find((p) => p.id === 'operating')?.balance).toBe(300_000)
    expect(result.state.pockets.find((p) => p.id === 'goal-pocket')?.balance).toBe(400_000)
    expect(result.state.debts[0]?.balance).toBe(200_000)
    expect(
      result.state.ledger?.some((entry) => entry.title === 'Prima' && entry.amount === 1_000_000),
    ).toBe(true)
    expect(
      result.state.ledger?.some(
        (entry) => entry.kind === 'debt_payment' && entry.amount === -300_000,
      ),
    ).toBe(true)
  })

  test('rejects allocating more than the income', () => {
    const result = applyIncomeAllocation(
      state(),
      {
        amount: 100_000,
        dateISO: '2026-03-10',
        debt: { debtId: 'debt-1', amount: 80_000 },
        goal: { goalId: 'goal-1', amount: 30_000 },
      },
      ids,
    )
    expect(result.ok).toBe(false)
  })

  test('rejects an inactive goal without touching the debt', () => {
    const s = state()
    s.goals = [{ ...s.goals![0]!, status: 'archived' } as Goal]
    const result = applyIncomeAllocation(
      s,
      {
        amount: 500_000,
        dateISO: '2026-03-10',
        debt: { debtId: 'debt-1', amount: 100_000 },
        goal: { goalId: 'goal-1', amount: 100_000 },
      },
      ids,
    )
    expect(result.ok).toBe(false)
    expect(s.debts[0]?.balance).toBe(500_000)
  })

  test('rejects an invalid amount and a missing debt', () => {
    expect(applyIncomeAllocation(state(), { amount: 0, dateISO: '2026-03-10' }, ids).ok).toBe(false)
    expect(
      applyIncomeAllocation(
        state(),
        { amount: 100_000, dateISO: '2026-03-10', debt: { debtId: 'missing', amount: 10_000 } },
        ids,
      ).ok,
    ).toBe(false)
  })
})
