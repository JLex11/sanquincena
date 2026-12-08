import { describe, expect, test } from 'bun:test'
import { generateDebtSchedule } from '../amortization'
import { exportBackupJson, importBackupJson } from '../backup'
import { firstDueDateForPurchase } from '../cardBilling'
import {
  previewCardPurchaseImpact,
  recordCardPurchaseInState,
  reverseCardPurchaseInState,
} from '../cardPurchase'
import { buildQueryLedger } from '../chat/query/ledger'
import {
  recordDebtInstallment,
  reverseDebtInstallment,
  setDebtStatementOverrideInState,
} from '../debtPayment'
import { pocketBalance } from '../pockets'
import { projectCashFlow } from '../projection'
import { type Debt, type FinancialState, SCHEMA_VERSION } from '../types'

function makeState(
  debts: Debt[],
  operatingBalance = 3_000_000,
  liquidityFloor = 500_000,
): FinancialState {
  return {
    schemaVersion: SCHEMA_VERSION,
    initialized: true,
    anchorDateISO: '2026-05-01',
    pockets: [
      {
        id: 'operating',
        name: 'Cuenta operativa',
        balance: operatingBalance,
        rateEA: 0,
        system: true,
        createdAtISO: '2026-05-01',
      },
      {
        id: 'remunerated',
        name: 'Bolsillo remunerado',
        balance: 0,
        rateEA: 0.1,
        createdAtISO: '2026-05-01',
      },
    ],
    liquidityFloor,
    rules: [],
    exceptions: {},
    paidOccurrenceKeys: {},
    ledger: [],
    transfers: [],
    debts,
    receivables: [],
  }
}

function makeCard(overrides: Partial<Debt> = {}): Debt {
  return {
    id: 'card-nu',
    name: 'Tarjeta Nu',
    kind: 'credit_card',
    balance: 0,
    monthlyPayment: 0,
    annualRateEA: 0.28,
    cutoffDay: 15,
    paymentDay: 28,
    extraPayments: [],
    active: true,
    ...overrides,
  }
}

describe('cardBilling · cutoffDay -> paymentDay cycles', () => {
  test('same-month paymentDay > cutoffDay bills on or before cutoff in same month, after cutoff in next month', () => {
    expect(firstDueDateForPurchase('2026-05-10', 15, 28)).toBe('2026-05-28')
    expect(firstDueDateForPurchase('2026-05-15', 15, 28)).toBe('2026-05-28')
    expect(firstDueDateForPurchase('2026-05-16', 15, 28)).toBe('2026-06-28')
  })

  test('cross-month paymentDay <= cutoffDay bills in the month following the closing cutoff', () => {
    expect(firstDueDateForPurchase('2026-05-10', 20, 5)).toBe('2026-06-05')
    expect(firstDueDateForPurchase('2026-05-20', 20, 5)).toBe('2026-06-05')
    expect(firstDueDateForPurchase('2026-05-21', 20, 5)).toBe('2026-07-05')
  })

  test('clamps short months such as February', () => {
    expect(firstDueDateForPurchase('2026-02-28', 31, 5)).toBe('2026-03-05')
    expect(firstDueDateForPurchase('2026-01-31', 31, 30)).toBe('2026-02-28')
  })
})

