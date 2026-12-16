import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../domain/backup'
import { recordDebtInstallment } from '../../domain/debtPayment'
import { correctDebtSplit, debtSplitDetail } from '../../domain/debtSplitCorrection'
import { bankMatches } from '../../domain/inbox/bankResolution'
import { analyzeMessage } from '../../domain/inbox/pipeline'
import { bestDebtorMatch } from '../../domain/inbox/receivableMatch'
import type { LedgerEntry } from '../../domain/types'
import { createMemoryStore } from '../../storage/kv'
import { previouslyLinkedPaymentCount } from '../availableCollectionLinks'
import { recordRegisteredMovement } from '../movementRegistry'
import {
  forTransferMatching,
  rememberConfirmedTransfer,
  rememberedParty,
} from '../transferAssociations'
import {
  clearTransferMemory,
  correctTransfer,
  forgetTransferSource,
  rememberTransfer,
  subscribeTransfers,
  transferParty,
} from '../transferMemory'

const account = 'nequi:3104567890'
const day = '2026-12-15'
test('a corrected receipt follows the new creditor and keeps duplicate detection on the original message', () => {
  const { state, db, link } = fixture()
  state.ledger = []
  for (const debt of state.debts) {
    debt.active = true
    debt.balance = 500000
    debt.monthlyPayment = 250000
  }
  const groupId = 'notice'
  let paid = state
  for (const [id, amount] of [
    ['0', 200000],
    ['1', 220000],
  ] as const) {
    const result = recordDebtInstallment(paid, id, day, `notice:${id}`, undefined, true, amount, {
      groupId,
      pocketId: 'operating',
      paidDateISO: day,
    })
    if (!result.ok) throw Error(result.error)
    paid = result.state
  }
  const links = paid.ledger!.map((e) => `bank:expense:${e.id}`)
  link(groupId, ...links)
  const identity = { strongKey: 'notice-27', softKey: 'bank-27' }
  const deps = { store: db, now: () => new Date(day) }
  recordRegisteredMovement(
    {
      ...identity,
      sourceId: groupId,
      sourceKind: 'inbox',
      partyKey: 'danilo',
      amount: -420000,
      occurredAtISO: day,
      collectionIds: links,
    },
    deps,
  )
  expect(transferParty(paid, account, db)).toBe('Danilo')
  expect(previouslyLinkedPaymentCount(paid, identity, 420000, deps)).toBe(2)
  const result = correctDebtSplit(
    paid,
    {
      groupId,
      version: debtSplitDetail(paid, groupId)!.version,
      parts: [{ debtId: '2', amount: 420000 }],
    },
    day,
  )
  if (!result.ok) throw Error(result.error)
  expect(transferParty(result.state, account, db)).toBe('Banco Centro')
  expect(previouslyLinkedPaymentCount(result.state, identity, 420000, deps)).toBe(1)
})
function parsed(body: string) {
  const result = analyzeMessage(
    {
      id: 'sms',
      source: 'paste',
      body: `Bancolombia: ${body} el 15/12/26 a las 09:38.`,
      receivedAtISO: day,
    },
    { todayISO: day },
  )
  if (result.status === 'rejected' || !result.observation) throw Error('No observation')
  return result.observation
}
function fixture() {
  const db = createMemoryStore()
  const state = createEmptyFinancialState(day)
  state.debts = [' Danilo ', 'DANILO', 'Banco Centro', undefined].map((creditor, i) => ({
    id: String(i),
    name: 'Curso',
    creditor,
    kind: 'loan',
    balance: 0,
    monthlyPayment: 100000,
    annualRateEA: 0,
    cutoffDay: 1,
    paymentDay: 15,
    extraPayments: [],
    active: false,
  }))
  state.receivables = [
    {
      id: 'r',
      debtor: 'Ana   Pérez',
      title: 'Mercado',
      amount: 80000,
      expectedDateISO: day,
      includedInProjection: false,
      collected: true,
    },
  ]
  const paid: LedgerEntry = {
    id: 'p',
    sourceId: '0',
    kind: 'debt_payment',
    amount: -100000,
    title: 'Curso',
    category: '',
    effectiveDateISO: day,
    recordedDateISO: day,
    pocketDeltas: {},
    cashAffected: false,
  }
  state.ledger = [
    ...state.debts.map((d) => ({ ...paid, id: `p${d.id}`, sourceId: d.id })),
    {
      ...paid,
      id: 'received',
      sourceId: 'r',
      sourceRecordId: 'split:1',
      kind: 'receivable_collection',
      amount: 80000,
    },
  ]
  const link = (sourceId: string, ...links: string[]) =>
    rememberTransfer({ account, sourceId, links }, db)
  const get = () => transferParty(state, account, db)
  return { state, db, link, get, paid }
}

