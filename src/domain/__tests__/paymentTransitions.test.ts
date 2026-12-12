import { describe, expect, test } from 'bun:test'
import { accruePastPocketYield, futureFinancialDate } from '../advanceDate'
import { generateDebtSchedule } from '../amortization'
import { createEmptyFinancialState, exportBackupJson, importBackupJson } from '../backup'
import {
  blockPreviousDebtPaymentReversals,
  recordDebtInstallment,
  recordExtraDebtPaymentInState,
  reverseDebtInstallment,
} from '../debtPayment'
import { daysInTwelveMonthHorizon } from '../format'
import { updateOccurrenceException } from '../occurrenceException'
import { setOccurrencePaid } from '../occurrencePayment'
import { pocketBalance } from '../pockets'
import { projectCashFlow } from '../projection'
import {
  deleteReceivableFromState,
  saveReceivableDetails,
  setReceivableCollected,
  upsertReceivableInState,
} from '../receivable'
import { reconcileRealBalanceToday } from '../reconciliation'
import type { FinancialState } from '../types'

function setPocketBalance(state: FinancialState, pocketId: string, balance: number) {
  const pocket = state.pockets.find((item) => item.id === pocketId)
  if (!pocket) throw new Error(`Missing pocket ${pocketId}`)
  pocket.balance = balance
}

function setPocketRateEA(state: FinancialState, pocketId: string, rateEA: number) {
  const pocket = state.pockets.find((item) => item.id === pocketId)
  if (!pocket) throw new Error(`Missing pocket ${pocketId}`)
  pocket.rateEA = rateEA
}

