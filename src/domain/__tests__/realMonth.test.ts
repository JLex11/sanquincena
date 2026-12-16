import { expect, test } from 'bun:test'
import { findRegisteredDuplicate, recordRegisteredMovement } from '../../state/movementRegistry'
import { createMemoryStore } from '../../storage/kv'
import { accruePastPocketYield } from '../advanceDate'
import { createEmptyFinancialState, exportBackupJson, importBackupJson } from '../backup'
import { buildBudgetOverview } from '../budgets'
import { recordCardPurchaseInState } from '../cardPurchase'
import { suggestSplit } from '../collectionSplit'
import { recordDebtInstallment, reverseDebtInstallment } from '../debtPayment'
import { ledgerBalanceDeltas } from '../ledger'
import { updateOccurrenceException } from '../occurrenceException'
import { setOccurrencePaid } from '../occurrencePayment'
import { pocketBalance } from '../pockets'
import { createPocketTransfer } from '../pocketTransfer'
import { projectCashFlow } from '../projection'
import {
  recordCollectionSplit,
  reverseReceivableCollectionInState,
  upsertReceivableInState,
} from '../receivable'
import { reconcileRealBalanceToday } from '../reconciliation'
import type { FinancialState } from '../types'

const date = (day: number) => `2026-04-${String(day).padStart(2, '0')}`
function applied(result: { ok: true; state: FinancialState } | { ok: false; error: string }) {
  if (!result.ok) throw new Error(result.error)
  return result.state
}

