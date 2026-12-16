import { expect, test } from 'bun:test'
import { createEmptyFinancialState, exportBackupJson, importBackupJson } from '../../backup'
import { monthlyExpensesByCategory } from '../../budgets'
import { appendLedgerEntry, summarizeLedger } from '../../ledger'
import { registerOccurrencePartialPayment, setOccurrencePaid } from '../../occurrencePayment'
import { operatingBalance, pocketBalance, totalPocketBalance } from '../../pockets'
import { reconcileRealBalanceToday } from '../../reconciliation'
import { ruleOccurrenceEventFor } from '../../ruleOccurrence'
import type { FinancialState, MovementRule } from '../../types'
import {
  type BankMatch,
  bankLinkKey,
  bankMatches,
  resolveBankMatch,
  undoBankMatch,
} from '../bankResolution'
import type { TransactionObservation } from '../types'

const today = '2026-12-13'
const lunch: MovementRule = {
  id: 'lunch',
  title: 'Café',
  amount: 18000,
  kind: 'expense',
  category: 'Alimentación',
  frequency: 'once',
  startDateISO: today,
  pocketId: 'operating',
  active: true,
}
const purchase: TransactionObservation = {
  issuerId: 'nequi',
  type: 'purchase',
  direction: 'expense',
  currency: 'COP',
  amount: 18000,
  occurredAtISO: today,
  dateSource: 'message',
  isInstallment: false,
  confidence: 1,
  evidence: { amount: { start: 0, end: 6 } },
  warnings: [],
}
const lunchKey = `lunch:${today}`

function setup(rules: MovementRule[] = [lunch]) {
  const state = createEmptyFinancialState('2026-12-01')
  state.rules = rules
  state.pockets = state.pockets.map((p) => ({
    ...p,
    balance: p.id === 'operating' ? 350000 : 0,
    accountRef: p.id === 'operating' ? '1234567890' : '9876543210',
  }))
  return state
}

function resolve(
  state: FinancialState,
  obs: TransactionObservation,
  kind: BankMatch['kind'],
  affectsCash = true,
) {
  const match = bankMatches(state, obs).find((m) => m.kind === kind)
  if (!match) throw new Error(`Missing ${kind} match`)
  const result = resolveBankMatch(
    state,
    { observation: obs, match, affectsCash },
    obs.occurredAtISO,
    't1',
  )
  if (!result.ok) throw new Error(result.error)
  return result
}

test('a manual purchase only links once and unlinking leaves the original cash and budget intact', () => {
  const state = setup()
  const paid = setOccurrencePaid(
    state,
    lunchKey,
    true,
    ruleOccurrenceEventFor(state, lunchKey)!,
    true,
    today,
  )
  const { state: linked, receipt } = resolve(paid, purchase, 'existing')
  expect(linked).toBe(paid)
  expect(operatingBalance(linked)).toBe(332000)
  expect(monthlyExpensesByCategory(linked, today).Alimentación).toBe(18000)
  expect(bankMatches(linked, purchase, [bankLinkKey(receipt.entryId, receipt.direction)])).toEqual(
    [],
  )
  expect(undoBankMatch(linked, receipt, today)).toEqual({ ok: true, state: paid })
})

test('early salary closes the correct occurrence using the bank date and rejects stale requests', () => {
  const salary: MovementRule = {
    ...lunch,
    id: 'salary',
    kind: 'income',
    amount: 1500000,
    title: 'Salario',
    frequency: 'semimonthly',
    semimonthlyDays: [15, 30],
    startDateISO: '2026-12-01',
  }
  const state = setup([salary])
  const obs: TransactionObservation = {
    ...purchase,
    type: 'transfer_in',
    direction: 'income',
    amount: salary.amount,
  }
  const match = bankMatches(state, obs)[0]!
  expect(match.id).toBe('salary:2026-12-15')
  const { state: paid, receipt } = resolve(state, obs, 'scheduled')
  expect(paid.paidOccurrenceKeys[match.id]).toBe(true)
  expect(paid.ledger?.at(-1)?.effectiveDateISO).toBe(today)
  expect(operatingBalance(paid)).toBe(1850000)
  expect(
    resolveBankMatch(paid, { match, observation: obs, affectsCash: true }, today, 't2').ok,
  ).toBe(false)
  const undone = undoBankMatch(paid, receipt, today)
  if (!undone.ok) throw new Error(undone.error)
  expect(operatingBalance(undone.state)).toBe(350000)
  expect(undone.state.paidOccurrenceKeys[match.id]).not.toBe(true)
  expect(undoBankMatch(undone.state, receipt, today).ok).toBe(false)
})