test('a confirmed outgoing split identifies the next partial payment and incoming collection independently of the amount', () => {
  const { state, db } = fixture()
  state.debts[1]!.active = true
  state.debts[1]!.balance = 300000
  state.receivables[0]!.collected = false
  state.receivables[0]!.debtor = 'Danilo'
  const out = parsed('Transferiste $200,000.00 desde tu cuenta *5678 a la cuenta *9876543210')
  const next = { ...out, amount: 35000 }
  const incoming = parsed(
    'Recibiste una transferencia por $42,000.00 desde la cuenta *9876543210 a tu cuenta *5678',
  )
  expect(rememberedParty(state, next, db)).toBeUndefined()
  rememberConfirmedTransfer(
    state,
    out,
    {
      kind: 'bank_match',
      summary: '',
      affectsCash: true,
      bank: { kind: 'debt', direction: 'expense', entryId: 'p0', entryIds: ['p0', 'p1'] },
    },
    'split',
    db,
  )
  expect(rememberedParty(state, next, db)).toBe('Danilo')
  const choices = bankMatches(state, forTransferMatching(state, next, db))
  expect(choices).toHaveLength(1)
  expect(choices[0]).toMatchObject({ kind: 'debt', debtId: '1', partyMatch: true })
  expect(bestDebtorMatch(state.receivables, forTransferMatching(state, incoming, db))).toBe(
    'danilo',
  )
  expect(next.merchant).toBeUndefined()
  expect(incoming.payer).toBeUndefined()
  expect(rememberedParty(state, { ...next, merchant: 'Sara' }, db)).toBeUndefined()
  expect(rememberedParty(state, { ...next, issuerId: 'nequi' }, db)).toBeUndefined()
  forgetTransferSource('split', db)
  expect(rememberedParty(state, next, db)).toBeUndefined()
  rememberConfirmedTransfer(
    state,
    incoming,
    { kind: 'collection_link', summary: '', entryIds: ['received'] },
    'linked',
    db,
  )
  expect(rememberedParty(state, next, db)).toBe('Danilo')
  state.pockets[1]!.accountRef = '9876543210'
  expect(rememberedParty(state, next, db)).toBeUndefined()
})

test('short masks, unknown issuers and ordinary movements never teach a recipient', () => {
  const { state, db } = fixture()
  const out = parsed('Transferiste $100,000.00 desde tu cuenta *5678 a la cuenta *9876543210')
  for (const obs of [
    { ...out, counterpartyAccount: '3210' },
    { ...out, issuerId: 'generic' as const },
    { ...out, type: 'purchase' as const },
  ]) {
    rememberConfirmedTransfer(
      state,
      obs,
      {
        kind: 'bank_match',
        summary: '',
        affectsCash: true,
        bank: { kind: 'debt', direction: 'expense', entryId: 'p0' },
      },
      'sms',
      db,
    )
    expect(rememberedParty(state, obs, db)).toBeUndefined()
  }
  expect(rememberedParty(state, out, db)).toBeUndefined()
})

test('confirmed links use current owners, same-party splits and unmodified payment history', () => {
  const { state, db, link, get, paid } = fixture()
  link('first', 'record:split:1')
  expect(get()).toBe('Ana Pérez')
  link('two', 'bank:expense:p0', 'bank:expense:p1')
  expect(get()).toBe('Danilo')
  expect(transferParty(state, 'nu:3104567890', db)).toBeUndefined()
  expect(transferParty(state, 'nequi:3100007890', db)).toBeUndefined()
  for (const bad of ['bank:expense:p2', 'bank:expense:p3', 'bank:expense:missing', 'received']) {
    link('bad', 'bank:expense:p0', bad)
    expect(get()).toBe('Danilo')
  }
  state.ledger = [
    ...state.ledger!,
    { ...paid, id: 'undo', kind: 'debt_payment_reversal', reversesId: 'p1' },
  ]
  expect(get()).toBe('Ana Pérez')
  forgetTransferSource('first', db)
  expect(get()).toBeUndefined()
  link('received', 'received')
  expect(get()).toBe('Ana Pérez')
  state.receivables[0]!.debtor = 'Andrea'
  expect(get()).toBe('Andrea')
  clearTransferMemory(db)
  expect(get()).toBeUndefined()
})

test('correction replaces history, survives undo of a later registration and can be forgotten', () => {
  const { db, link, get } = fixture()
  let revisions = 0
  const stop = subscribeTransfers(() => {
    revisions++
  })
  link('a', 'bank:expense:p0')
  correctTransfer(account, '  Sara ', db)
  expect(revisions).toBe(2)
  stop()
  forgetTransferSource('a', db)
  expect(get()).toBe('Sara')
  link('b', 'bank:expense:p2')
  expect(get()).toBe('Banco Centro')
  forgetTransferSource('b', db)
  expect(get()).toBe('Sara')
  correctTransfer(account, undefined, db)
  expect(get()).toBeUndefined()
  expect(revisions).toBe(2)
})

test('corrupt local data and store errors do not interfere with payments', () => {
  const { state, db } = fixture()
  for (const value of [
    '{',
    '{}',
    JSON.stringify([{ account, links: [null], sourceId: 'a' }, null, { account, name: 42 }]),
  ]) {
    db.getString = () => value
    expect(transferParty(state, account, db)).toBeUndefined()
  }
  db.getString = () => {
    throw Error('offline')
  }
  expect(transferParty(state, account, db)).toBeUndefined()
  expect(() => rememberTransfer({ account, sourceId: 's', links: ['received'] }, db)).not.toThrow()
})
