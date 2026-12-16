import { describe, expect, test } from 'bun:test'
import { accruePastPocketYield } from '../../../advanceDate'
import { createEmptyFinancialState } from '../../../backup'
import { recordDebtInstallment } from '../../../debtPayment'
import { appendLedgerEntry } from '../../../ledger'
import { setOccurrencePaid } from '../../../occurrencePayment'
import { createPocketTransfer } from '../../../pocketTransfer'
import { projectCashFlow } from '../../../projection'
import { setReceivableCollected } from '../../../receivable'
import { reconcileRealBalanceToday } from '../../../reconciliation'
import type { FinancialState, PocketId } from '../../../types'
import { buildQueryLedger } from '../ledger'

function setPocketBalance(state: FinancialState, pocketId: PocketId, balance: number): void {
  const pocket = state.pockets.find((item) => item.id === pocketId)
  if (!pocket) throw new Error(`Missing pocket ${pocketId}`)
  pocket.balance = balance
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

describe('query ledger', () => {
  test('paid scope reads effective dates and nets reversals', () => {
    const state = rentState()
    const key = 'rent:2026-01-15'
    const paid = setOccurrencePaid(state, key, true, rentEvent(state), true, '2026-01-16')
    const ledger = buildQueryLedger(paid, '2026-01-01', '2026-01-31', 'paid', '2026-01-31')
    expect(ledger.scope).toBe('paid')
    expect(ledger.entries).toHaveLength(1)
    expect(ledger.entries[0]!.dateISO).toBe('2026-01-16')
    expect(ledger.entries[0]!.recordStatus).toBe('paid')
    expect(ledger.entries[0]!.signedAmount).toBe(-200)

    const unpaid = setOccurrencePaid(paid, key, false, undefined, true, '2026-01-17')
    const reversed = buildQueryLedger(unpaid, '2026-01-01', '2026-01-31', 'paid', '2026-01-31')
    expect(reversed.entries).toHaveLength(2)
    expect(reversed.entries[1]!.isReversal).toBe(true)
    expect(reversed.entries[0]!.signedAmount + reversed.entries[1]!.signedAmount).toBe(0)
  })

  test('paid scope excludes transfers, yields, adjustments and opening balances', () => {
    const state = createEmptyFinancialState('2026-01-01')
    setPocketBalance(state, 'operating', 1000)
    state.transfers.push({
      id: 'tr',
      from: 'operating',
      to: 'remunerated',
      amount: 100,
      dateISO: '2026-01-05',
      completedAtISO: '2026-01-05',
    })
    const withTransfer = createPocketTransfer(
      state,
      { from: 'operating', to: 'remunerated', amount: 100 },
      'tr-2',
      '2026-01-06',
    )
    if (!withTransfer.ok) throw new Error(withTransfer.error)

    const withYield = accruePastPocketYield(
      {
        ...withTransfer.state,
        pockets: withTransfer.state.pockets.map((pocket) =>
          pocket.id === 'remunerated' ? { ...pocket, balance: 1000, rateEA: 0.1 } : pocket,
        ),
      },
      '2026-01-11',
    )
    const reconciled = reconcileRealBalanceToday(
      withYield,
      { pocketBalances: { operating: 500 } },
      '2026-01-12',
    )
    const ledger = buildQueryLedger(reconciled, '2026-01-01', '2026-01-31', 'paid', '2026-01-31')

    expect(ledger.entries).toHaveLength(0)
    expect(ledger.omissions.transfers).toBeGreaterThanOrEqual(1)
    expect(ledger.omissions.yields).toBeGreaterThanOrEqual(1)
  })

  test('registered scope returns pending plans and excludes paid occurrences', () => {
    const state = rentState()
    const registered = buildQueryLedger(
      state,
      '2026-01-01',
      '2026-01-31',
      'registered',
      '2026-01-01',
    )
    expect(registered.entries).toHaveLength(1)
    expect(registered.entries[0]!.recordStatus).toBe('pending')
    expect(registered.entries[0]!.signedAmount).toBe(-200)

    const paid = setOccurrencePaid(
      state,
      'rent:2026-01-15',
      true,
      rentEvent(state),
      true,
      '2026-01-16',
    )
    const afterPayment = buildQueryLedger(
      paid,
      '2026-01-01',
      '2026-01-31',
      'registered',
      '2026-01-16',
    )
    expect(afterPayment.entries).toHaveLength(0)
  })

  test('registered scope filters by scheduled date, not by the clamped date', () => {
    const state = rentState()
    const previous = buildQueryLedger(state, '2026-02-01', '2026-02-28', 'registered', '2026-02-01')
    expect(
      previous.entries.some(
        (entry) => entry.title === 'Arriendo' && entry.dateISO === '2026-02-15',
      ),
    ).toBe(true)
    const january = buildQueryLedger(state, '2026-01-01', '2026-01-31', 'registered', '2026-01-01')
    expect(january.entries.some((entry) => entry.dateISO === '2026-02-15')).toBe(false)
  })

  test('registered scope includes future debt only and excludes past regenerated rows', () => {
    const state = createEmptyFinancialState('2026-01-01')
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
    const past = buildQueryLedger(state, '2026-01-01', '2026-01-31', 'registered', '2026-02-01')
    expect(past.entries.filter((entry) => entry.source === 'debt')).toHaveLength(0)
    const future = buildQueryLedger(state, '2026-01-01', '2026-03-31', 'registered', '2026-02-01')
    expect(future.entries.some((entry) => entry.source === 'debt')).toBe(true)
  })

  test('all scope keeps paid and registered separate and never invents a total', () => {
    const state = rentState()
    const paid = setOccurrencePaid(
      state,
      'rent:2026-01-15',
      true,
      rentEvent(state),
      true,
      '2026-01-16',
    )
    const ledger = buildQueryLedger(paid, '2026-01-01', '2026-01-31', 'all', '2026-01-16')
    expect(ledger.scope).toBe('all')
    expect(ledger.entries.filter((entry) => entry.recordStatus === 'paid')).toHaveLength(1)
    expect(ledger.entries.filter((entry) => entry.recordStatus === 'pending')).toHaveLength(0)
  })

  test('marks estimated dates and unknown amounts', () => {
    const state = createEmptyFinancialState('2026-01-01')
    setPocketBalance(state, 'operating', 100)
    const withEstimate = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-01-05',
      recordedDateISO: '2026-01-05',
      amount: -100,
      pocketDeltas: { operating: -100 },
      cashAffected: true,
      title: 'Pago viejo',
      category: 'Hogar',
      estimatedDate: true,
    })
    const ledger = buildQueryLedger(withEstimate, '2026-01-01', '2026-01-31', 'paid', '2026-01-31')
    expect(ledger.entries[0]!.estimatedDate).toBe(true)
    expect(ledger.omissions.estimatedDates).toBe(1)
    expect(ledger.entries[0]!.unknownAmount).toBe(false)
  })

  test('returns empty ledgers for inverted ranges and keeps numbers finite', () => {
    const state = rentState()
    const ledger = buildQueryLedger(state, '2026-02-01', '2026-01-01', 'all', '2026-01-01')
    expect(ledger.entries).toEqual([])
    for (const entry of ledger.entries) {
      expect(Number.isFinite(entry.amount)).toBe(true)
      expect(Number.isFinite(entry.signedAmount)).toBe(true)
    }
  })

  test('receivable principal is a cash inflow, not income, both before and after collection', () => {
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
    expect(
      buildQueryLedger(state, '2026-01-01', '2026-01-31', 'registered', '2026-01-01').entries,
    ).toEqual([])
    const pending = buildQueryLedger(
      state,
      '2026-01-01',
      '2026-01-31',
      'registered',
      '2026-01-01',
      undefined,
      'activity',
    )
    expect(pending.entries).toHaveLength(1)
    expect(pending.entries[0]).toMatchObject({ source: 'receivable', signedAmount: 100 })
    const collected = setReceivableCollected(state, 'r', true, true, '2026-02-10')
    const ledger = buildQueryLedger(collected, '2026-02-01', '2026-02-28', 'paid', '2026-02-28')
    expect(ledger.entries).toEqual([])
  })

  test('debt payments are expense in paid scope', () => {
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
    if (!paid.ok) throw new Error(paid.error)
    const ledger = buildQueryLedger(paid.state, '2026-01-01', '2026-01-31', 'paid', '2026-01-31')
    expect(ledger.entries[0]!.source).toBe('debt')
    expect(ledger.entries[0]!.signedAmount).toBeLessThan(0)
  })
})

