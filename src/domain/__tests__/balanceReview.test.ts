import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { balanceReview } from '../balanceReview'
import type { InboxItem } from '../inbox/inboxItem'
import { draftFor } from '../inbox/interpret'
import type { TransactionObservation } from '../inbox/types'
import { setOccurrencePaid } from '../occurrencePayment'
import { analyzeReceipt } from '../receipt/pipeline'
import { reconcileRealBalanceToday } from '../reconciliation'
import { removeRecording } from '../recordedEdit'
import { ruleOccurrenceEventFor } from '../ruleOccurrence'
import type { FinancialState } from '../types'

const today = '2026-12-16'
const empty = () => createEmptyFinancialState('2026-11-01')
function buy(
  state: FinancialState,
  id: string,
  title = 'Taxi',
  date = today,
  pocketId = 'operating',
) {
  const key = `${id}:${date}`
  const next: FinancialState = {
    ...state,
    rules: [
      ...state.rules,
      {
        id,
        kind: 'expense',
        category: 'Transporte',
        title,
        amount: 55000,
        frequency: 'once',
        startDateISO: date,
        active: true,
        pocketId,
      },
    ],
  }
  return setOccurrencePaid(next, key, true, ruleOccurrenceEventFor(next, key)!, true, date)
}
function message(overrides: Partial<TransactionObservation> = {}, id = 'message'): InboxItem {
  const observation: TransactionObservation = {
    issuerId: 'nequi',
    type: 'purchase',
    direction: 'expense',
    currency: 'COP',
    amount: 55000,
    merchant: 'D1',
    occurredAtISO: today,
    dateSource: 'message',
    isInstallment: false,
    confidence: 1,
    evidence: { amount: { start: 0, end: 6 } },
    warnings: [],
    ...overrides,
  }
  return {
    id,
    status: 'pending',
    source: 'notification',
    rawPreview: 'Compra',
    createdAtISO: today,
    result: {
      status: 'accepted',
      observation,
      draft: draftFor(observation),
      identity: { strongKey: id, softKey: id },
      confidence: 1,
    },
  }
}
function receipt() {
  const analysis = analyzeReceipt({
    text: 'ALMACENES EXITO S.A.\nNIT 890.900.608-9\nFecha 16/12/2026\nTOTAL $55.000\nEFECTIVO',
    todayISO: today,
    receivedAtISO: `${today}T14:00:00Z`,
  })
  if (analysis.status !== 'accepted') throw new Error('Expected a complete receipt')
  return { id: 'scan', contentHash: 'scan-hash', status: 'review', analysis }
}

test('a pending receipt opens as a possible explanation only for its exact signed cash impact', () => {
  const item = receipt()
  const state = empty()
  state.pockets[1]!.accountRef = '3001234567'
  item.analysis.observation.accountLast4 = '4567'
  const before = JSON.stringify(state)
  expect(balanceReview(state, [], 'remunerated', -55000, today, [item])).toEqual([
    {
      kind: 'receipt',
      title: item.analysis.draft.title,
      dateISO: today,
      amount: 55000,
      itemId: 'scan',
    },
  ])
  expect(balanceReview(state, [], 'operating', -55000, today, [item])).toEqual([])
  expect(balanceReview(state, [], 'remunerated', -54999, today, [item])).toEqual([])
  expect(balanceReview(state, [], 'remunerated', 55000, today, [item])).toEqual([])
  expect(JSON.stringify(state)).toBe(before)
  state.pockets[0]!.accountRef = '999994567'
  expect(balanceReview(state, [], 'operating', -55000, today, [item])).toEqual([])
  expect(balanceReview(state, [], 'remunerated', -55000, today, [item])).toEqual([])
})

test('receipt suggestions follow the review defaults for expense history and income', () => {
  const item = receipt()
  const title = item.analysis.draft.title
  const first = buy(empty(), 'a', title, '2026-12-10', 'remunerated')
  const state = buy(first, 'b', title, '2026-12-12', 'remunerated')
  expect(balanceReview(state, [], 'remunerated', -55000, today, [item])[0]?.kind).toBe('receipt')
  expect(balanceReview(state, [], 'operating', -55000, today, [item])).toEqual([])
  item.analysis.observation.kind = 'income'
  item.analysis.observation.direction = 'income'
  item.analysis.draft.kind = 'income'
  expect(balanceReview(state, [], 'operating', 55000, today, [item])[0]?.kind).toBe('receipt')
})