describe('credit card variable schedule & installment plans', () => {
  test('combines 1-installment and multi-installment purchases and drops payment when shorter plan ends', () => {
    let state = makeState([makeCard()])
    const p1 = recordCardPurchaseInState(
      state,
      {
        debtId: 'card-nu',
        title: 'Mercado',
        amount: 300_000,
        category: 'Mercado',
        purchaseDateISO: '2026-05-10',
        installmentsTotal: 1,
      },
      'cp-1',
      '2026-05-10',
    )
    expect(p1.ok).toBe(true)
    if (!p1.ok) return
    state = p1.state

    const p2 = recordCardPurchaseInState(
      state,
      {
        debtId: 'card-nu',
        title: 'Monitor',
        amount: 600_000,
        category: 'Tecnología',
        purchaseDateISO: '2026-05-12',
        installmentsTotal: 3,
        interestFree: true,
      },
      'cp-2',
      '2026-05-12',
    )
    expect(p2.ok).toBe(true)
    if (!p2.ok) return
    state = p2.state

    // Operating balance must remain untouched on purchase date
    expect(pocketBalance(state, 'operating')).toBe(3_000_000)
    const card = state.debts[0]!
    expect(card.balance).toBe(900_000)

    const schedule = generateDebtSchedule(card, '2026-05-01')
    expect(schedule.payoffMonths).toBe(3)
    expect(schedule.rows).toHaveLength(3)
    // Month 1 (May 28): 300k (1-installment) + 200k (1/3 of Monitor) = 500k
    expect(schedule.rows[0]!.dateISO).toBe('2026-05-28')
    expect(schedule.rows[0]!.payment).toBe(500_000)
    // Month 2 (Jun 28): 1-installment finished -> drops to 200k
    expect(schedule.rows[1]!.dateISO).toBe('2026-06-28')
    expect(schedule.rows[1]!.payment).toBe(200_000)
    // Month 3 (Jul 28): final 200k -> balance reaches $0
    expect(schedule.rows[2]!.dateISO).toBe('2026-07-28')
    expect(schedule.rows[2]!.payment).toBe(200_000)
    expect(schedule.rows[2]!.endingBalance).toBe(0)
  })

  test('purchase made after cutoff with $0 base balance skips empty current cycle', () => {
    const state = makeState([makeCard({ cutoffDay: 15, paymentDay: 28 })])
    const res = recordCardPurchaseInState(
      state,
      {
        debtId: 'card-nu',
        title: 'Cena',
        amount: 120_000,
        category: 'Restaurantes',
        purchaseDateISO: '2026-05-16',
        installmentsTotal: 1,
      },
      'cp-after',
      '2026-05-16',
    )
    expect(res.ok).toBe(true)
    if (!res.ok) return

    const schedule = generateDebtSchedule(res.state.debts[0]!, '2026-05-16')
    expect(schedule.rows).toHaveLength(1)
    expect(schedule.rows[0]!.dateISO).toBe('2026-06-28')
    expect(schedule.rows[0]!.payment).toBe(120_000)
  })

  test('minimum_estimated strategy produces decreasing monthly payments as balance shrinks', () => {
    const card = makeCard({
      balance: 2_400_000,
      monthlyPayment: 0,
      paymentStrategy: 'minimum_estimated',
      minimumTermMonths: 24,
      annualRateEA: 0.24,
    })
    const schedule = generateDebtSchedule(card, '2026-05-01')
    expect(schedule.negativeAmortization).toBe(false)
    expect(schedule.payoffMonths).not.toBeNull()
    expect(schedule.rows[0]!.payment).toBeGreaterThan(schedule.rows[5]!.payment)
    expect(schedule.rows[schedule.rows.length - 1]!.endingBalance).toBe(0)
  })

  test('currentStatementOverride adjusts only the matched cycle without altering subsequent months', () => {
    let state = makeState([makeCard()])
    const p = recordCardPurchaseInState(
      state,
      {
        debtId: 'card-nu',
        title: 'Laptop',
        amount: 900_000,
        category: 'Tecnología',
        purchaseDateISO: '2026-05-05',
        installmentsTotal: 3,
        interestFree: true,
      },
      'cp-lap',
      '2026-05-05',
    )
    expect(p.ok).toBe(true)
    if (!p.ok) return
    state = p.state

    const ov = setDebtStatementOverrideInState(state, 'card-nu', {
      dueDateISO: '2026-05-28',
      amount: 350_000,
    })
    expect(ov.ok).toBe(true)
    if (!ov.ok) return

    const schedule = generateDebtSchedule(ov.state.debts[0]!, '2026-05-05')
    expect(schedule.rows[0]!.payment).toBe(350_000)
    expect(schedule.rows[1]!.payment).toBe(275_000)
    expect(schedule.rows[2]!.payment).toBe(275_000)
    expect(schedule.rows[2]!.endingBalance).toBe(0)
  })
})