test('30 días de uso: el libro explica cada bolsillo y la proyección no repite movimientos pagados', () => {
  let state = createEmptyFinancialState(date(1))
  state.initialized = true
  for (const pocket of state.pockets) {
    pocket.balance = pocket.id === 'operating' ? 350_000 : 0
    pocket.rateEA = 0
  }
  const common = { active: true, pocketId: 'operating', startDateISO: date(1) }
  state.rules = [
    {
      ...common,
      id: 'salary',
      title: 'Salario',
      kind: 'income',
      amount: 1_500_000,
      category: 'Ingresos',
      frequency: 'semimonthly',
      semimonthlyDays: [15, 30],
    },
    {
      ...common,
      id: 'rent',
      title: 'Arriendo',
      kind: 'expense',
      amount: 900_000,
      category: 'Hogar',
      frequency: 'monthly',
      dayOfMonth: 16,
    },
    {
      ...common,
      id: 'lunch',
      title: 'Almuerzo',
      kind: 'expense',
      amount: 18_500,
      category: 'Comida',
      frequency: 'once',
      startDateISO: date(2),
    },
  ]
  state.debts = [
    {
      id: 'card',
      kind: 'credit_card',
      name: 'Tarjeta',
      balance: 0,
      monthlyPayment: 0,
      annualRateEA: 0,
      cutoffDay: 15,
      paymentDay: 28,
      extraPayments: [],
      active: true,
    },
  ]
  const initial = projectCashFlow(state, { startDateISO: date(1), horizonDays: 30 })
  expect(initial.projectedEndTotal).toBe(350_000 + 3_000_000 - 900_000 - 18_500)
  const eventFor = (id: string, day: number) => {
    const key = `${id}:${date(day)}`
    const event = projectCashFlow(state, {
      startDateISO: state.anchorDateISO,
      horizonDays: 30,
    }).timelineEvents.find((row) => row.key === key)
    if (!event) throw new Error(key)
    return event
  }
  const registry = { store: createMemoryStore(), now: () => new Date('2026-04-02T18:00:00Z') }
  // Independent bank statement deltas. Days without entries must preserve both balances.
  const bank: Record<number, number> = {
    2: -18_500,
    3: 500,
    5: -20_000,
    14: 1_500_000,
    16: -900_000,
    17: -500_000,
    18: -250_000,
    19: -170_000,
    21: 420_000,
    22: -420_000,
    23: 420_000,
    26: -5_000,
    28: -90_000,
    30: 1_500_000,
  }
  let operating = 350_000
  for (let day = 1; day <= 30; day++) {
    const today = date(day)
    state = accruePastPocketYield(state, today)
    if (day === 2) {
      const lunch = eventFor('lunch', 2)
      state = setOccurrencePaid(state, lunch.key, true, lunch, true, today)
      const notification = { amount: -18_500, occurredAtISO: today, strongKey: 'bank-lunch' }
      recordRegisteredMovement({ ...notification, sourceKind: 'inbox', sourceId: 'a' }, registry)
      expect(findRegisteredDuplicate(notification, registry)?.sourceId).toBe('a')
      expect(setOccurrencePaid(state, lunch.key, true, lunch, true, today)).toBe(state)
    }
    if (day === 3) {
      const key = `lunch:${date(2)}`
      state = setOccurrencePaid(state, key, false, undefined, true, today)
      state = applied(
        updateOccurrenceException(state, key, {
          key,
          ruleId: 'lunch',
          originalDateISO: date(2),
          overrideAmount: 18_000,
        }),
      )
      state = setOccurrencePaid(state, key, true, eventFor('lunch', 2), true, date(2), today)
    }
    if (day === 5) {
      state.rules.push({
        ...common,
        id: 'forgot',
        title: 'Taxi olvidado',
        kind: 'expense',
        category: 'Transporte',
        frequency: 'once',
        amount: 20_000,
        startDateISO: date(4),
      })
      const trip = eventFor('forgot', 4)
      state = setOccurrencePaid(state, trip.key, true, trip, true, date(4), today)
      expect(state.ledger?.at(-1)).toMatchObject({
        effectiveDateISO: date(4),
        recordedDateISO: today,
      })
    }
    if (day === 7) {
      state = applied(
        recordCardPurchaseInState(
          state,
          {
            debtId: 'card',
            title: 'Libros',
            amount: 90_000,
            category: 'Educación',
            purchaseDateISO: today,
            installmentsTotal: 1,
            interestFree: true,
          },
          'books',
          today,
        ),
      )
      expect(state.debts[0]?.balance).toBe(90_000)
    }
    if (day === 14 || day === 16 || day === 30) {
      const scheduled = day === 16 ? eventFor('rent', 16) : eventFor('salary', day === 14 ? 15 : 30)
      state = setOccurrencePaid(state, scheduled.key, true, scheduled, true, today)
      if (day === 14)
        expect(
          projectCashFlow(state, { startDateISO: today, horizonDays: 2 }).projectedEndTotal,
        ).toBe(1_812_000)
    }
    if (day === 17)
      state = applied(
        createPocketTransfer(
          state,
          { from: 'operating', to: 'remunerated', amount: 500_000, dateISO: today },
          'savings',
          today,
        ),
      )
    if (day === 18 || day === 19) {
      state = upsertReceivableInState(
        state,
        String(day),
        {
          title: day === 18 ? 'Cena' : 'Viaje',
          debtor: 'Danilo',
          amount: day === 18 ? 250_000 : 170_000,
          expectedDateISO: date(21),
          collected: false,
        },
        { deductFromOperating: true, todayISO: today },
      ).state
    }
    if (day === 21 || day === 23) {
      const split = suggestSplit(state.receivables, 420_000)
      if (!split) throw new Error('Falta el reparto de Danilo')
      state = applied(
        recordCollectionSplit(
          state,
          { ...split, amount: 420_000, dateISO: today, affectsCash: true },
          `split:${day}`,
        ),
      )
      expect(state.receivables.every((row) => row.collected)).toBe(true)
      expect(
        state.ledger?.filter(
          (row) => row.effectiveDateISO === today && row.kind === 'receivable_collection',
        ),
      ).toHaveLength(1)
    }
    if (day === 22) {
      state = applied(importBackupJson(exportBackupJson(state)))
      state = applied(reverseReceivableCollectionInState(state, '19', 'split:21', today))
      expect(state.receivables.every((row) => !row.collected)).toBe(true)
    }
    if (day === 26) {
      state = reconcileRealBalanceToday(state, { totalBalance: 907_000 }, today)
      expect(state.ledger?.at(-1)).toMatchObject({ kind: 'balance_adjustment', amount: -5_000 })
    }
    if (day === 28) {
      state = applied(recordDebtInstallment(state, 'card', today, 'first'))
      state = applied(reverseDebtInstallment(state, 'card', today))
      state = applied(recordDebtInstallment(state, 'card', today, 'corrected'))
      expect(reverseDebtInstallment(state, 'card', today, 'first').ok).toBe(false)
      expect(state.debts[0]?.balance).toBe(0)
    }
    operating += bank[day] ?? 0
    const savings = day >= 17 ? 500_000 : 0
    const deltas = ledgerBalanceDeltas(state)
    expect({
      [today]: {
        operating: pocketBalance(state, 'operating'),
        savings: pocketBalance(state, 'remunerated'),
        ledgerOperating: 350_000 + (deltas.operating ?? 0),
        ledgerSavings: deltas.remunerated ?? 0,
      },
    }).toEqual({
      [today]: { operating, savings, ledgerOperating: operating, ledgerSavings: savings },
    })
  }
  const budget = buildBudgetOverview(
    state,
    [
      { category: 'Alimentación', monthlyLimit: 50_000 },
      { category: 'Transporte', monthlyLimit: 50_000 },
      { category: 'Educación', monthlyLimit: 100_000 },
    ],
    date(30),
  )
  expect(budget.totalSpent).toBe(128_000)
  expect(budget.totalRemaining).toBe(72_000)
  expect(budget.unbudgeted.some((item) => item.category === 'Deudas')).toBe(false)
  expect(projectCashFlow(state, { startDateISO: date(30), horizonDays: 1 }).projectedEndTotal).toBe(
    2_317_000,
  )
})