describe('query ledger · scheduled dates', () => {
  test('a late rule payment exposes the scheduled date', () => {
    const state = rentState()
    const paid = setOccurrencePaid(
      state,
      'rent:2026-01-15',
      true,
      rentEvent(state),
      true,
      '2026-01-17',
    )
    const ledger = buildQueryLedger(paid, '2026-01-01', '2026-01-31', 'paid', '2026-01-31')
    expect(ledger.entries[0]!.dateISO).toBe('2026-01-17')
    expect(ledger.entries[0]!.scheduledDateISO).toBe('2026-01-15')
  })

  test('a payment on its scheduled date omits the field', () => {
    const state = rentState()
    const paid = setOccurrencePaid(
      state,
      'rent:2026-01-15',
      true,
      rentEvent(state),
      true,
      '2026-01-15',
    )
    const ledger = buildQueryLedger(paid, '2026-01-01', '2026-01-31', 'paid', '2026-01-31')
    expect(ledger.entries[0]!.dateISO).toBe('2026-01-15')
    expect(ledger.entries[0]!.scheduledDateISO).toBeUndefined()
  })

  test('a debt payment exposes its due date', () => {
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
    const paid = recordDebtInstallment(state, 'debt', '2026-01-08', 'pay-1', '2026-01-05')
    if (!paid.ok) throw new Error(paid.error)
    const ledger = buildQueryLedger(paid.state, '2026-01-01', '2026-01-31', 'paid', '2026-01-31')
    expect(ledger.entries[0]!.dateISO).toBe('2026-01-08')
    expect(ledger.entries[0]!.scheduledDateISO).toBe('2026-01-05')
  })

  test('a receivable collection exposes its full amount and expected date in activity', () => {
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
    const ledger = buildQueryLedger(
      collected,
      '2026-02-01',
      '2026-02-28',
      'paid',
      '2026-02-28',
      undefined,
      'activity',
    )
    expect(ledger.entries[0]!.signedAmount).toBe(100)
    expect(ledger.entries[0]!.kind).toBe('income')
    expect(ledger.entries[0]!.dateISO).toBe('2026-02-10')
    expect(ledger.entries[0]!.scheduledDateISO).toBe('2026-01-10')
  })

  test('keeps backfilled entries estimated and does not invent a scheduled date', () => {
    const state = createEmptyFinancialState('2026-01-01')
    setPocketBalance(state, 'operating', 100)
    const withEstimate = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-01-05',
      recordedDateISO: '2026-01-05',
      amount: -100,
      pocketDeltas: { operating: -100 },
      cashAffected: true,
      title: 'Pago viejo',
      category: 'Hogar',
      estimatedDate: true,
    })
    const ledger = buildQueryLedger(withEstimate, '2026-01-01', '2026-01-31', 'paid', '2026-01-31')
    expect(ledger.entries[0]!.estimatedDate).toBe(true)
    expect(ledger.entries[0]!.scheduledDateISO).toBeUndefined()
  })
})

