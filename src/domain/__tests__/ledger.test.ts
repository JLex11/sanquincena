import { describe, expect, test } from 'bun:test'
import { accruePastPocketYield } from '../advanceDate'
import { createEmptyFinancialState, exportBackupJson, importBackupJson } from '../backup'
import { recordDebtInstallment, reverseDebtInstallment } from '../debtPayment'
import {
  appendLedgerEntry,
  findOpenReceivableDisbursement,
  ledgerBalanceDeltas,
  summarizeLedger,
} from '../ledger'
import { setOccurrencePaid } from '../occurrencePayment'
import { pocketBalance } from '../pockets'
import { confirmPocketTransfer, createPocketTransfer } from '../pocketTransfer'
import { projectCashFlow } from '../projection'
import {
  deleteReceivableFromState,
  setReceivableCollected,
  upsertReceivableInState,
} from '../receivable'
import { reconcileRealBalanceToday } from '../reconciliation'
import { deleteRuleFromState } from '../ruleLifecycle'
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

function rentState() {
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
  return state
}

function rentEvent(state: ReturnType<typeof rentState>) {
  return projectCashFlow(state, {
    startDateISO: '2026-01-01',
    horizonDays: 31,
  }).timelineEvents.find((event) => event.key === 'rent:2026-01-15')!
}

