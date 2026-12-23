import { describe, expect, test } from 'bun:test'
import { generateDebtSchedule } from '../amortization'
import { createEmptyFinancialState, exportBackupJson, importBackupJson } from '../backup'
import { debtMonthlyFees } from '../cardBilling'
import { projectCashFlow } from '../projection'
import { resolveRuleCopAmount } from '../ruleSchedule'
import type { Debt, MovementRule } from '../types'

const TODAY = '2026-03-01'

function makeDebt(overrides: Partial<Debt> = {}): Debt {
  return {
    id: 'd-1',
    name: 'Tarjeta Oro',
    kind: 'credit_card',
    balance: 1_000_000,
    monthlyPayment: 300_000,
    annualRateEA: 0.24,
    cutoffDay: 15,
    paymentDay: 25,
    extraPayments: [],
    active: true,
    ...overrides,
  }
}

describe('debt monthly fees and USD rule TRM', () => {
  test('debtMonthlyFees returns 0 when omitted and sums management + insurance fees', () => {
    expect(debtMonthlyFees(makeDebt())).toBe(0)
    expect(
      debtMonthlyFees(makeDebt({ monthlyManagementFee: 25_000, monthlyInsuranceFee: 8_500 })),
    ).toBe(33_500)
  })

  test('generateDebtSchedule and projection add monthly fees without altering principal amortization', () => {
    const baseDebt = makeDebt()
    const feeDebt = makeDebt({ monthlyManagementFee: 25_000, monthlyInsuranceFee: 5_000 })

    const baseSchedule = generateDebtSchedule(baseDebt, TODAY, 3)
    const feeSchedule = generateDebtSchedule(feeDebt, TODAY, 3)
    expect(feeSchedule.rows).toHaveLength(baseSchedule.rows.length)
    for (let i = 0; i < baseSchedule.rows.length; i++) {
      expect(feeSchedule.rows[i]!.principal).toBe(baseSchedule.rows[i]!.principal)
      expect(feeSchedule.rows[i]!.endingBalance).toBe(baseSchedule.rows[i]!.endingBalance)
      expect(feeSchedule.rows[i]!.payment).toBe(baseSchedule.rows[i]!.payment + 30_000)
    }

    const baseState = createEmptyFinancialState(TODAY)
    baseState.debts = [baseDebt]
    const feeState = createEmptyFinancialState(TODAY)
    feeState.debts = [feeDebt]

    const baseProj = projectCashFlow(baseState, { startDateISO: TODAY, horizonDays: 60 })
    const feeProj = projectCashFlow(feeState, { startDateISO: TODAY, horizonDays: 60 })
    const baseEvent = baseProj.timelineEvents.find((e) => e.source === 'debt')
    const feeEvent = feeProj.timelineEvents.find((e) => e.source === 'debt')
    expect(feeEvent?.amount).toBe((baseEvent?.amount ?? 0) - 30_000)
  })

  test('resolveRuleCopAmount converts USD with manual TRM and falls back to rule.amount', () => {
    const copRule: MovementRule = {
      id: 'r-1',
      title: 'Arriendo',
      kind: 'expense',
      amount: 1_200_000,
      frequency: 'monthly',
      startDateISO: TODAY,
      pocketId: 'operating',
      category: 'Vivienda',
      active: true,
    }
    expect(resolveRuleCopAmount(copRule)).toBe(1_200_000)

    const usdRule: MovementRule = {
      ...copRule,
      id: 'r-usd',
      title: 'Netflix',
      subscription: true,
      amount: 0,
      foreignAmount: 15.99,
      foreignCurrency: 'USD',
      exchangeRate: 4_100,
    }
    expect(resolveRuleCopAmount(usdRule)).toBe(Math.round(15.99 * 4_100))

    const state = createEmptyFinancialState(TODAY)
    state.rules = [usdRule]
    const proj = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 35 })
    const ev = proj.timelineEvents.find((e) => e.ruleId === 'r-usd')
    expect(ev?.amount).toBe(-Math.round(15.99 * 4_100))
  })

  test('backup round-trips debt fees and USD rule fields cleanly', () => {
    const state = createEmptyFinancialState(TODAY)
    state.debts = [makeDebt({ monthlyManagementFee: 19_900, monthlyInsuranceFee: 4_100 })]
    state.rules = [
      {
        id: 'r-usd',
        title: 'Cloud',
        kind: 'expense',
        subscription: true,
        amount: 41_000,
        foreignAmount: 10,
        foreignCurrency: 'USD',
        exchangeRate: 4_100,
        frequency: 'monthly',
        startDateISO: TODAY,
        pocketId: 'operating',
        category: 'Servicios',
        active: true,
      },
    ]

    const imported = importBackupJson(exportBackupJson(state))
    expect(imported.ok).toBe(true)
    if (!imported.ok) return
    expect(imported.state.debts[0]?.monthlyManagementFee).toBe(19_900)
    expect(imported.state.debts[0]?.monthlyInsuranceFee).toBe(4_100)
    expect(imported.state.rules[0]?.foreignAmount).toBe(10)
    expect(imported.state.rules[0]?.foreignCurrency).toBe('USD')
    expect(imported.state.rules[0]?.exchangeRate).toBe(4_100)
  })
})
