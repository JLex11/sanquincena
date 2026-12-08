import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { appendLedgerEntry } from '../../ledger'
import { projectCashFlow } from '../../projection'
import type { Debt, FinancialState, MovementRule } from '../../types'
import { commandToRuleDraft, parseAssistantCommandsJson, resolveDebtForCommand } from '../commands'
import { buildAssistantSnapshot } from '../snapshot'

function makeBaseState(todayISO: string): FinancialState {
  const base = createEmptyFinancialState(todayISO)
  const rentRule: MovementRule = {
    id: 'rule-rent',
    title: 'Arriendo',
    kind: 'expense',
    amount: 1_200_000,
    frequency: 'monthly',
    startDateISO: '2026-12-01',
    dayOfMonth: 15,
    pocketId: 'operating',
    category: 'Vivienda',
    active: true,
  }
  const salaryRule: MovementRule = {
    id: 'rule-salary',
    title: 'Nómina',
    kind: 'income',
    amount: 3_000_000,
    frequency: 'monthly',
    startDateISO: '2026-12-01',
    dayOfMonth: 20,
    pocketId: 'operating',
    category: 'Ingresos',
    active: true,
  }
  const cardDebt: Debt = {
    id: 'debt-visa',
    name: 'Visa Bancolombia',
    kind: 'credit_card',
    balance: 900_000,
    monthlyPayment: 200_000,
    annualRateEA: 0.28,
    cutoffDay: 10,
    paymentDay: 25,
    extraPayments: [],
    active: true,
  }

  let state: FinancialState = {
    ...base,
    initialized: true,
    pockets: [
      {
        id: 'operating',
        name: 'Cuenta operativa',
        balance: 1_500_000,
        rateEA: 0,
        system: true,
        createdAtISO: todayISO,
      },
      {
        id: 'remunerated',
        name: 'Bolsillo remunerado',
        balance: 800_000,
        rateEA: 0.11,
        createdAtISO: todayISO,
      },
    ],
    liquidityFloor: 500_000,
    rules: [rentRule, salaryRule],
    debts: [cardDebt],
  }

  state = appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: '2026-12-03',
    recordedDateISO: '2026-12-03',
    amount: -45_000,
    pocketDeltas: { operating: -45_000 },
    title: 'Almuerzo',
    category: 'Comida',
  })

  return state
}

describe('assistantBridge — snapshot', () => {
  test('builds pocket balances, monthly paid vs committed totals, debts, and upcoming items', () => {
    const todayISO = '2026-12-06'
    const state = makeBaseState(todayISO)
    const projection = projectCashFlow(state, { startDateISO: todayISO, horizonDays: 60 })

    const snapshot = buildAssistantSnapshot(state, projection, todayISO, '2026-12-06T12:00:00.000Z')

    expect(snapshot.schemaVersion).toBe(1)
    expect(snapshot.pockets.operatingBalance).toBe(1_500_000)
    expect(snapshot.pockets.remuneratedBalance).toBe(800_000)
    expect(snapshot.pockets.totalBalance).toBe(2_300_000)
    expect(snapshot.pockets.remuneratedRateEA).toBe(0.11)
    expect(snapshot.pockets.items).toHaveLength(2)
    expect(snapshot.pockets.items?.[1]).toMatchObject({
      id: 'remunerated',
      balance: 800_000,
      rateEA: 0.11,
      archived: false,
    })
    expect(snapshot.liquidityFloor).toBe(500_000)
    expect(snapshot.currentMonth.monthISO).toBe('2026-12')
    expect(snapshot.currentMonth.paidExpense).toBe(45_000)
    expect(snapshot.currentMonth.paidIncome).toBe(0)
    expect(snapshot.currentMonth.committedExpensePending).toBeGreaterThanOrEqual(1_200_000)
    expect(snapshot.currentMonth.committedIncomePending).toBe(3_000_000)
    expect(snapshot.debts).toHaveLength(1)
    expect(snapshot.debts[0]?.id).toBe('debt-visa')
    expect(snapshot.categories).toContain('Vivienda')
    expect(snapshot.categories).toContain('Comida')
    expect(snapshot.upcomingItems.length).toBeGreaterThan(0)
    expect(snapshot.upcomingItems.every((item) => item.source !== 'yield')).toBe(true)
  })
})

describe('assistantBridge — commands', () => {
  test('parses valid movement and debt payment commands and discards malformed entries', () => {
    const raw = JSON.stringify([
      {
        version: 1,
        id: 'cmd-1',
        type: 'register_movement',
        createdAtISO: '2026-12-06T13:00:00.000Z',
        source: 'android_appfunction',
        kind: 'expense',
        amount: 25_000,
        title: 'Almuerzo',
        category: 'Comida',
        pocketId: 'operating',
        dateISO: '2026-12-06',
        affectBalance: true,
      },
      {
        version: 1,
        id: 'cmd-1', // duplicate id should be skipped
        type: 'register_movement',
        createdAtISO: '2026-12-06T13:00:00.000Z',
        source: 'android_appfunction',
        kind: 'expense',
        amount: 99_000,
        title: 'Duplicado',
        category: 'Comida',
        pocketId: 'operating',
        dateISO: '2026-12-06',
        affectBalance: true,
      },
      {
        version: 1,
        id: 'cmd-bad',
        type: 'register_movement',
        source: 'android_appfunction',
        kind: 'expense',
        amount: -100,
      },
      {
        version: 1,
        id: 'cmd-2',
        type: 'register_debt_payment',
        createdAtISO: '2026-12-06T14:00:00.000Z',
        source: 'ios_appintent',
        debtName: 'Visa Bancolombia',
        mode: 'installment',
        amount: 200_000,
        dateISO: '2026-12-06',
        deductFromOperating: true,
      },
      {
        version: 1,
        id: 'cmd-extra-missing-amount',
        type: 'register_debt_payment',
        source: 'ios_appintent',
        debtName: 'Visa Bancolombia',
        mode: 'extra',
      },
    ])

    const commands = parseAssistantCommandsJson(raw, '2026-12-06')
    expect(commands).toHaveLength(2)
    expect(commands[0]?.type).toBe('register_movement')
    expect(commands[1]?.type).toBe('register_debt_payment')

    if (commands[0]?.type === 'register_movement') {
      const draft = commandToRuleDraft(commands[0])
      expect(draft.amount).toBe(25_000)
      expect(draft.frequency).toBe('once')
      expect(draft.category).toBe('Comida')
    }
  })

  test('resolves debt by id, exact name (accent-insensitive), or unique partial name', () => {
    const state = makeBaseState('2026-12-06')
    expect(
      resolveDebtForCommand(state.debts, {
        version: 1,
        id: 'c1',
        type: 'register_debt_payment',
        createdAtISO: '2026-12-06T00:00:00Z',
        source: 'android_appfunction',
        debtId: 'debt-visa',
        mode: 'installment',
        dateISO: '2026-12-06',
        deductFromOperating: true,
      })?.id,
    ).toBe('debt-visa')

    expect(
      resolveDebtForCommand(state.debts, {
        version: 1,
        id: 'c2',
        type: 'register_debt_payment',
        createdAtISO: '2026-12-06T00:00:00Z',
        source: 'ios_appintent',
        debtName: 'visa',
        mode: 'installment',
        dateISO: '2026-12-06',
        deductFromOperating: true,
      })?.id,
    ).toBe('debt-visa')
  })
})