test('exclude resolved, ambiguous, noncash, duplicate and already reconciled receipts', () => {
  const item = receipt()
  const card = receipt()
  card.analysis.observation.paymentMethod = 'Tarjeta crédito'
  const uncertain = receipt()
  uncertain.analysis.observation.dateSource = 'received'
  const foreign = receipt()
  foreign.analysis.observation.currency = 'USD'
  const unresolved = receipt()
  unresolved.analysis.observation.accountLast4 = '1111'
  const ambiguous = receipt()
  ambiguous.analysis.observation.warnings = ['date_ambiguous']
  const damaged = JSON.parse('{"id":"broken","status":"review","analysis":{"status":"accepted"}}')
  expect(
    balanceReview(empty(), [], 'operating', -55000, today, [
      damaged,
      card,
      uncertain,
      foreign,
      unresolved,
      ambiguous,
      { ...item, status: 'ignored' },
      { ...item, status: 'registered' },
      { ...item, duplicateOf: { kind: 'inbox', id: 'm' } },
      { ...item, analysis: { ...item.analysis, status: 'review', reason: 'total_ambiguous' } },
    ]),
  ).toEqual([])
  const adjusted = reconcileRealBalanceToday(
    empty(),
    { pocketBalances: { operating: -55000 } },
    today,
  )
  for (const state of [adjusted, buy(empty(), 'a'), createEmptyFinancialState('2026-12-17')]) {
    expect(balanceReview(state, [], 'operating', -55000, '2026-12-17', [item])).toEqual([])
  }
  expect(balanceReview(empty(), [], 'operating', -55000, '2027-01-15', [item])).toEqual([])
  expect(balanceReview(empty(), [], 'operating', -55000, '2026-12-15', [item])).toEqual([])
})

test('a matching bank message is not also listed as an independent pending receipt', () => {
  const item = receipt()
  const inbox = message({ merchant: item.analysis.observation.merchant })
  expect(
    balanceReview(empty(), [inbox], 'operating', -55000, today, [item]).map((x) => x.kind),
  ).toEqual(['inbox'])
})

test('only a matching editable second charge can explain a higher actual balance', () => {
  const first = buy(empty(), 'a')
  for (const state of [
    first,
    buy(first, 'b', 'Bus'),
    buy(first, 'b', 'Taxi', '2026-12-15'),
    buy(first, 'b', 'Taxi', today, 'remunerated'),
  ]) {
    expect(balanceReview(state, [], 'operating', 55000, today)).toEqual([])
  }
  const two = buy(first, 'b', 'TAXI')
  expect(balanceReview(two, [], 'operating', 55000, today)).toEqual([
    {
      kind: 'duplicate',
      dateISO: today,
      title: 'TAXI',
      amount: 55000,
      occurrenceKey: `b:${today}`,
    },
  ])
  expect(removeRecording(two, `b:${today}`, today).pockets).toEqual(first.pockets)
  expect(balanceReview(two, [], 'operating', -55000, today)).toEqual([])
  expect(balanceReview(two, [], 'operating', 55000, '2027-01-15')).toEqual([])
  const reversed = setOccurrencePaid(two, `b:${today}`, false, undefined, true, today)
  expect(balanceReview(reversed, [], 'operating', 55000, today)).toEqual([])
  const reconciled = reconcileRealBalanceToday(
    two,
    { pocketBalances: { operating: 325000 } },
    today,
  )
  expect(balanceReview(reconciled, [], 'operating', 55000, today)).toEqual([])
})
test('unrecorded purchases must affect the selected account by the exact amount', () => {
  const state = empty()
  state.pockets[1]!.accountRef = '3001234567'
  const account = message({ accountLast4Provenance: 'account', accountLast4: '4567' })
  expect(balanceReview(state, [account], 'remunerated', -55000, today)).toEqual([
    { kind: 'inbox', itemId: 'message', dateISO: today, amount: 55000, title: 'D1' },
  ])
  expect(balanceReview(state, [account], 'operating', -55000, today)).toEqual([])
  expect(balanceReview(state, [account], 'remunerated', 55000, today)).toEqual([])
  expect(balanceReview(state, [account], 'remunerated', -50000, today)).toEqual([])
  expect(
    balanceReview(
      buy(state, 'a', 'D1', today, 'remunerated'),
      [account],
      'remunerated',
      -55000,
      today,
    ),
  ).toEqual([])
})
test('ignore ambiguous, resolved, stale and noncash items and limit results to three', () => {
  const items: InboxItem[] = [
    { ...message(), status: 'ignored' },
    { ...message(), duplicateOf: { kind: 'receipt' } },
    message({ warnings: ['amount_ambiguous'] }),
    message({ cardKind: 'credit' }),
    message({ type: 'refund' }),
    message({ occurredAtISO: '2026-11-16' }),
    message({ occurredAtISO: '2026-12-17' }),
    message({ accountLast4Provenance: 'account', accountLast4: '1111' }),
  ]
  expect(balanceReview(empty(), items, 'operating', -55000, today)).toEqual([])
  const recent = ['12', '13', '14', '15'].map((day) =>
    message({ occurredAtISO: `2026-12-${day}` }, day),
  )
  expect(balanceReview(empty(), recent, 'operating', -55000, today).map((x) => x.dateISO)).toEqual([
    '2026-12-15',
    '2026-12-14',
    '2026-12-13',
  ])
})