describe('payment, reversal, zero double-counting & backup roundtrip', () => {
  test('paying card installment advances plans, avoids double-counting in query ledger, and reverses cleanly', () => {
    let state = makeState([makeCard()])
    const p = recordCardPurchaseInState(
      state,
      {
        debtId: 'card-nu',
        title: 'Audífonos',
        amount: 300_000,
        category: 'Tecnología',
        purchaseDateISO: '2026-05-10',
        installmentsTotal: 1,
      },
      'cp-aud',
      '2026-05-10',
    )
    expect(p.ok).toBe(true)
    if (!p.ok) return
    state = p.state

    // Pay the May 28 cycle
    const paid = recordDebtInstallment(state, 'card-nu', '2026-05-28', 'pay-1', '2026-05-28', true)
    expect(paid.ok).toBe(true)
    if (!paid.ok) return

    expect(pocketBalance(paid.state, 'operating')).toBe(2_700_000)
    expect(paid.state.debts[0]!.balance).toBe(0)
    expect(paid.state.debts[0]!.installmentPlans![0]!.installmentsPaid).toBe(1)

    // Query ledger for May 2026 must count ONLY -300_000 (not -600_000!)
    const queryLedger = buildQueryLedger(
      paid.state,
      '2026-05-01',
      '2026-05-31',
      'paid',
      '2026-05-28',
    )
    const totalExpense = queryLedger.entries.reduce(
      (sum, entry) => sum + (entry.kind === 'expense' ? entry.amount : 0),
      0,
    )
    expect(totalExpense).toBe(300_000)
    expect(queryLedger.entries[0]!.category).toBe('Tecnología')

    // Reverse installment restores balance, operating pocket, and installmentsPaid
    const undone = reverseDebtInstallment(paid.state, 'card-nu', '2026-05-28')
    expect(undone.ok).toBe(true)
    if (!undone.ok) return
    expect(pocketBalance(undone.state, 'operating')).toBe(3_000_000)
    expect(undone.state.debts[0]!.balance).toBe(300_000)
    expect(undone.state.debts[0]!.installmentPlans![0]!.installmentsPaid).toBe(0)

    // Reversing unpaid purchase restores balance to 0
    const revPurchase = reverseCardPurchaseInState(undone.state, 'card-nu', 'cp-aud', '2026-05-28')
    expect(revPurchase.ok).toBe(true)
    if (!revPurchase.ok) return
    expect(revPurchase.state.debts[0]!.balance).toBe(0)
    expect(revPurchase.state.debts[0]!.installmentPlans![0]!.reversed).toBe(true)
  })

  test('previewCardPurchaseImpact detects liquidity floor breach on 1 installment vs safe on 6 installments', () => {
    const state = makeState([makeCard()], 1_000_000, 600_000)
    const oneShot = previewCardPurchaseImpact(
      state,
      {
        debtId: 'card-nu',
        title: 'Televisor',
        amount: 600_000,
        category: 'Hogar',
        purchaseDateISO: '2026-05-10',
        installmentsTotal: 1,
      },
      '2026-05-10',
    )
    expect(oneShot).not.toBeNull()
    expect(oneShot!.newPayment).toBe(600_000)
    expect(oneShot!.projectedTotalOnDueDate).toBe(400_000)
    expect(oneShot!.breachesFloor).toBe(true)

    const sixMonths = previewCardPurchaseImpact(
      state,
      {
        debtId: 'card-nu',
        title: 'Televisor',
        amount: 600_000,
        category: 'Hogar',
        purchaseDateISO: '2026-05-10',
        installmentsTotal: 6,
        interestFree: true,
      },
      '2026-05-10',
    )
    expect(sixMonths).not.toBeNull()
    expect(sixMonths!.newPayment).toBe(100_000)
    expect(sixMonths!.projectedTotalOnDueDate).toBe(900_000)
    expect(sixMonths!.breachesFloor).toBe(false)
  })

  test('projection emits card_purchase history event with zero cash impact on purchase day and debits on paymentDay', () => {
    const base = makeState([makeCard()], 2_000_000, 500_000)
    const res = recordCardPurchaseInState(
      base,
      {
        debtId: 'card-nu',
        title: 'Zapatos',
        amount: 250_000,
        category: 'Ropa',
        purchaseDateISO: '2026-05-10',
        installmentsTotal: 1,
      },
      'cp-zap',
      '2026-05-10',
    )
    expect(res.ok).toBe(true)
    if (!res.ok) return

    const proj = projectCashFlow(res.state, {
      startDateISO: '2026-05-10',
      horizonDays: 30,
    })
    const purchaseEv = proj.timelineEvents.find((e) => e.source === 'card_purchase')
    expect(purchaseEv).toBeDefined()
    expect(purchaseEv!.amount).toBe(-250_000)
    expect(purchaseEv!.balanceAfter).toBe(2_000_000)

    const debtEv = proj.timelineEvents.find((e) => e.source === 'debt')
    expect(debtEv).toBeDefined()
    expect(debtEv!.scheduledDateISO).toBe('2026-05-28')
    expect(debtEv!.amount).toBe(-250_000)
    expect(debtEv!.balanceAfter).toBe(1_750_000)
  })

  test('backup export and import preserves installmentPlans, strategy, cardLast4 and statementOverride', () => {
    let state = makeState([
      makeCard({
        paymentStrategy: 'minimum_estimated',
        minimumTermMonths: 24,
        cardLast4: '4321',
      }),
    ])
    const p = recordCardPurchaseInState(
      state,
      {
        debtId: 'card-nu',
        title: 'Vuelo',
        amount: 800_000,
        category: 'Viajes',
        purchaseDateISO: '2026-05-05',
        installmentsTotal: 4,
        interestFree: true,
      },
      'cp-fly',
      '2026-05-05',
    )
    expect(p.ok).toBe(true)
    if (!p.ok) return
    state = p.state

    const ov = setDebtStatementOverrideInState(state, 'card-nu', {
      dueDateISO: '2026-05-28',
      amount: 215_000,
    })
    expect(ov.ok).toBe(true)
    if (!ov.ok) return

    const json = exportBackupJson(ov.state)
    const imported = importBackupJson(json)
    expect(imported.ok).toBe(true)
    if (!imported.ok) return
    const debt = imported.state.debts[0]!
    expect(debt.paymentStrategy).toBe('minimum_estimated')
    expect(debt.cardLast4).toBe('4321')
    expect(debt.installmentPlans).toHaveLength(1)
    expect(debt.currentStatementOverride).toEqual({ dueDateISO: '2026-05-28', amount: 215_000 })
  })
})
