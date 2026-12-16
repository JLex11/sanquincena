import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { resolveCandidates } from '../../chat/resolve'
import { setOccurrencePaid } from '../../occurrencePayment'
import { ruleOccurrenceEventFor } from '../../ruleOccurrence'
import { resolveInboxAction } from '../actionable'
import { captureDefaults } from '../captureDefaults'
import { draftFor } from '../interpret'
import type { TransactionObservation } from '../types'

const todayISO = '2026-12-16'
function context() {
  let state = createEmptyFinancialState('2026-12-01')
  state.pockets[0]!.accountRef = '3001234567'
  for (const date of ['2026-12-02', '2026-12-09']) {
    const key = `${date}:${date}`
    state.rules.push({
      id: date,
      kind: 'expense',
      title: 'Taxi',
      category: 'Ocio',
      amount: 30000,
      frequency: 'once',
      pocketId: 'remunerated',
      startDateISO: date,
      active: true,
    })
    state = setOccurrencePaid(state, key, true, ruleOccurrenceEventFor(state, key)!, true, date)
  }
  return { state, todayISO }
}
const obs: TransactionObservation = {
  issuerId: 'nequi',
  type: 'purchase',
  direction: 'expense',
  currency: 'COP',
  amount: 18000,
  merchant: 'TAXI',
  occurredAtISO: todayISO,
  dateSource: 'message',
  isInstallment: false,
  confidence: 1,
  evidence: { amount: { start: 0, end: 6 } },
  warnings: [],
}
const draft = draftFor(obs)
test('bank preview and prompt use the same pocket and keep the observed amount', () => {
  const capture = context()
  const view = resolveInboxAction(
    {
      id: 'test',
      createdAtISO: todayISO,
      source: 'notification',
      rawPreview: 'Taxi',
      status: 'pending',
      result: {
        status: 'accepted',
        observation: obs,
        draft,
        confidence: 1,
        identity: { strongKey: 'test', softKey: 'test' },
      },
    },
    { capture, pockets: capture.state.pockets, debts: [], anchorDateISO: '2026-12-01' },
  )
  expect(view.draft).toMatchObject({ category: 'Ocio', amount: 18000, pocketId: 'remunerated' })
  expect(view.matchedPocket?.id).toBe('remunerated')
  expect(view.plan?.pocketId).toBe('remunerated')
  expect(draft.pocketId).toBe('operating')
})
test('an account ending wins and an unknown account prevents guessing', () => {
  const { state } = context()
  for (const accountLast4 of ['4567', '3333']) {
    const result = captureDefaults(state, todayISO, draft, {
      ...obs,
      accountLast4,
      accountLast4Provenance: 'account',
    })
    expect(result.pocketId).toBe('operating')
    expect(result.category).toBe('Ocio')
    expect(result.provenance.pocket).not.toBe('history')
  }
  for (const type of ['refund', 'transfer_out', 'income'] as const)
    expect(captureDefaults(state, todayISO, draft, { ...obs, type })).toBe(draft)
  expect(captureDefaults(state, todayISO, draft, { ...obs, cardKind: 'credit' })).toBe(draft)
})
test('chat suggestions respect a stated category and pocket', () => {
  const ctx = context()
  const candidate = {
    id: 'ride',
    intent: 'create_movement' as const,
    label: 'Taxi',
    score: 1,
    missing: [],
    draft: {
      ...draft,
      category: '',
      provenance: { ...draft.provenance, category: 'default' as const },
    },
  }
  expect(resolveCandidates([candidate], ctx)[0]?.draft).toMatchObject({
    category: 'Ocio',
    pocketId: 'remunerated',
    amount: 18000,
  })
  const manual = {
    ...draft,
    category: 'Trabajo',
    provenance: { ...draft.provenance, pocket: 'explicit' as const },
  }
  expect(resolveCandidates([{ ...candidate, draft: manual }], ctx)[0]?.draft).toEqual(manual)
})
