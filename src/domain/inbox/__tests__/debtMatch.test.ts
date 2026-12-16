import { expect, test } from 'bun:test'
import { createEmptyFinancialState, exportBackupJson, importBackupJson } from '../../backup'
import { undoDebtPayment } from '../../debtGroup'
import { partyNames } from '../../debtParties'
import { recordDebtInstallment } from '../../debtPayment'
import { pocketBalance, totalPocketBalance } from '../../pockets'
import { projectCashFlow } from '../../projection'
import { reconcileRealBalanceToday } from '../../reconciliation'
import type { FinancialState } from '../../types'
import {
  bankDebtReversed,
  bankLinkKey,
  bankMatches,
  resolveBankMatch,
  undoBankMatch,
} from '../bankResolution'
import { analyzeMessage } from '../pipeline'
import { bestDebtorMatch } from '../receivableMatch'
import type { TransactionObservation } from '../types'

const today = '2026-12-16'
const out: TransactionObservation = {
  issuerId: 'nequi',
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

function setup() {
  const state = createEmptyFinancialState('2026-12-01')
  for (const p of state.pockets) p.balance = 500000
  state.debts = [
    {
      id: 'loan',
      kind: 'loan',
      name: 'Préstamo de Danilo',
      balance: 1000000,
      monthlyPayment: 420000,
      paymentDay: 15,
      cutoffDay: 1,
      annualRateEA: 0,
      extraPayments: [],
      active: true,
    },
  ]
  return state
}

function debtChoice(state: FinancialState, observation = out, manual = false) {
  const choice = bankMatches(state, observation, [], manual).find((m) => m.kind === 'debt')
  if (!choice) throw Error('Missing installment choice')
  return choice
}

function splitCase() {
  const state = setup()
  state.initialized = true
  const first = state.debts[0]!
  first.balance = 200000
  first.monthlyPayment = 200000
  state.debts.push({
    ...first,
    id: 'second',
    name: 'Segundo',
    balance: 300000,
    monthlyPayment: 250000,
  })
  const [a, b] = bankMatches(state, out, [], true).filter((m) => m.kind === 'debt')
  if (!a || !b) throw Error('missing targets')
  const parts = [
    { id: a.id, amount: 200000 },
    { id: b.id, amount: 220000 },
  ]
  const request = {
    match: { ...a, parts, pocketId: 'remunerated' },
    observation: out,
    affectsCash: true,
  }
  return { state, request, parts }
}

function partyCase() {
  const { state } = splitCase()
  state.debts[0]!.creditor = 'Danilo'
  state.debts[1]!.creditor = ' DANILO  '
  state.debts[1]!.monthlyPayment = 220000
  state.debts.push({
    ...state.debts[1]!,
    id: 'other',
    name: 'Moto',
    creditor: 'Banco Centro',
    balance: 900000,
    monthlyPayment: 420000,
  })
  state.receivables.push({
    id: 'market',
    debtor: 'Danilo',
    contactPhone: '+57 310 000 1234',
    amount: 80000,
    title: 'Mercado',
    collected: false,
    includedInProjection: false,
    expectedDateISO: today,
  })
  return state
}

test('a named recipient narrows a split even if another entity has an identical installment', () => {
  const state = partyCase()
  const analyzed = analyzeMessage(
    {
      id: 'n',
      source: 'paste',
      body: 'Bancolombia: Transferiste $420,000.00 desde tu cuenta *5678 a Danilo el 15/12/26 a las 09:38.',
      receivedAtISO: `${today}T12:00:00`,
    },
    { todayISO: today },
  )
  if (analyzed.status !== 'review' || !analyzed.observation) throw Error('no transfer')
  const observation = analyzed.observation
  expect(observation.merchant).toBe('Danilo')
  const matches = bankMatches(state, observation).filter((m) => m.kind === 'debt')
  expect(matches.map((m) => m.debtId)).toEqual(['loan', 'second'])
  expect(matches.every((m) => m.partyMatch)).toBe(true)
  expect(bankMatches(state, out).filter((m) => m.kind === 'debt')).toHaveLength(3)
  const match = { ...matches[0]!, parts: matches.map((m) => ({ id: m.id, amount: m.dueAmount })) }
  const request = { observation, match, affectsCash: true }
  const result = resolveBankMatch(state, request, today, 'pay')
  if (!result.ok) throw Error(result.error)
  expect(result.state.debts.map((d) => d.balance)).toEqual([0, 80000, 900000])
  expect(result.state.receivables).toEqual(state.receivables)
  expect(
    bestDebtorMatch(state.receivables, {
      ...out,
      type: 'transfer_in',
      direction: 'income',
      payer: 'Danilo',
      amount: 80000,
    }),
  ).toBe('danilo')
  state.debts[1]!.creditor = 'Otra persona'
  expect(resolveBankMatch(state, request, today, 'stale').ok).toBe(false)
})

test('full contact number can identify the recipient, never a suffix or conflicting contact', () => {
  const state = partyCase()
  const obs = { ...out, amount: 100000, counterpartyAccount: '3100001234' }
  expect(bankMatches(state, obs)).toHaveLength(2)
  expect(bankMatches(state, { ...obs, counterpartyAccount: '1234' })).toHaveLength(0)
  expect(bankMatches(state, { ...obs, merchant: 'Banco Centro' })).toHaveLength(0)
  state.receivables.push({ ...state.receivables[0]!, id: 'other', debtor: 'Danílo' })
  expect(bankMatches(state, obs)).toHaveLength(0)
  expect(partyNames(state)).toHaveLength(3)
})

test('creditor survives backup independently of title and malformed names are rejected', () => {
  const state = partyCase()
  const json = exportBackupJson(state)
  const backup = importBackupJson(json)
  if (!backup.ok) throw Error(backup.error)
  expect(backup.state.debts[1]?.creditor).toBe('DANILO')
  expect(partyNames(backup.state)).toEqual(['Banco Centro', 'Danilo'])
  const raw = JSON.parse(json)
  raw.state.debts[0].creditor = 42
  expect(importBackupJson(JSON.stringify(raw)).ok).toBe(false)
})

test('one transfer covers a full debt and part of another, survives backup, and reverses together', () => {
  const { state, request } = splitCase()
  const paid = resolveBankMatch(state, request, today, 'split')
  if (!paid.ok) throw Error(paid.error)
  expect(paid.receipt.entryIds).toHaveLength(2)
  expect(new Set(paid.receipt.entryIds).size).toBe(2)
  expect(paid.state.debts.map((d) => d.balance)).toEqual([0, 80000])
  expect(pocketBalance(paid.state, 'remunerated')).toBe(80000)
  expect(resolveBankMatch(paid.state, request, today, 'retry').ok).toBe(false)
  const restored = importBackupJson(exportBackupJson(paid.state))
  if (!restored.ok) throw Error(restored.error)
  const bill = projectCashFlow(restored.state, {
    startDateISO: today,
    horizonDays: 10,
  }).timelineEvents.find((e) => e.debtId === 'second')
  expect(bill).toMatchObject({ amount: -30000, scheduledDateISO: '2026-12-15' })
  const undone = undoBankMatch(restored.state, paid.receipt, today)
  if (!undone.ok) throw Error(undone.error)
  expect(undone.state.debts.map((d) => d.balance)).toEqual([200000, 300000])
  expect(pocketBalance(undone.state, 'remunerated')).toBe(500000)
  const fromDebt = undoDebtPayment(
    paid.state,
    'second',
    today,
    paid.state.debts[1]?.payments?.[0]?.id,
  )
  if (!fromDebt.ok) throw Error(fromDebt.error)
  expect(fromDebt.state.debts.map((d) => d.balance)).toEqual([200000, 300000])
  expect(bankDebtReversed(fromDebt.state, paid.receipt)).toBe(true)
  const later = recordDebtInstallment(paid.state, 'second', today, 'next')
  if (!later.ok) throw Error(later.error)
  expect(undoBankMatch(later.state, paid.receipt, today).ok).toBe(false)
  expect(later.state.debts[0]?.balance).toBe(0)
})

test('a split must be complete, current, distinct and within each debt balance', () => {
  const { state, request, parts } = splitCase()
  const before = JSON.stringify(state)
  for (const bad of [
    [parts[0]!, parts[0]!],
    [parts[0]!, { ...parts[1]!, amount: 100 }],
    parts.map((p) => ({ ...p, amount: 210000 })),
    [parts[0]!, { ...parts[1]!, id: 'stale' }],
  ]) {
    expect(
      resolveBankMatch(state, { ...request, match: { ...request.match, parts: bad } }, today, 'bad')
        .ok,
    ).toBe(false)
    expect(JSON.stringify(state)).toBe(before)
  }
  const included = resolveBankMatch(state, { ...request, affectsCash: false }, today, 'included')
  if (!included.ok) throw Error(included.error)
  expect(included.state.pockets).toEqual(state.pockets)
  expect(included.state.debts[1]?.payments?.[0]?.remainingInstallment?.payment).toBe(30000)
})

test('an actual bank notice identifies the funding account and proposes the matching installment', () => {
  const state = setup()
  state.pockets.find((p) => p.id === 'remunerated')!.accountRef = '3212345678'
  const result = analyzeMessage(
    {
      id: 'outgoing',
      source: 'notification',
      issuerHint: 'Bancolombia',
      title: 'Bancolombia',
      body: 'Bancolombia: Transferiste $420,000.00 desde tu cuenta *5678 a la cuenta *9876543210 el 15/12/26 a las 17:38.',
      receivedAtISO: '2026-12-15T17:38:00-05:00',
    },
    { todayISO: today },
  )
  if (result.status !== 'review' || !result.observation)
    throw Error('Expected a transfer to review')
  expect(result.reason).toBe('external_transfer')
  expect(debtChoice(state, result.observation)).toMatchObject({
    pocketId: 'remunerated',
    debtId: 'loan',
    suggested: true,
  })
})

test('an outgoing transfer pays one installment from the chosen pocket on its effective date', () => {
  const state = setup()
  const choice = debtChoice(state)
  expect(choice).toMatchObject({ suggested: true, debtId: 'loan', dueDateISO: out.occurredAtISO })
  const request = {
    match: { ...choice, pocketId: 'remunerated' },
    observation: out,
    affectsCash: true,
  }
  const paid = resolveBankMatch(state, request, today, 'bank-payment')
  if (!paid.ok) throw Error(paid.error)
  expect(paid.state.debts[0]?.balance).toBe(580000)
  expect(paid.state.debts[0]?.payments).toHaveLength(1)
  expect(paid.state.debts[0]?.payments?.[0]?.paidDateISO).toBe(out.occurredAtISO)
  expect(pocketBalance(paid.state, 'operating')).toBe(500000)
  expect(pocketBalance(paid.state, 'remunerated')).toBe(80000)
  expect(paid.state.ledger?.at(-1)).toMatchObject({
    id: paid.receipt.entryId,
    kind: 'debt_payment',
    effectiveDateISO: out.occurredAtISO,
    recordedDateISO: today,
    amount: -420000,
  })
  expect(resolveBankMatch(paid.state, request, today, 'repeat').ok).toBe(false)
  const reconciled = reconcileRealBalanceToday(paid.state, { totalBalance: 650000 }, today)
  expect(undoBankMatch(reconciled, paid.receipt, today).ok).toBe(false)
  const undone = undoBankMatch(paid.state, paid.receipt, today)
  if (!undone.ok) throw Error(undone.error)
  expect(undone.state.debts[0]?.balance).toBe(1000000)
  expect(undone.state.pockets).toEqual(state.pockets)
  expect(bankDebtReversed(undone.state, paid.receipt)).toBe(true)
  expect(bankDebtReversed(paid.state, paid.receipt)).toBe(false)
  expect(undoBankMatch(undone.state, paid.receipt, today).ok).toBe(false)
})

test('manual installment with a different amount already reflected in cash is reversible', () => {
  const state = setup()
  const observation = { ...out, amount: 430000 }
  expect(bankMatches(state, observation).some((m) => m.kind === 'debt')).toBe(false)
  const match = debtChoice(state, observation, true)
  expect(match.suggested).toBe(false)
  const paid = resolveBankMatch(state, { match, observation, affectsCash: false }, today, 'custom')
  if (!paid.ok) throw Error(paid.error)
  expect(paid.state.debts[0]?.balance).toBe(570000)
  expect(paid.state.pockets).toEqual(state.pockets)
  expect(paid.state.ledger?.at(-1)).toMatchObject({ amount: -430000, cashAffected: false })
  const undone = undoBankMatch(paid.state, paid.receipt, today)
  if (!undone.ok) throw Error(undone.error)
  expect(undone.state.pockets).toEqual(state.pockets)
  expect(undone.state.debts[0]?.balance).toBe(1000000)
})

test('an existing manual installment links once without changing debt or cash', () => {
  const paid = recordDebtInstallment(setup(), 'loan', out.occurredAtISO, 'manual')
  if (!paid.ok) throw Error(paid.error)
  const match = bankMatches(paid.state, out).find((m) => m.kind === 'existing')
  paid.state.pockets.find((p) => p.id === 'remunerated')!.accountRef = '3212345678'
  const otherOrigin = bankMatches(
    paid.state,
    { ...out, accountLast4Provenance: 'account', accountLast4: '5678' },
    [],
    true,
  )
  expect(otherOrigin.map((m) => m.kind)).toEqual(['existing'])
  if (!match) throw Error('Missing link')
  const linked = resolveBankMatch(
    paid.state,
    { match, observation: out, affectsCash: true },
    today,
    'link',
  )
  if (!linked.ok) throw Error(linked.error)
  expect(linked.state).toBe(paid.state)
  const excluded = [bankLinkKey(linked.receipt.entryId, 'expense')]
  expect(bankMatches(linked.state, out, excluded).some((m) => m.id === match.id)).toBe(false)
  expect(undoBankMatch(linked.state, linked.receipt, today)).toEqual({
    ok: true,
    state: paid.state,
  })
})

function manualPayment(
  state: FinancialState,
  debtId: string,
  amount: number,
  date = out.occurredAtISO,
) {
  const paid = recordDebtInstallment(
    state,
    debtId,
    date,
    `manual-${debtId}`,
    undefined,
    true,
    amount,
  )
  if (!paid.ok) throw Error(paid.error)
  return paid.state
}

test('linking a full payment and a partial payment reserves both entries without moving money, even on undo', () => {
  const first = manualPayment(splitCase().state, 'loan', 200000)
  const state = manualPayment(first, 'second', 220000)
  const snapshot = JSON.stringify(state)
  const match = bankMatches(state, out).find((m) => m.kind === 'existing')
  if (!match?.payments) throw Error('Missing debt payment breakdown')
  expect(match.payments.map((p) => p.amount).sort()).toEqual([200000, 220000])
  const ids = match.payments.map((p) => p.entryId)
  expect(new Set(ids)).toEqual(new Set(state.ledger?.map((e) => e.id)))
  const request = { match, observation: out, affectsCash: true }
  const linked = resolveBankMatch(state, request, today, 'link')
  if (!linked.ok) throw Error(linked.error)
  expect(linked.receipt).toMatchObject({ kind: 'existing', entryId: ids[0], entryIds: ids })
  expect(linked.state).toBe(state)
  for (const id of ids) {
    const excluded = [bankLinkKey(id, 'expense')]
    expect(bankMatches(state, out, excluded).some((m) => m.kind === 'existing')).toBe(false)
    expect(resolveBankMatch(state, request, today, 'retry', excluded).ok).toBe(false)
  }
  expect(undoBankMatch(state, linked.receipt, today)).toEqual({ ok: true, state })
  expect(JSON.stringify(state)).toBe(snapshot)
  const reversed = undoDebtPayment(state, 'second', today)
  if (!reversed.ok) throw Error(reversed.error)
  expect(bankDebtReversed(reversed.state, linked.receipt)).toBe(true)
  expect(resolveBankMatch(reversed.state, request, today, 'stale').ok).toBe(false)
})

test('previous payments from unrelated creditors cannot form a suggested link', () => {
  const first = manualPayment(partyCase(), 'loan', 200000)
  const state = manualPayment(first, 'second', 220000)
  expect(bankMatches(state, out).some((m) => m.kind === 'existing')).toBe(true)
  expect(
    bankMatches(state, { ...out, merchant: 'Banco Centro' }).some((m) => m.kind === 'existing'),
  ).toBe(false)
  state.debts[1]!.creditor = 'Otra persona'
  expect(bankMatches(state, out).some((m) => m.kind === 'existing')).toBe(false)
})

test('a delayed transfer can link yesterday’s single payment or split, but not older payments', () => {
  const yesterday = '2026-12-14'
  const single = manualPayment(setup(), 'loan', out.amount, yesterday)
  const first = manualPayment(splitCase().state, 'loan', 200000, yesterday)
  const split = manualPayment(first, 'second', 220000, yesterday)
  for (const state of [single, split]) {
    const match = bankMatches(state, out).find((m) => m.kind === 'existing')
    if (!match?.payments) throw Error('Missing delayed transfer link')
    expect(match.payments.every((p) => p.dateISO === yesterday)).toBe(true)
    expect(
      resolveBankMatch(state, { match, observation: out, affectsCash: false }, today, 'link').ok,
    ).toBe(true)
    expect(
      bankMatches(state, { ...out, occurredAtISO: today }).some((m) => m.kind === 'existing'),
    ).toBe(false)
  }
})

test('equal amounts across different manual payments keep both possible combinations selectable', () => {
  const { state } = splitCase()
  state.debts.push({ ...state.debts[0]!, id: 'third', name: 'Otro préstamo' })
  for (const pocket of state.pockets) pocket.balance = 1000000
  const first = manualPayment(state, 'loan', 200000)
  const second = manualPayment(first, 'second', 220000)
  const paid = manualPayment(second, 'third', 200000)
  const matches = bankMatches(paid, out).filter((m) => m.kind === 'existing')
  expect(matches).toHaveLength(2)
  expect(new Set(matches.map((m) => m.id)).size).toBe(2)
  const linkedIds = matches.map((match) => {
    const linked = resolveBankMatch(
      paid,
      { match, observation: out, affectsCash: false },
      today,
      'link',
    )
    if (!linked.ok) throw Error(linked.error)
    expect(linked.receipt.entryIds).toHaveLength(2)
    return linked.receipt.entryIds
  })
  expect(new Set(linkedIds.flat()).size).toBe(3)
})

test('equal installments remain distinct, inactive and settled debts are skipped', () => {
  const state = setup()
  const debt = state.debts[0]!
  state.debts.push(
    { ...debt, id: 'other', name: 'Colegio' },
    { ...debt, id: 'inactive', active: false },
    { ...debt, id: 'settled', balance: 0 },
  )
  const matches = bankMatches(state, out).filter((m) => m.kind === 'debt')
  expect(matches.map((m) => m.debtId).sort()).toEqual(['loan', 'other'])
  expect(new Set(matches.map((m) => m.id)).size).toBe(2)
})

test('non-transfers, invalid and unaffordable amounts never settle the debt', () => {
  const state = setup()
  const match = debtChoice(state)
  const invalid: TransactionObservation[] = [
    { ...out, type: 'transfer_in', direction: 'income' },
    { ...out, type: 'purchase' },
    { ...out, currency: 'USD' },
    { ...out, amount: 1000001 },
    { ...out, amount: 0 },
  ]
  for (const observation of invalid) {
    expect(bankMatches(state, observation, [], true).some((m) => m.kind === 'debt')).toBe(false)
    expect(
      resolveBankMatch(state, { match, observation, affectsCash: true }, today, 'bad').ok,
    ).toBe(false)
  }
  expect(
    resolveBankMatch(
      state,
      { match: { ...match, pocketId: 'missing' }, observation: out, affectsCash: true },
      today,
      'bad',
    ).ok,
  ).toBe(false)
  expect(totalPocketBalance(state)).toBe(500000 * state.pockets.length)
  expect(state.debts[0]?.balance).toBe(1000000)
})
