import { expect, test } from 'bun:test'
import { createEmptyFinancialState, exportBackupJson, importBackupJson } from '../backup'
import { debtGroupPayments, undoDebtPayment } from '../debtGroup'
import { recordDebtInstallment } from '../debtPayment'
import {
  correctDebtSplit,
  type DebtSplitUpdate,
  debtSplitDetail,
  linkedSplitDetail,
} from '../debtSplitCorrection'
import {
  bankDebtReversed,
  bankMatches,
  resolveBankMatch,
  undoBankMatch,
} from '../inbox/bankResolution'
import type { TransactionObservation } from '../inbox/types'
import { reversedLedgerIds } from '../ledger'
import { pocketBalance } from '../pockets'
import { reconcileRealBalanceToday } from '../reconciliation'
import type { FinancialState } from '../types'

const groupId = 'bank-split'
test('separately recorded installments remain read-only and show their original amounts', () => {
  const { before } = setup()
  const first = recordDebtInstallment(before, 'loan', today, 'manual1')
  if (!first.ok) throw Error(first.error)
  const second = recordDebtInstallment(first.state, 'tuition', today, 'manual2')
  if (!second.ok) throw Error(second.error)
  const ids = second.state.ledger!.map((e) => e.id)
  const detail = linkedSplitDetail(second.state, ids)
  expect(detail?.blocked).toBeTruthy()
  expect(detail?.total).toBe(450000)
  expect(linkedSplitDetail(second.state, [ids[0]!, ids[0]!])).toBeUndefined()
})
const today = '2027-01-03'
const observation: TransactionObservation = {
  issuerId: 'bancolombia',
  type: 'transfer_out',
  direction: 'expense',
  currency: 'COP',
  amount: 420000,
  occurredAtISO: '2026-12-15',
  dateSource: 'message',
  isInstallment: false,
  confidence: 1,
  evidence: { amount: { start: 0, end: 6 } },
  warnings: ['external_transfer'],
}

function setup(affectsCash = true) {
  const before = createEmptyFinancialState('2026-12-01')
  before.initialized = true
  for (const pocket of before.pockets) pocket.balance = 600000
  before.debts = ['loan', 'tuition', 'bike'].map((id, index) => ({
    id,
    name: id,
    creditor: 'Danilo',
    kind: 'loan',
    balance: index === 0 ? 200000 : 500000,
    monthlyPayment: index === 0 ? 200000 : 250000,
    paymentDay: 15,
    cutoffDay: 1,
    annualRateEA: 0,
    extraPayments: [],
    active: true,
  }))
  const choices = bankMatches(before, observation, [], true).filter((m) => m.kind === 'debt')
  const loan = choices.find((row) => row.debtId === 'loan')
  const tuition = choices.find((row) => row.debtId === 'tuition')
  if (!loan || !tuition) throw Error('Missing debts')
  const parts = [
    { id: loan.id, amount: 200000 },
    { id: tuition.id, amount: 220000 },
  ]
  const paid = resolveBankMatch(
    before,
    { observation, affectsCash, match: { ...loan, pocketId: 'remunerated', parts } },
    '2026-12-16',
    groupId,
  )
  if (!paid.ok) throw Error(paid.error)
  return { before, state: paid.state, receipt: paid.receipt }
}

function detail(state: FinancialState) {
  const row = debtSplitDetail(state, groupId)
  if (!row) throw Error('Missing bank split')
  return row
}

const adjusted = [
  { debtId: 'loan', amount: 170000 },
  { debtId: 'tuition', amount: 250000 },
]
function correct(
  state: FinancialState,
  parts: DebtSplitUpdate['parts'] = adjusted,
): FinancialState {
  const result = correctDebtSplit(state, { groupId, version: detail(state).version, parts }, today)
  if (!result.ok) throw Error(result.error)
  return result.state
}

test('a revision restores the right remaining installment and keeps one outflow on the original date', () => {
  const { state, receipt } = setup()
  const original = JSON.stringify(state)
  expect(detail(state)).toMatchObject({
    total: 420000,
    dateISO: observation.occurredAtISO,
    pocketId: 'remunerated',
  })
  const next = correct(state)
  expect(JSON.stringify(state)).toBe(original)
  expect(next.pockets).toEqual(state.pockets)
  expect(pocketBalance(next, 'remunerated')).toBe(180000)
  expect(next.debts.map((d) => d.balance)).toEqual([30000, 250000, 500000])
  const active = debtGroupPayments(next, groupId)
  expect(active).toHaveLength(2)
  expect(active.find((p) => p.debtId === 'loan')?.payment.remainingInstallment?.payment).toBe(30000)
  expect(active.find((p) => p.debtId === 'tuition')?.payment.remainingInstallment).toBeUndefined()
  expect(next.ledger?.slice(0, state.ledger?.length)).toEqual(state.ledger)
  const reversed = reversedLedgerIds(next)
  for (const id of receipt.entryIds!) expect(reversed.has(id)).toBe(true)
  const current = next.ledger!.filter((e) => e.kind === 'debt_payment' && !reversed.has(e.id))
  expect(current.map((e) => e.amount).sort((a, b) => a - b)).toEqual([-250000, -170000])
  expect(current.every((e) => e.effectiveDateISO === observation.occurredAtISO)).toBe(true)
  expect(
    next
      .ledger!.filter((e) => e.effectiveDateISO === observation.occurredAtISO)
      .reduce((sum, e) => sum + e.amount, 0),
  ).toBe(-420000)
  expect(next.ledger!.reduce((sum, e) => sum + (e.pocketDeltas.remunerated ?? 0), 0)).toBe(-420000)
  expect(bankDebtReversed(next, receipt)).toBe(false)
  expect(undoBankMatch(next, { ...receipt, entryIds: receipt.entryIds!.slice(1) }, today).ok).toBe(
    false,
  )
  expect(undoBankMatch(next, { ...receipt, entryIds: undefined }, today).ok).toBe(false)
  expect(
    bankMatches(next, { ...observation, amount: 170000 }, [], true).some(
      (m) => m.kind === 'existing',
    ),
  ).toBe(false)
  expect(detail(next).previous).toHaveLength(1)
})