describe('query ledger · overdue', () => {
  test('registered scope marks pending occurrences before today as overdue', () => {
    const state = createEmptyFinancialState('2026-12-04')
    state.rules.push({
      id: 'rent',
      title: 'Arriendo',
      kind: 'expense',
      amount: 200,
      frequency: 'monthly',
      startDateISO: '2026-12-01',
      dayOfMonth: 3,
      pocketId: 'operating',
      category: 'Hogar',
      active: true,
    })
    const ledger = buildQueryLedger(state, '2026-12-01', '2026-12-04', 'registered', '2026-12-04')

    expect(ledger.entries).toHaveLength(1)
    expect(ledger.entries[0]).toMatchObject({
      dateISO: '2026-12-03',
      recordStatus: 'pending',
      overdue: true,
    })
  })

  test('paid scope never marks a paid occurrence as overdue', () => {
    const state = rentState()
    const paid = setOccurrencePaid(
      state,
      'rent:2026-01-15',
      true,
      rentEvent(state),
      true,
      '2026-01-17',
    )
    const ledger = buildQueryLedger(paid, '2026-01-01', '2026-01-31', 'paid', '2026-01-17')
    expect(ledger.entries[0]!.recordStatus).toBe('paid')
    expect(ledger.entries[0]!.overdue).toBeUndefined()
  })
})