describe('payment transitions', () => {
  test('blocks editing a paid occurrence and keeps historical paid skips recoverable', () => {
    const state = createEmptyFinancialState('2026-01-01')
    setPocketBalance(state, 'operating', 1000)
    state.rules.push({
      id: 'rent',
      title: 'Arriendo',
      kind: 'expense',
      amount: 200,
      frequency: 'monthly',
      startDateISO: '2026-01-01',
      dayOfMonth: 15,
      pocketId: 'operating',
      category: 'Hogar',
      active: true,
    })
    const key = 'rent:2026-01-15'
    const exception = {
      key,
      ruleId: 'rent',
      originalDateISO: '2026-01-15',
      overrideDateISO: '2026-02-04',
      overrideAmount: 250,
    }
    const changed = updateOccurrenceException(state, key, exception)
    expect(changed.ok).toBe(true)
    if (!changed.ok) return
    const moved = projectCashFlow(changed.state, {
      startDateISO: '2026-01-01',
      horizonDays: 60,
    }).timelineEvents.find((item) => item.key === key)!
    const paid = setOccurrencePaid(changed.state, key, true, moved)
    expect(pocketBalance(paid, 'operating')).toBe(750)
    expect(updateOccurrenceException(paid, key, { ...exception, skipped: true }).ok).toBe(false)
    expect(updateOccurrenceException(paid, key).ok).toBe(false)
    expect(paid.exceptions[key]).toEqual(exception)

    const historical = { ...paid, exceptions: { [key]: { ...exception, skipped: true } } }
    const result = projectCashFlow(historical, { startDateISO: '2026-03-01', horizonDays: 1 })
    const item = result.timelineEvents.find((event) => event.key === key)
    expect(item?.paid).toBe(true)
    expect(item?.skipped).toBe(true)
    const unpaid = setOccurrencePaid(historical, key, false)
    expect(pocketBalance(unpaid, 'operating')).toBe(1000)
    expect(updateOccurrenceException(unpaid, key).ok).toBe(true)
  })

  test('keeps paid occurrences reversible when a rule changes schedule or becomes inactive', () => {
    const state = createEmptyFinancialState('2026-01-01')
    setPocketBalance(state, 'operating', 1000)
    state.rules.push({
      id: 'rent',
      title: 'Arriendo',
      kind: 'expense',
      amount: 200,
      frequency: 'monthly',
      startDateISO: '2026-01-01',
      dayOfMonth: 15,
      pocketId: 'operating',
      category: 'Hogar',
      active: true,
    })
    const key = 'rent:2026-01-15'
    const original = projectCashFlow(state, {
      startDateISO: '2026-01-01',
      horizonDays: 31,
    }).timelineEvents.find((item) => item.key === key)!
    const paid = setOccurrencePaid(state, key, true, original)
    const edited = {
      ...paid,
      rules: [{ ...paid.rules[0]!, amount: 300, dayOfMonth: 20, pocketId: 'remunerated' as const }],
    }
    for (const active of [true, false]) {
      const current = { ...edited, rules: [{ ...edited.rules[0]!, active }] }
      const events = projectCashFlow(current, {
        startDateISO: '2026-03-01',
        horizonDays: 1,
      }).timelineEvents
      const historical = events.find((event) => event.key === key)
      expect(historical?.paid).toBe(true)
      expect(historical?.amount).toBe(-200)
      expect(historical?.pocketId).toBe('operating')
      const restored = setOccurrencePaid(current, key, false)
      expect(pocketBalance(restored, 'operating')).toBe(1000)
      expect(pocketBalance(restored, 'remunerated')).toBe(0)
    }
  })

  test('preserves payment details across reconciliation, rule edits and backup round-trip', () => {
    const state = createEmptyFinancialState('2026-01-01')
    setPocketBalance(state, 'operating', 1000)
    state.rules.push({
      id: 'rent',
      title: 'Arriendo',
      kind: 'expense',
      amount: 200,
      frequency: 'monthly',
      startDateISO: '2026-01-01',
      dayOfMonth: 15,
      pocketId: 'operating',
      category: 'Hogar',
      active: true,
    })
    const key = 'rent:2026-01-15'
    const exception = {
      key,
      ruleId: 'rent',
      originalDateISO: '2026-01-15',
      overrideDateISO: '2026-02-04',
    }
    const changed = updateOccurrenceException(state, key, exception)
    if (!changed.ok) throw new Error(changed.error)
    const event = projectCashFlow(changed.state, {
      startDateISO: '2026-01-01',
      horizonDays: 60,
    }).timelineEvents.find((item) => item.key === key)!
    const paid = setOccurrencePaid(changed.state, key, true, event, false)
    const reconciled = reconcileRealBalanceToday(
      paid,
      { pocketBalances: { operating: 1000 } },
      '2026-01-01',
    )
    const edited = {
      ...reconciled,
      rules: [
        {
          ...reconciled.rules[0]!,
          title: 'Nuevo',
          category: 'Otra',
          amount: 300,
          dayOfMonth: 20,
          pocketId: 'remunerated' as const,
          active: false,
        },
      ],
    }
    const imported = importBackupJson(exportBackupJson(edited))
    expect(imported.ok).toBe(true)
    if (!imported.ok) return
    const projected = projectCashFlow(imported.state, {
      startDateISO: '2026-01-01',
      horizonDays: 60,
    })
    const historical = projected.timelineEvents.find((item) => item.key === key)!
    expect(historical.title).toBe('Arriendo')
    expect(historical.category).toBe('Hogar')
    expect(historical.amount).toBe(-200)
    expect(historical.pocketId).toBe('operating')
    expect(historical.dateISO).toBe('2026-02-04')
    expect(historical.historicalAmountUnknown).toBeUndefined()
    const unpaid = setOccurrencePaid(imported.state, key, false)
    expect(pocketBalance(unpaid, 'operating')).toBe(1000)
    expect(unpaid.paidOccurrenceSnapshots?.[key]).toBeUndefined()

    const legacy = { ...edited, paidOccurrenceSnapshots: undefined }
    const unknown = projectCashFlow(legacy, {
      startDateISO: '2026-01-01',
      horizonDays: 60,
    }).timelineEvents.find((item) => item.key === key)!
    expect(unknown.historicalAmountUnknown).toBe(true)
    expect(unknown.amount).toBe(0)
    const bad = JSON.parse(exportBackupJson(edited))
    bad.state.paidOccurrenceSnapshots[key].amount = '200'
    expect(importBackupJson(JSON.stringify(bad)).ok).toBe(false)
  })
  test('moves a payment to today and reverses the exact recorded amount', () => {
    const state = createEmptyFinancialState('2026-01-01')
    setPocketBalance(state, 'operating', 1000)
    state.rules.push({
      id: 'rent',
      title: 'Arriendo',
      kind: 'expense',
      amount: 200,
      frequency: 'monthly',
      startDateISO: '2026-01-01',
      dayOfMonth: 15,
      pocketId: 'operating',
      category: 'Hogar',
      active: true,
    })
    const opts = { startDateISO: '2026-01-01', horizonDays: 30 }
    const event = projectCashFlow(state, opts).timelineEvents[0]!
    const alreadyIncluded = setOccurrencePaid(state, event.key, true, event, false)
    expect(pocketBalance(alreadyIncluded, 'operating')).toBe(1000)
    expect(pocketBalance(setOccurrencePaid(alreadyIncluded, event.key, false), 'operating')).toBe(
      1000,
    )
    const paid = setOccurrencePaid(state, event.key, true, event)
    expect(pocketBalance(paid, 'operating')).toBe(800)
    expect(projectCashFlow(paid, opts).projectedEndTotal).toBe(
      projectCashFlow(state, opts).projectedEndTotal,
    )
    const restored = importBackupJson(exportBackupJson(paid))
    expect(restored.ok).toBe(true)
    if (!restored.ok) return
    const reversed = setOccurrencePaid(restored.state, event.key, false)
    expect(pocketBalance(reversed, 'operating')).toBe(1000)
    const reconciled = reconcileRealBalanceToday(
      paid,
      { pocketBalances: { operating: 500 } },
      '2026-01-01',
    )
    expect(pocketBalance(setOccurrencePaid(reconciled, event.key, false), 'operating')).toBe(500)
  })

  test('reverses only the amount credited for a receivable, never a historical guess', () => {
    const state = createEmptyFinancialState('2026-01-01')
    state.receivables.push({
      id: 'r',
      debtor: 'A',
      title: 'Préstamo',
      amount: 100,
      expectedDateISO: '2026-01-10',
      includedInProjection: true,
      collected: false,
    })
    const collected = setReceivableCollected(state, 'r', true, true)
    expect(pocketBalance(collected, 'operating')).toBe(100)
    const saved = collected.receivables[0]!
    const editedRecord = saveReceivableDetails('r', { ...saved, amount: 200 }, saved)
    expect(editedRecord.collectedAtISO).toBe('2026-01-01')
    expect(editedRecord.collectionCredit).toBe(100)
    const edited = { ...collected, receivables: [editedRecord] }
    expect(pocketBalance(setReceivableCollected(edited, 'r', false, true), 'operating')).toBe(0)
    const reconciled = reconcileRealBalanceToday(
      collected,
      { pocketBalances: { operating: 500 } },
      '2026-01-01',
    )
    expect(pocketBalance(setReceivableCollected(reconciled, 'r', false, true), 'operating')).toBe(
      500,
    )
    const historical = {
      ...collected,
      receivables: [{ ...state.receivables[0]!, collected: true }],
    }
    expect(pocketBalance(setReceivableCollected(historical, 'r', false, true), 'operating')).toBe(
      100,
    )
    expect(
      pocketBalance(
        setReceivableCollected(setReceivableCollected(state, 'r', true, false), 'r', false, true),
        'operating',
      ),
    ).toBe(0)
  })

  test('deducts receivable disbursement on creation only when requested and handles edit, reconcile, collection, and deletion safely', () => {
    const base = createEmptyFinancialState('2026-01-01')
    setPocketBalance(base, 'operating', 1000)

    // Without balance impact: balance stays intact
    const nonCash = upsertReceivableInState(
      base,
      'r-nocash',
      {
        debtor: 'Laura',
        title: 'Cena',
        amount: 200,
        expectedDateISO: '2026-01-15',
        collected: false,
      },
      { deductFromOperating: false, todayISO: '2026-01-01' },
    )
    expect(pocketBalance(nonCash.state, 'operating')).toBe(1000)
    expect(nonCash.receivable.disbursementDebit).toBeUndefined()
    expect(nonCash.state.ledger ?? []).toHaveLength(0)

    // With balance impact: deducts today, records ledger outflow, and later collection restores balance
    const lent = upsertReceivableInState(
      base,
      'r-cash',
      {
        debtor: 'Carlos',
        title: 'Préstamo a Carlos',
        amount: 300,
        expectedDateISO: '2026-01-15',
        collected: false,
      },
      { deductFromOperating: true, todayISO: '2026-01-01' },
    )
    expect(pocketBalance(lent.state, 'operating')).toBe(700)
    expect(lent.receivable.disbursementDebit).toBe(300)
    expect(lent.receivable.disbursedAtISO).toBe('2026-01-01')
    expect(lent.state.ledger).toHaveLength(1)
    expect(lent.state.ledger![0]!.kind).toBe('receivable_disbursement')
    expect(lent.state.ledger![0]!.pocketDeltas.operating ?? 0).toBe(-300)

    // Projection reflects reduced cash today + future repayment back to 1000
    const proj = projectCashFlow(lent.state, { startDateISO: '2026-01-01', horizonDays: 20 })
    expect(proj.projectedEndTotal).toBe(1000)

    // Editing details does not double-deduct and preserves disbursement metadata
    const edited = upsertReceivableInState(
      lent.state,
      'r-cash',
      {
        debtor: 'Carlos',
        title: 'Préstamo actualizado',
        amount: 350,
        expectedDateISO: '2026-01-20',
        collected: false,
      },
      { deductFromOperating: true, todayISO: '2026-01-02' },
    )
    expect(pocketBalance(edited.state, 'operating')).toBe(700)
    expect(edited.receivable.disbursementDebit).toBe(300)
    expect(edited.receivable.disbursedAtISO).toBe('2026-01-01')

    // Deleting with reversal before reconciliation refunds disbursementDebit (300)
    const deletedRefunded = deleteReceivableFromState(edited.state, 'r-cash', {
      reverseDisbursement: true,
      todayISO: '2026-01-02',
    })
    expect(pocketBalance(deletedRefunded, 'operating')).toBe(1000)
    expect(deletedRefunded.receivables).toHaveLength(0)
    expect(deletedRefunded.ledger![1]!.kind).toBe('receivable_disbursement_reversal')
    expect(deletedRefunded.ledger![1]!.reversesId).toBe(lent.state.ledger![0]!.id)

    // Deleting without reversal keeps the balance deducted
    const deletedKept = deleteReceivableFromState(lent.state, 'r-cash', {
      reverseDisbursement: false,
      todayISO: '2026-01-02',
    })
    expect(pocketBalance(deletedKept, 'operating')).toBe(700)
    expect(deletedKept.receivables).toHaveLength(0)

    // Reconciliation resets disbursementDebit so a subsequent delete will not alter reconciled cash
    const reconciled = reconcileRealBalanceToday(
      lent.state,
      { pocketBalances: { operating: 500 } },
      '2026-01-02',
    )
    expect(reconciled.receivables[0]!.disbursementDebit).toBe(0)
    expect(
      pocketBalance(
        deleteReceivableFromState(reconciled, 'r-cash', {
          reverseDisbursement: true,
          todayISO: '2026-01-02',
        }),
        'operating',
      ),
    ).toBe(500)

    // Deleting an already-collected receivable never refunds disbursementDebit
    const collected = setReceivableCollected(lent.state, 'r-cash', true, true, '2026-01-15')
    expect(pocketBalance(collected, 'operating')).toBe(1000)
    expect(
      pocketBalance(
        deleteReceivableFromState(collected, 'r-cash', {
          reverseDisbursement: true,
          todayISO: '2026-01-16',
        }),
        'operating',
      ),
    ).toBe(1000)
  })

  test('12-month horizon includes leap day when it occurs within the period', () => {
    expect(daysInTwelveMonthHorizon('2027-03-01')).toBe(366)
    expect(daysInTwelveMonthHorizon('2028-03-01')).toBe(365)
  })

  test('rolls confirmed yield forward once without treating scheduled events as paid', () => {
    const state = createEmptyFinancialState('2026-01-01')
    setPocketBalance(state, 'remunerated', 1_000_000)
    setPocketRateEA(state, 'remunerated', 0.1)
    state.transfers.push({
      id: 't',
      from: 'operating',
      to: 'remunerated',
      amount: 100,
      dateISO: '2026-01-03',
    })
    const advanced = accruePastPocketYield(state, '2026-01-11')
    expect(pocketBalance(advanced, 'remunerated')).toBeCloseTo(1_000_000 * 1.1 ** (10 / 365), 5)
    expect(accruePastPocketYield(advanced, '2026-01-11')).toBe(advanced)
    const timeline = projectCashFlow(advanced, {
      startDateISO: '2026-01-11',
      horizonDays: 1,
    }).timelineEvents
    expect(timeline[0]?.originalDateISO).toBe('2026-01-03')
    expect(advanced.transfers[0]?.completedAtISO).toBeUndefined()
  })

  test('debt installments remain overdue until explicitly confirmed in chronological order', () => {
    const state = createEmptyFinancialState('2026-01-01')
    setPocketBalance(state, 'operating', 1000)
    state.debts.push({
      id: 'd',
      name: 'Crédito',
      kind: 'loan',
      balance: 900,
      monthlyPayment: 300,
      annualRateEA: 0,
      cutoffDay: 1,
      paymentDay: 10,
      extraPayments: [],
      active: true,
    })
    const projected = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 15 })
    expect(projected.timelineEvents.map((item) => item.originalDateISO)).toEqual([
      '2026-01-10',
      '2026-02-10',
      '2026-03-10',
    ])
    expect(state.debts[0]?.balance).toBe(900)
    expect(recordDebtInstallment(state, 'd', '2026-03-01', 'p1', '2026-02-10').ok).toBe(false)
    const alreadyIncluded = recordDebtInstallment(
      state,
      'd',
      '2026-03-01',
      'included',
      '2026-01-10',
      false,
    )
    expect(alreadyIncluded.ok && pocketBalance(alreadyIncluded.state, 'operating')).toBe(1000)
    if (alreadyIncluded.ok) {
      const undone = reverseDebtInstallment(alreadyIncluded.state, 'd')
      expect(undone.ok && pocketBalance(undone.state, 'operating')).toBe(1000)
    }
    const paid = recordDebtInstallment(state, 'd', '2026-03-01', 'p1', '2026-01-10')
    expect(paid.ok).toBe(true)
    if (!paid.ok) return
    expect(paid.state.debts[0]?.balance).toBe(600)
    expect(pocketBalance(paid.state, 'operating')).toBe(700)
    const restored = importBackupJson(exportBackupJson(paid.state))
    expect(restored.ok).toBe(true)
    if (!restored.ok) return
    const undo = reverseDebtInstallment(restored.state, 'd')
    expect(undo.ok).toBe(true)
    if (undo.ok) {
      expect(undo.state.debts[0]?.balance).toBe(900)
      expect(pocketBalance(undo.state, 'operating')).toBe(1000)
      expect(undo.state.debts[0]?.payments?.[0]?.reversed).toBe(true)
    }
    const reconciled = reconcileRealBalanceToday(
      paid.state,
      { pocketBalances: { operating: 400 } },
      '2026-03-01',
    )
    const afterReconcile = reverseDebtInstallment(reconciled, 'd')
    expect(afterReconcile.ok && pocketBalance(afterReconcile.state, 'operating')).toBe(400)
    const changed = {
      ...paid.state,
      debts: [
        {
          ...paid.state.debts[0]!,
          payments: blockPreviousDebtPaymentReversals(paid.state.debts[0]!),
        },
      ],
    }
    const blocked = reverseDebtInstallment(changed, 'd')
    expect(blocked.ok).toBe(false)
    const restoredBlocked = importBackupJson(exportBackupJson(changed))
    expect(restoredBlocked.ok && reverseDebtInstallment(restoredBlocked.state, 'd').ok).toBe(false)
  })

  test('detects future balance dates without changing the preserved state', () => {
    const state = createEmptyFinancialState('2026-03-01')
    state.cashAccruedThroughISO = '2026-03-03'
    expect(futureFinancialDate(state, '2026-03-02')).toBe('2026-03-03')
    expect(futureFinancialDate(state, '2026-03-03')).toBeUndefined()
    expect(accruePastPocketYield(state, '2026-03-02')).toBe(state)
    expect(() =>
      reconcileRealBalanceToday(state, { pocketBalances: { operating: 100 } }, '2026-03-02'),
    ).toThrow()
  })

  test('allocates simulated extra debt payments within each actual calendar month', () => {
    const state = createEmptyFinancialState('2026-01-01')
    state.debts.push(
      {
        id: 'later',
        name: 'Tasa alta',
        kind: 'loan',
        balance: 1000,
        monthlyPayment: 100,
        annualRateEA: 0.1,
        cutoffDay: 1,
        paymentDay: 10,
        extraPayments: [],
        active: true,
        scheduleStartDateISO: '2026-03-01',
      },
      {
        id: 'early',
        name: 'Tasa baja',
        kind: 'loan',
        balance: 1000,
        monthlyPayment: 100,
        annualRateEA: 0,
        cutoffDay: 1,
        paymentDay: 10,
        extraPayments: [],
        active: true,
        scheduleStartDateISO: '2026-01-01',
      },
    )
    const projection = projectCashFlow(state, {
      startDateISO: '2026-01-01',
      horizonDays: 90,
      simulation: {
        enabled: true,
        extraMonthlyIncome: 0,
        extraMonthlyExpense: 0,
        oneTimeDeltaToday: 0,
        extraDebtMonthlyPayment: 100,
      },
    })
    expect(
      projection.timelineEvents.find(
        (event) => event.debtId === 'early' && event.originalDateISO === '2026-01-10',
      )?.amount,
    ).toBe(-200)
  })

  test('reconciling cash preserves older unconfirmed movements and debt installments', () => {
    const state = createEmptyFinancialState('2026-01-01')
    state.rules.push({
      id: 'r',
      title: 'Pago',
      kind: 'expense',
      amount: 10,
      frequency: 'once',
      startDateISO: '2026-01-10',
      pocketId: 'operating',
      category: 'Otros',
      active: true,
    })
    state.debts.push({
      id: 'd',
      name: 'Crédito',
      kind: 'loan',
      balance: 100,
      monthlyPayment: 50,
      annualRateEA: 0,
      cutoffDay: 1,
      paymentDay: 15,
      extraPayments: [],
      active: true,
    })
    const reconciled = reconcileRealBalanceToday(
      state,
      { pocketBalances: { operating: 500 } },
      '2026-03-01',
    )
    const events = projectCashFlow(reconciled, {
      startDateISO: '2026-03-01',
      horizonDays: 1,
    }).timelineEvents
    expect(
      events.some((event) => event.ruleId === 'r' && event.originalDateISO === '2026-01-10'),
    ).toBe(true)
    expect(
      events.some((event) => event.debtId === 'd' && event.originalDateISO === '2026-01-15'),
    ).toBe(true)
  })

  test('applies a real extra payment to the installment plans backing the balance', () => {
    const state = createEmptyFinancialState('2026-01-01')
    setPocketBalance(state, 'operating', 10_000_000)
    state.debts.push({
      id: 'card',
      name: 'Tarjeta Nu',
      kind: 'credit_card',
      balance: 3_100_000,
      monthlyPayment: 0,
      annualRateEA: 0.28,
      cutoffDay: 5,
      paymentDay: 15,
      extraPayments: [],
      active: true,
      scheduleStartDateISO: '2026-01-01',
      paymentStrategy: 'minimum_estimated',
      installmentPlans: [
        {
          id: 'plan-1',
          title: 'Compra a cuotas',
          category: 'Compras',
          purchaseDateISO: '2025-12-20',
          firstDueDateISO: '2026-01-15',
          principalAmount: 3_100_000,
          remainingPrincipal: 3_100_000,
          installmentsTotal: 4,
          installmentsPaid: 0,
          interestFree: true,
        },
      ],
    })

    const result = recordExtraDebtPaymentInState(state, 'card', 2_200_000, '2026-01-01', 'ep-1')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const debt = result.state.debts.find((item) => item.id === 'card')!
    expect(debt.balance).toBe(900_000)
    expect(debt.installmentPlans?.[0]?.remainingPrincipal).toBe(900_000)
    // The recorded payment reaches the plan: quotas drop from 775K to 225K
    // instead of the full original quotas surviving on top of the abono.
    expect(generateDebtSchedule(debt, '2026-01-01', 6).rows.map((row) => row.payment)).toEqual([
      225_000, 225_000, 225_000, 225_000,
    ])

    const settled = recordExtraDebtPaymentInState(state, 'card', 3_100_000, '2026-01-01', 'ep-2')
    expect(settled.ok).toBe(true)
    if (!settled.ok) return
    const settledDebt = settled.state.debts.find((item) => item.id === 'card')!
    expect(settledDebt.balance).toBe(0)
    expect(settledDebt.installmentPlans?.[0]).toMatchObject({
      remainingPrincipal: 0,
      installmentsPaid: 4,
    })
    expect(generateDebtSchedule(settledDebt, '2026-01-01', 6).rows).toEqual([])
  })

  test('settles a card whose plan principal exceeds the recorded balance', () => {
    const state = createEmptyFinancialState('2026-01-01')
    setPocketBalance(state, 'operating', 10_000_000)
    state.debts.push({
      id: 'card',
      name: 'Tarjeta inconsistente',
      kind: 'credit_card',
      balance: 2_000_000,
      monthlyPayment: 0,
      annualRateEA: 0,
      cutoffDay: 5,
      paymentDay: 15,
      extraPayments: [],
      active: true,
      scheduleStartDateISO: '2026-01-01',
      paymentStrategy: 'minimum_estimated',
      installmentPlans: [
        {
          id: 'plan-1',
          title: 'Compra a cuotas',
          category: 'Compras',
          purchaseDateISO: '2025-12-20',
          firstDueDateISO: '2026-01-15',
          principalAmount: 3_000_000,
          remainingPrincipal: 3_000_000,
          installmentsTotal: 4,
          installmentsPaid: 0,
          interestFree: true,
        },
      ],
    })

    // The schedule owes 3M (the plans), even though the balance field says
    // 2M: paying the full scheduled obligation must settle the card.
    const result = recordExtraDebtPaymentInState(state, 'card', 3_000_000, '2026-01-01', 'ep-3')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.record.amount).toBe(3_000_000)
    const debt = result.state.debts.find((item) => item.id === 'card')!
    expect(debt.balance).toBe(0)
    expect(debt.installmentPlans?.[0]).toMatchObject({
      remainingPrincipal: 0,
      installmentsPaid: 4,
    })
  })
})