test('undoing the last installment preserves prior partial payments', () => {
  const state = setup()
  const partial = registerOccurrencePartialPayment(
    state,
    lunchKey,
    ruleOccurrenceEventFor(state, lunchKey)!,
    { amount: 5000, dateISO: today },
  )
  if (!partial.ok) throw new Error(partial.error)
  expect(bankMatches(partial.state, purchase)).toEqual([])
  const edited = { ...partial.state, rules: [{ ...lunch, amount: 25000 }] }
  expect(bankMatches(edited, { ...purchase, amount: 20000 })).toEqual([])
  expect(bankMatches(edited, { ...purchase, amount: 13000 }).map((item) => item.id)).toEqual([
    lunchKey,
  ])
  const { receipt, state: paid } = resolve(
    partial.state,
    { ...purchase, amount: 13000 },
    'scheduled',
  )
  expect(operatingBalance(paid)).toBe(332000)
  const undone = undoBankMatch(paid, receipt, today)
  if (!undone.ok) throw new Error(undone.error)
  expect(operatingBalance(undone.state)).toBe(345000)
  expect(undone.state.paidOccurrencePartials?.[lunchKey]).toEqual(
    partial.state.paidOccurrencePartials?.[lunchKey],
  )
  expect(monthlyExpensesByCategory(undone.state, today).Alimentación).toBe(5000)
})

test('a transfer between owned accounts accepts both messages but only moves money once', () => {
  const state = setup([])
  const out: TransactionObservation = {
    ...purchase,
    type: 'transfer_out',
    accountLast4Provenance: 'account',
    accountLast4: '7890',
    counterpartyAccount: '9876543210',
  }
  const incoming: TransactionObservation = {
    ...out,
    type: 'transfer_in',
    direction: 'income',
    accountLast4: '3210',
    counterpartyAccount: '1234567890',
  }
  const { state: moved, receipt } = resolve(state, out, 'transfer')
  expect(operatingBalance(moved)).toBe(332000)
  expect(pocketBalance(moved, 'remunerated')).toBe(18000)
  expect(totalPocketBalance(moved)).toBe(350000)
  const excluded = [bankLinkKey(receipt.entryId, 'expense')]
  expect(bankMatches(moved, out, excluded)).toEqual([])
  expect(bankMatches(moved, incoming, excluded).map((m) => m.kind)).toEqual(['existing'])
  expect(resolve(moved, incoming, 'existing').state).toBe(moved)
  const undone = undoBankMatch(moved, receipt, today)
  if (!undone.ok) throw new Error(undone.error)
  expect(operatingBalance(undone.state)).toBe(350000)
  expect(pocketBalance(undone.state, 'remunerated')).toBe(0)
  expect(bankMatches(undone.state, incoming).map((m) => m.kind)).toEqual(['transfer'])
  expect(
    undoBankMatch(reconcileRealBalanceToday(moved, { totalBalance: 350000 }, today), receipt, today)
      .ok,
  ).toBe(false)
})

test('a credit purchase and payment of the same amount link only to their respective card entries', () => {
  let state = setup()
  state.debts = [
    {
      id: 'card',
      name: 'Visa',
      kind: 'credit_card',
      balance: 100000,
      monthlyPayment: 18000,
      annualRateEA: 0.26,
      cutoffDay: 13,
      paymentDay: 24,
      cardLast4: '1234',
      extraPayments: [],
      active: true,
    },
  ]
  for (const kind of ['card_purchase', 'debt_payment'] as const) {
    const cashAffected = kind === 'debt_payment'
    state = appendLedgerEntry(state, {
      kind,
      sourceId: 'card',
      cardDebtId: 'card',
      amount: -18000,
      pocketDeltas: cashAffected ? { operating: -18000 } : {},
      cashAffected,
      title: kind,
      category: 'Tarjeta',
      recordedDateISO: today,
      effectiveDateISO: today,
    })
  }
  const card: TransactionObservation = {
    ...purchase,
    accountLast4: '1234',
    cardKind: 'credit',
    accountLast4Provenance: 'credit',
  }
  expect(bankMatches(state, card).map((m) => m.title)).toEqual(['card_purchase'])
  const payment: TransactionObservation = { ...card, type: 'card_payment' }
  expect(bankMatches(state, payment).map((m) => m.title)).toEqual(['debt_payment'])
  expect(resolve(state, payment, 'existing').state).toBe(state)
  expect(bankMatches(state, { ...payment, accountLast4: '6666' })).toEqual([])
})