describe('ledger', () => {
  test('records a rule payment with its real payment date and reverses it explicitly', () => {
    const state = rentState()
    const key = 'rent:2026-01-15'
    const paid = setOccurrencePaid(state, key, true, rentEvent(state), true, '2026-01-16')
    const payment = paid.ledger![0]!
    expect(payment.kind).toBe('rule_payment')
    expect(payment.effectiveDateISO).toBe('2026-01-16')
    expect(payment.recordedDateISO).toBe('2026-01-16')
    expect(payment.pocketDeltas.operating ?? 0).toBe(-200)
    expect(payment.occurrenceKey).toBe(key)
    expect(paid.paidOccurrenceSnapshots?.[key]?.paidAtISO).toBe('2026-01-16')
    expect(summarizeLedger(paid, '2026-01-01', '2026-01-31').expense).toBe(200)

    const unpaid = setOccurrencePaid(paid, key, false, undefined, true, '2026-01-17')
    const reversal = unpaid.ledger![1]!
    expect(reversal.kind).toBe('rule_payment_reversal')
    expect(reversal.reversesId).toBe(payment.id)
    expect(reversal.pocketDeltas.operating ?? 0).toBe(200)
    expect(summarizeLedger(unpaid, '2026-01-01', '2026-01-31').expense).toBe(0)
    expect(pocketBalance(unpaid, 'operating')).toBe(1000)
  })

  test('does not count a payment that was only marked as already reflected in the balance', () => {
    const state = rentState()
    const paid = setOccurrencePaid(
      state,
      'rent:2026-01-15',
      true,
      rentEvent(state),
      false,
      '2026-01-16',
    )
    expect(pocketBalance(paid, 'operating')).toBe(1000)
    expect(paid.ledger![0]!.cashAffected).toBe(false)
    const summary = summarizeLedger(paid, '2026-01-01', '2026-01-31')
    expect(summary.expense).toBe(200)
    expect(summary.cashExpense).toBe(0)
  })

  test('deleting a rule keeps its payments and renders them as orphan history', () => {
    const state = rentState()
    const key = 'rent:2026-01-15'
    const paid = setOccurrencePaid(state, key, true, rentEvent(state), true, '2026-01-16')
    const deleted = deleteRuleFromState(paid, 'rent')

    expect(deleted.rules).toHaveLength(0)
    expect(deleted.paidOccurrenceKeys[key]).toBe(true)
    expect(deleted.paidOccurrenceSnapshots?.[key]?.amount).toBe(-200)
    expect(deleted.ledger).toHaveLength(1)

    const projection = projectCashFlow(deleted, {
      startDateISO: '2026-01-01',
      horizonDays: 31,
    })
    const orphan = projection.timelineEvents.find((event) => event.key === key)
    expect(orphan?.paid).toBe(true)
    expect(orphan?.amount).toBe(-200)
    expect(projection.projectedEndTotal).toBe(800)

    const unpaid = setOccurrencePaid(deleted, key, false, undefined, true, '2026-01-17')
    expect(pocketBalance(unpaid, 'operating')).toBe(1000)
    expect(unpaid.paidOccurrenceSnapshots?.[key]).toBeUndefined()
    expect(unpaid.ledger?.at(-1)?.kind).toBe('rule_payment_reversal')
  })

  test('records and reverses receivable collections with the collection date', () => {
    const state = createEmptyFinancialState('2026-01-01')
    state.receivables.push({
      id: 'r',
      debtor: 'Laura',
      title: 'Almuerzo',
      amount: 100,
      expectedDateISO: '2026-01-10',
      includedInProjection: true,
      collected: false,
    })

    const collected = setReceivableCollected(state, 'r', true, true, '2026-02-10')
    expect(collected.receivables[0]!.collectedAtISO).toBe('2026-02-10')
    expect(collected.ledger![0]!.kind).toBe('receivable_collection')
    expect(summarizeLedger(collected, '2026-02-01', '2026-02-28')).toMatchObject({
      income: 0,
      cashIncome: 100,
    })

    const reversed = setReceivableCollected(collected, 'r', false, true, '2026-02-11')
    expect(reversed.receivables[0]!.collectedAtISO).toBeUndefined()
    expect(reversed.ledger![1]!.kind).toBe('receivable_collection_reversal')
    expect(summarizeLedger(reversed, '2026-02-01', '2026-02-28')).toMatchObject({
      income: 0,
      cashIncome: 0,
    })
  })

  test('records receivable disbursements, reversals, and backup round-trip cleanly', () => {
    const state = createEmptyFinancialState('2026-02-01')
    setPocketBalance(state, 'operating', 500)
    const lent = upsertReceivableInState(
      state,
      'r-loan',
      {
        debtor: 'Ana',
        title: 'Préstamo a Ana',
        amount: 200,
        expectedDateISO: '2026-02-20',
        collected: false,
      },
      { deductFromOperating: true, todayISO: '2026-02-05' },
    )
    expect(findOpenReceivableDisbursement(lent.state, 'r-loan')?.kind).toBe(
      'receivable_disbursement',
    )
    const summaryLent = summarizeLedger(lent.state, '2026-02-01', '2026-02-28')
    expect(summaryLent.expense).toBe(0)
    expect(summaryLent.cashExpense).toBe(200)

    const restored = importBackupJson(exportBackupJson(lent.state))
    expect(restored.ok).toBe(true)
    if (!restored.ok) return
    expect(restored.state.receivables[0]!.disbursementDebit).toBe(200)
    expect(restored.state.receivables[0]!.disbursedAtISO).toBe('2026-02-05')

    const deleted = deleteReceivableFromState(restored.state, 'r-loan', {
      reverseDisbursement: true,
      todayISO: '2026-02-06',
    })
    expect(findOpenReceivableDisbursement(deleted, 'r-loan')).toBeUndefined()
    const summaryAfterDelete = summarizeLedger(deleted, '2026-02-01', '2026-02-28')
    expect(summaryAfterDelete.expense).toBe(0)
    expect(summaryAfterDelete.cashExpense).toBe(0)
    expect(pocketBalance(deleted, 'operating')).toBe(500)
  })

  test('records debt payments and their reversals', () => {
    const state = createEmptyFinancialState('2026-01-01')
    setPocketBalance(state, 'operating', 1000)
    state.debts.push({
      id: 'debt',
      name: 'Préstamo',
      kind: 'loan',
      balance: 1000,
      monthlyPayment: 200,
      annualRateEA: 0.24,
      cutoffDay: 1,
      paymentDay: 5,
      extraPayments: [],
      active: true,
      scheduleStartDateISO: '2026-01-01',
    })

    const paid = recordDebtInstallment(state, 'debt', '2026-01-05', 'pay-1')
    expect(paid.ok).toBe(true)
    if (!paid.ok) return
    expect(paid.state.ledger![0]!.kind).toBe('debt_payment')
    expect(paid.state.ledger![0]!.sourceRecordId).toBe('pay-1')
    expect(summarizeLedger(paid.state, '2026-01-01', '2026-01-31').expense).toBeGreaterThan(0)

    const reversed = reverseDebtInstallment(paid.state, 'debt', '2026-01-06')
    expect(reversed.ok).toBe(true)
    if (!reversed.ok) return
    expect(reversed.state.ledger![1]!.kind).toBe('debt_payment_reversal')
    expect(reversed.state.ledger![1]!.reversesId).toBe(paid.state.ledger![0]!.id)
    expect(summarizeLedger(reversed.state, '2026-01-01', '2026-01-31').expense).toBe(0)
  })

  test('records immediate transfers and only records pending ones when confirmed', () => {
    const state = createEmptyFinancialState('2026-01-01')
    setPocketBalance(state, 'operating', 1000)

    const immediate = createPocketTransfer(
      state,
      { from: 'operating', to: 'remunerated', amount: 100, dateISO: '2026-01-05' },
      'tr-1',
      '2026-01-05',
    )
    expect(immediate.ok).toBe(true)
    if (!immediate.ok) return
    expect(immediate.state.transfers[0]!.completedAtISO).toBe('2026-01-05')
    expect(pocketBalance(immediate.state, 'operating')).toBe(900)
    expect(pocketBalance(immediate.state, 'remunerated')).toBe(100)
    expect(immediate.state.ledger![0]!.kind).toBe('pocket_transfer')
    const summary = summarizeLedger(immediate.state, '2026-01-01', '2026-01-31')
    expect(summary.income).toBe(0)
    expect(summary.expense).toBe(0)
    expect(summary.transferCount).toBe(1)

    const pending = createPocketTransfer(
      state,
      { from: 'operating', to: 'remunerated', amount: 100, dateISO: '2026-02-01' },
      'tr-2',
      '2026-01-05',
    )
    expect(pending.ok).toBe(true)
    if (!pending.ok) return
    expect(pending.state.transfers[0]!.completedAtISO).toBeUndefined()
    expect(pending.state.ledger).toHaveLength(0)

    const confirmed = confirmPocketTransfer(pending.state, 'tr-2', '2026-02-01')
    expect(confirmed.ok).toBe(true)
    if (!confirmed.ok) return
    expect(confirmed.state.transfers[0]!.completedAtISO).toBe('2026-02-01')
    expect(confirmed.state.ledger![0]!.kind).toBe('pocket_transfer')
  })

  test('records yields and reconciliation adjustments without counting them as spending', () => {
    const state = createEmptyFinancialState('2026-01-01')
    setPocketBalance(state, 'remunerated', 1_000_000)
    setPocketRateEA(state, 'remunerated', 0.1)
    const advanced = accruePastPocketYield(state, '2026-01-11')
    expect(advanced.ledger![0]!.kind).toBe('yield_accrual')
    const yieldSummary = summarizeLedger(advanced, '2026-01-01', '2026-01-31')
    expect(yieldSummary.yields).toBeGreaterThan(0)
    expect(yieldSummary.income).toBe(0)

    const operating = createEmptyFinancialState('2026-01-01')
    setPocketBalance(operating, 'operating', 1000)
    const reconciled = reconcileRealBalanceToday(
      operating,
      { pocketBalances: { operating: 1500 } },
      '2026-01-02',
    )
    expect(reconciled.ledger![0]!.kind).toBe('balance_adjustment')
    expect(reconciled.ledger![0]!.pocketDeltas.operating ?? 0).toBe(500)
    const summary = summarizeLedger(reconciled, '2026-01-01', '2026-01-31')
    expect(summary.income).toBe(0)
    expect(summary.expense).toBe(0)
  })

  test('keeps the ledger aligned with pockets and rejects a v1 document instead of migrating', () => {
    let state = createEmptyFinancialState('2026-01-01')
    setPocketBalance(state, 'operating', 1000)
    state = appendLedgerEntry(state, {
      kind: 'opening_balance',
      effectiveDateISO: '2026-01-01',
      recordedDateISO: '2026-01-01',
      amount: 1000,
      pocketDeltas: { operating: 1000 },
      cashAffected: true,
      title: 'Saldo inicial',
      category: 'Apertura',
    })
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
    state = setOccurrencePaid(state, key, true, rentEvent(state), true, '2026-01-16')

    state.debts.push({
      id: 'debt',
      name: 'Préstamo',
      kind: 'loan',
      balance: 500,
      monthlyPayment: 100,
      annualRateEA: 0.24,
      cutoffDay: 1,
      paymentDay: 5,
      extraPayments: [],
      active: true,
      scheduleStartDateISO: '2026-01-01',
    })
    const debtPayment = recordDebtInstallment(state, 'debt', '2026-01-20', 'pay-1')
    if (!debtPayment.ok) throw new Error(debtPayment.error)
    state = debtPayment.state

    const transfer = createPocketTransfer(
      state,
      { from: 'operating', to: 'remunerated', amount: 100, dateISO: '2026-01-21' },
      'tr-1',
      '2026-01-21',
    )
    if (!transfer.ok) throw new Error(transfer.error)
    state = transfer.state

    state.receivables.push({
      id: 'r',
      debtor: 'Laura',
      title: 'Almuerzo',
      amount: 50,
      expectedDateISO: '2026-01-25',
      includedInProjection: true,
      collected: false,
    })
    state = setReceivableCollected(state, 'r', true, true, '2026-01-25')

    const imported = importBackupJson(exportBackupJson(state))
    expect(imported.ok).toBe(true)
    if (!imported.ok) return

    const deltas = ledgerBalanceDeltas(imported.state)
    for (const pocket of imported.state.pockets) {
      expect(deltas[pocket.id] ?? 0).toBeCloseTo(pocket.balance, 6)
    }

    const legacyState = { ...state, schemaVersion: 1, ledger: undefined }
    const legacy = importBackupJson(JSON.stringify({ schemaVersion: 1, state: legacyState }))
    expect(legacy.ok).toBe(false)
    if (!legacy.ok) expect(legacy.error).toContain('versión anterior')
  })

  test('round-trips ledger entries and rejects an inconsistent transfer entry', () => {
    const state = createEmptyFinancialState('2026-01-01')
    setPocketBalance(state, 'operating', 1000)
    const created = createPocketTransfer(
      state,
      { from: 'operating', to: 'remunerated', amount: 100 },
      'tr-1',
      '2026-01-01',
    )
    if (!created.ok) throw new Error(created.error)
    const imported = importBackupJson(exportBackupJson(created.state))
    expect(imported.ok).toBe(true)
    if (imported.ok) {
      expect(imported.state.ledger).toEqual(created.state.ledger)
    }

    const bad = JSON.parse(exportBackupJson(created.state))
    bad.state.ledger[0].pocketDeltas = { operating: -50 }
    const rejected = importBackupJson(JSON.stringify(bad))
    expect(rejected.ok).toBe(false)
  })

  test('filters ledger summaries by effective date', () => {
    const state = rentState()
    const key = 'rent:2026-01-15'
    const paid = setOccurrencePaid(state, key, true, rentEvent(state), true, '2026-02-02')
    expect(summarizeLedger(paid, '2026-01-01', '2026-01-31').expense).toBe(0)
    expect(summarizeLedger(paid, '2026-02-01', '2026-02-28').expense).toBe(200)
  })
})
