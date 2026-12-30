import { describe, expect, test } from 'bun:test'
import { buildAnnualSummary } from '../annualSummary'
import { createEmptyFinancialState } from '../backup'

const TODAY = '2026-12-23'

describe('annualSummary.buildAnnualSummary', () => {
  test('aggregates income, expenses, yields, debt payments, collections, withholding, and top categories while ignoring reversed entries', () => {
    const state = createEmptyFinancialState(TODAY)
    state.pockets = [
      {
        id: 'operating',
        name: 'Operativa',
        balance: 1_200_000,
        rateEA: 0,
        system: true,
        createdAtISO: '2025-01-01',
      },
      {
        id: 'remunerated',
        name: 'Remunerada',
        balance: 3_800_000,
        rateEA: 0.1,
        createdAtISO: '2025-01-01',
      },
      {
        id: 'archived',
        name: 'Viejo',
        balance: 999_999,
        rateEA: 0,
        archived: true,
        createdAtISO: '2025-01-01',
      },
    ]
    state.payroll = {
      version: 1,
      enabled: true,
      salaryMode: 'manual',
      salaryRuleIds: [],
      manualMonthlySalary: 10_000_000,
      salaryInputMode: 'gross',
      employmentStartISO: '2025-01-01',
      employmentStartSource: 'manual',
      variableMonthlyPay: 0,
      transportAllowanceMode: 'none',
      monthlyWithholding: 450_000,
      vacationTakenByYear: {},
      vacationCarryoverDays: 0,
      parametersOverrides: {},
      cesantiasAcknowledged: {},
      dismissedPeriodKeys: [],
      schedule: { prima: true, intereses: true, cesantiasReminder: true, pocketId: 'operating' },
      scheduled: [],
      createdAtISO: '2025-01-01',
      updatedAtISO: '2026-01-01',
    }
    state.ledger = [
      {
        id: 'le-2025',
        kind: 'rule_payment',
        effectiveDateISO: '2025-11-15',
        recordedDateISO: '2025-11-15',
        amount: 2_000_000,
        pocketDeltas: { operating: 2_000_000 },
        cashAffected: true,
        title: 'Salario 2025',
        category: 'Ingresos',
      },
      {
        id: 'le-inc',
        kind: 'rule_payment',
        effectiveDateISO: '2026-02-15',
        recordedDateISO: '2026-02-15',
        amount: 5_000_000,
        pocketDeltas: { operating: 5_000_000 },
        cashAffected: true,
        title: 'Salario',
        category: 'Ingresos',
      },
      {
        id: 'le-exp1',
        kind: 'rule_payment',
        effectiveDateISO: '2026-03-01',
        recordedDateISO: '2026-03-01',
        amount: -1_500_000,
        pocketDeltas: { operating: -1_500_000 },
        cashAffected: true,
        title: 'Arriendo',
        category: 'Vivienda',
      },
      {
        id: 'le-exp2',
        kind: 'card_purchase',
        effectiveDateISO: '2026-04-10',
        recordedDateISO: '2026-04-10',
        amount: -600_000,
        pocketDeltas: {},
        cashAffected: false,
        title: 'Mercado',
        category: 'Comida',
      },
      {
        id: 'le-rev-orig',
        kind: 'rule_payment',
        effectiveDateISO: '2026-05-01',
        recordedDateISO: '2026-05-01',
        amount: -300_000,
        pocketDeltas: { operating: -300_000 },
        cashAffected: true,
        title: 'Duplicado',
        category: 'Comida',
      },
      {
        id: 'le-rev',
        kind: 'rule_payment_reversal',
        effectiveDateISO: '2026-05-02',
        recordedDateISO: '2026-05-02',
        amount: 300_000,
        pocketDeltas: { operating: 300_000 },
        cashAffected: true,
        title: 'Reverso duplicado',
        category: 'Comida',
        reversesId: 'le-rev-orig',
      },
      {
        id: 'le-yield',
        kind: 'yield_accrual',
        effectiveDateISO: '2026-06-01',
        recordedDateISO: '2026-06-01',
        amount: 120_000,
        pocketDeltas: { remunerated: 120_000 },
        cashAffected: true,
        title: 'Rendimiento',
        category: 'Rendimientos',
      },
      {
        id: 'le-debt',
        kind: 'debt_payment',
        effectiveDateISO: '2026-07-05',
        recordedDateISO: '2026-07-05',
        amount: -800_000,
        pocketDeltas: { operating: -800_000 },
        cashAffected: true,
        title: 'Cuota',
        category: 'Deudas',
      },
      {
        id: 'le-col',
        kind: 'receivable_collection',
        effectiveDateISO: '2026-08-01',
        recordedDateISO: '2026-08-01',
        amount: 250_000,
        pocketDeltas: { operating: 250_000 },
        cashAffected: true,
        title: 'Cobro',
        category: 'Cobros',
      },
    ]

    const summary = buildAnnualSummary(state, 2026)
    expect(summary.year).toBe(2026)
    expect(summary.availableYears).toEqual([2026, 2025])
    expect(summary.totalIncomeCop).toBe(5_000_000)
    expect(summary.totalExpenseCop).toBe(2_100_000)
    expect(summary.netFlowCop).toBe(2_900_000)
    expect(summary.yieldEarnedCop).toBe(120_000)
    expect(summary.debtPaymentsCop).toBe(800_000)
    expect(summary.receivablesCollectedCop).toBe(250_000)
    expect(summary.estimatedAnnualWithholdingCop).toBe(5_400_000)
    expect(summary.totalPocketBalanceCop).toBe(5_000_000)
    expect(summary.movementCount).toBe(6)
    expect(summary.topExpenseCategories).toEqual([
      { categoryId: 'Vivienda', totalCop: 1_500_000, count: 1 },
      { categoryId: 'Comida', totalCop: 600_000, count: 1 },
    ])
  })

  test('nets expense_refund against expenses instead of inflating income', () => {
    const state = createEmptyFinancialState(TODAY)
    state.ledger = [
      {
        id: 'le-sale',
        kind: 'rule_payment',
        effectiveDateISO: '2026-02-01',
        recordedDateISO: '2026-02-01',
        amount: 1_000_000,
        pocketDeltas: { operating: 1_000_000 },
        cashAffected: true,
        title: 'Salario',
        category: 'Ingresos',
      },
      {
        id: 'le-buy',
        kind: 'rule_payment',
        effectiveDateISO: '2026-03-01',
        recordedDateISO: '2026-03-01',
        amount: -300_000,
        pocketDeltas: { operating: -300_000 },
        cashAffected: true,
        title: 'Compra',
        category: 'Compras',
      },
      {
        id: 'le-refund',
        kind: 'expense_refund',
        effectiveDateISO: '2026-03-05',
        recordedDateISO: '2026-03-05',
        amount: 300_000,
        pocketDeltas: { operating: 300_000 },
        cashAffected: true,
        title: 'Devolución compra',
        category: 'Compras',
        sourceRecordId: 'le-buy',
      },
    ]
    const summary = buildAnnualSummary(state, 2026)
    expect(summary.totalIncomeCop).toBe(1_000_000)
    expect(summary.totalExpenseCop).toBe(0)
    expect(summary.topExpenseCategories).toEqual([])
  })

  test('returns zeroes for an empty ledger', () => {
    const state = createEmptyFinancialState(TODAY)
    state.ledger = []
    const summary = buildAnnualSummary(state, 2026)
    expect(summary.availableYears).toEqual([2026])
    expect(summary.totalIncomeCop).toBe(0)
    expect(summary.totalExpenseCop).toBe(0)
    expect(summary.netFlowCop).toBe(0)
    expect(summary.estimatedAnnualWithholdingCop).toBe(0)
    expect(summary.topExpenseCategories).toEqual([])
    expect(summary.movementCount).toBe(0)
  })
})