test('partial refunds reduce the original budget, cap reimbursement and can be undone before undoing the purchase', () => {
  const paid = resolve(setup(), purchase, 'scheduled')
  const refund: TransactionObservation = {
    ...purchase,
    direction: 'income',
    type: 'refund',
    amount: 7000,
    merchant: 'Café',
    occurredAtISO: '2027-01-02',
  }
  const { state, receipt } = resolve(paid.state, refund, 'refund')
  expect(operatingBalance(state)).toBe(339000)
  expect(summarizeLedger(state, today, today)).toMatchObject({ expense: 11000, cashExpense: 18000 })
  expect(summarizeLedger(state, refund.occurredAtISO, refund.occurredAtISO)).toMatchObject({
    expense: 0,
    cashExpense: -7000,
    income: 0,
  })
  const restored = importBackupJson(exportBackupJson(state))
  if (!restored.ok) throw new Error(restored.error)
  expect(monthlyExpensesByCategory(restored.state, today).Alimentación).toBe(11000)
  expect(monthlyExpensesByCategory(state, today).Alimentación).toBe(11000)
  expect(monthlyExpensesByCategory(state, refund.occurredAtISO).Alimentación).toBeUndefined()
  expect(bankMatches(state, { ...refund, amount: 12000 })).toEqual([])
  expect(undoBankMatch(state, paid.receipt, refund.occurredAtISO).ok).toBe(false)
  const undone = undoBankMatch(state, receipt, refund.occurredAtISO)
  if (!undone.ok) throw new Error(undone.error)
  expect(operatingBalance(undone.state)).toBe(332000)
  expect(monthlyExpensesByCategory(undone.state, today).Alimentación).toBe(18000)
  expect(undoBankMatch(undone.state, paid.receipt, refund.occurredAtISO).ok).toBe(true)
})

test('history-only confirmation does not debit a reconciled balance or credit it on undo', () => {
  const state = setup()
  const result = resolve(state, purchase, 'scheduled', false)
  expect(operatingBalance(result.state)).toBe(350000)
  expect(result.state.paidOccurrenceKeys[lunchKey]).toBe(true)
  const undone = undoBankMatch(result.state, result.receipt, today)
  if (!undone.ok) throw new Error(undone.error)
  expect(operatingBalance(undone.state)).toBe(350000)
  expect(undone.state.paidOccurrenceKeys[lunchKey]).not.toBe(true)
})

test('rejects skipped, stale, malformed or unsupported bank matches', () => {
  const state = setup()
  const match = bankMatches(state, purchase)[0]!
  expect(match.id).toBe(lunchKey)
  for (const obs of [
    { ...purchase, amount: 0 },
    { ...purchase, amount: 1.5 },
    { ...purchase, occurredAtISO: '2026-11-31' },
    { ...purchase, currency: 'USD' as const },
  ]) {
    expect(bankMatches(state, obs)).toEqual([])
  }
  expect(
    resolveBankMatch(state, { observation: purchase, match, affectsCash: true }, '2026-12-12', 't2')
      .ok,
  ).toBe(false)
  expect(
    resolveBankMatch(
      { ...state, rules: [] },
      { observation: purchase, match, affectsCash: true },
      today,
      't2',
    ).ok,
  ).toBe(false)
  expect(
    bankMatches(
      {
        ...state,
        exceptions: {
          [lunchKey]: { key: lunchKey, ruleId: lunch.id, originalDateISO: today, skipped: true },
        },
      },
      purchase,
    ),
  ).toEqual([])
})