test('changing destinations twice preserves the original receipt and supports a single undo after import', () => {
  const { before, state, receipt } = setup()
  const first = correct(state, [
    { debtId: 'loan', amount: 120000 },
    { debtId: 'bike', amount: 300000 },
  ])
  expect(first.debts.map((d) => d.balance)).toEqual([80000, 500000, 200000])
  const second = correct(first, [{ debtId: 'bike', amount: 420000 }])
  expect(second.debts.map((d) => d.balance)).toEqual([200000, 500000, 80000])
  const restored = importBackupJson(exportBackupJson(second))
  if (!restored.ok) throw Error(restored.error)
  expect(detail(restored.state).previous).toHaveLength(2)
  expect(detail(restored.state).parts).toHaveLength(1)
  expect(restored.state.pockets).toEqual(state.pockets)
  const undo = undoBankMatch(restored.state, receipt, today)
  if (!undo.ok) throw Error(undo.error)
  expect(undo.state.debts.map((d) => d.balance)).toEqual(before.debts.map((d) => d.balance))
  expect(undo.state.pockets).toEqual(before.pockets)
  expect(bankDebtReversed(undo.state, receipt)).toBe(true)
  expect(undoBankMatch(undo.state, receipt, today).ok).toBe(false)
})

test('invalid amounts, duplicate destinations and stale versions leave all parts intact', () => {
  const { state } = setup()
  const version = detail(state).version
  const original = JSON.stringify(state)
  for (const parts of [
    [],
    [{ debtId: 'loan', amount: 420000 }],
    [
      { debtId: 'loan', amount: 200000 },
      { debtId: 'loan', amount: 220000 },
    ],
    [
      { debtId: 'tuition', amount: 200000 },
      { debtId: 'tuition', amount: 220000 },
    ],
    [{ debtId: 'tuition', amount: 419999 }],
    [{ debtId: 'tuition', amount: 420001 }],
    [
      { debtId: 'tuition', amount: -1 },
      { debtId: 'bike', amount: 420001 },
    ],
    [
      { debtId: 'tuition', amount: 419999.5 },
      { debtId: 'bike', amount: 0.5 },
    ],
    [{ debtId: 'tuition', amount: NaN }],
    [{ debtId: 'absent', amount: 420000 }],
  ])
    expect(correctDebtSplit(state, { groupId, version, parts }, today).ok).toBe(false)
  expect(JSON.stringify(state)).toBe(original)
  const next = correct(state)
  expect(
    correctDebtSplit(next, { groupId, version, parts: [{ debtId: 'bike', amount: 420000 }] }, today)
      .ok,
  ).toBe(false)
})

test('a later installment makes the split read-only even if the user removes the affected debt', () => {
  const { state } = setup()
  const later = recordDebtInstallment(state, 'tuition', today, 'next')
  if (!later.ok) throw Error(later.error)
  const locked = detail(later.state)
  expect(locked.blocked).toBeTruthy()
  expect(locked.parts).toHaveLength(2)
  const snapshot = JSON.stringify(later.state)
  expect(
    correctDebtSplit(
      later.state,
      { groupId, version: locked.version, parts: [{ debtId: 'bike', amount: 420000 }] },
      today,
    ).ok,
  ).toBe(false)
  expect(JSON.stringify(later.state)).toBe(snapshot)
})

test('history-only and reconciled splits never create cash when corrected and then undone', () => {
  for (const state of [
    setup(false).state,
    reconcileRealBalanceToday(setup().state, { pocketBalances: { remunerated: 95000 } }, today),
  ]) {
    const next = correct(state)
    expect(next.pockets).toEqual(state.pockets)
    const part = debtGroupPayments(next, groupId)[0]!
    const result = undoDebtPayment(next, part.debtId, today, part.payment.id)
    if (!result.ok) throw Error(result.error)
    expect(result.state.pockets).toEqual(state.pockets)
    expect(result.state.debts.map((d) => d.balance)).toEqual([200000, 500000, 500000])
  }
})
