import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { setOccurrencePaid } from '../../occurrencePayment'
import { ruleOccurrenceEventFor } from '../../ruleOccurrence'
import type { FinancialState, LedgerEntry } from '../../types'
import { inboxPromptEligibility, resolveInboxAction } from '../actionable'
import type { InboxItem } from '../inboxItem'
import { findInboxLedgerDuplicate } from '../ledgerDuplicate'
import type { TransactionObservation } from '../types'

const date = '2026-12-05'
const observation: TransactionObservation = {
  issuerId: 'bancolombia',
  type: 'purchase',
  direction: 'expense',
  amount: 45000,
  currency: 'COP',
  occurredAtISO: date,
  dateSource: 'message',
  merchant: 'Éxito',
  isInstallment: false,
  confidence: 0.9,
  evidence: { amount: { start: 0, end: 5 } },
  warnings: [],
}
const entry: LedgerEntry = {
  id: 'le-1',
  kind: 'rule_payment',
  effectiveDateISO: date,
  recordedDateISO: date,
  amount: -45000,
  pocketDeltas: { operating: -45000 },
  cashAffected: true,
  title: 'Exito',
  category: 'Mercado',
}
function stateWith(...ledger: LedgerEntry[]): FinancialState {
  const state = createEmptyFinancialState(date)
  state.pockets[0]!.accountRef = '3001234567'
  state.pockets.push({
    id: 'other',
    name: 'Otro',
    balance: 0,
    rateEA: 0,
    createdAtISO: date,
    accountRef: '3009876543',
  })
  state.ledger = ledger
  return state
}
function item(): InboxItem {
  return {
    id: 'i',
    createdAtISO: `${date}T12:00:00Z`,
    source: 'notification',
    rawPreview: 'Exito',
    status: 'pending',
    result: {
      status: 'accepted',
      observation,
      confidence: 0.9,
      identity: { strongKey: 's', softKey: 'w' },
      draft: {
        kind: 'expense',
        title: 'Exito',
        amount: 45000,
        frequency: 'once',
        startDateISO: date,
        category: 'Mercado',
        pocketId: 'operating',
        provenance: {},
        ambiguousAmount: false,
      },
    },
  }
}

describe('manual ledger duplicates', () => {
  test('real manual payment suppresses the prompt without moving money', () => {
    let state = stateWith()
    state.pockets[0]!.balance = 100000
    state.rules = [
      {
        id: 'manual',
        title: 'Exito',
        kind: 'expense',
        amount: 45000,
        frequency: 'once',
        startDateISO: date,
        pocketId: 'operating',
        category: 'Mercado',
        active: true,
      },
    ]
    const key = `manual:${date}`
    state = setOccurrencePaid(state, key, true, ruleOccurrenceEventFor(state, key)!, true, date)
    const message = item()
    const view = resolveInboxAction(message, {
      capture: { state, todayISO: date },
      debts: state.debts,
      pockets: state.pockets,
      anchorDateISO: date,
    })
    expect(findInboxLedgerDuplicate(state, observation)?.kind).toBe('rule_payment')
    expect(inboxPromptEligibility(message, view)).toEqual({
      eligible: false,
      reason: 'possible-ledger-duplicate',
    })
    expect(state.pockets[0]!.balance).toBe(55000)
    expect(state.ledger).toHaveLength(1)
  })

  test('requires exact signed amount, supported kind and a real close date', () => {
    for (const candidate of [
      { ...entry, amount: 45000 },
      { ...entry, amount: -45001 },
      { ...entry, kind: 'balance_adjustment' as const },
      { ...entry, estimatedDate: true },
      { ...entry, effectiveDateISO: '2026-12-07' },
      { ...entry, effectiveDateISO: '2026-02-31' },
    ])
      expect(findInboxLedgerDuplicate(stateWith(candidate), observation)).toBeUndefined()
    expect(
      findInboxLedgerDuplicate(stateWith({ ...entry, effectiveDateISO: '2026-12-04' }), observation)
        ?.id,
    ).toBe('le-1')
    expect(
      findInboxLedgerDuplicate(stateWith(entry), { ...observation, occurredAtISO: '2026-02-31' }),
    ).toBeUndefined()
    expect(
      findInboxLedgerDuplicate(stateWith(entry), { ...observation, direction: 'income' }),
    ).toBeUndefined()
  })

  test('requires a matching counterparty and ignores ambiguous or unrelated accounts', () => {
    expect(
      findInboxLedgerDuplicate(stateWith(entry), { ...observation, merchant: 'Otro' }),
    ).toBeUndefined()
    expect(
      findInboxLedgerDuplicate(stateWith(entry), { ...observation, merchant: undefined }),
    ).toBeUndefined()
    expect(
      findInboxLedgerDuplicate(stateWith(entry), { ...observation, merchant: 'Compra' }),
    ).toBeUndefined()
    const own = { ...observation, accountLast4: '6543', accountLast4Provenance: 'account' as const }
    expect(findInboxLedgerDuplicate(stateWith(entry), own)).toBeUndefined()
    // Card endings do not identify the pocket.
    expect(
      findInboxLedgerDuplicate(stateWith(entry), { ...own, accountLast4Provenance: 'debit' })?.id,
    ).toBe('le-1')
    expect(
      findInboxLedgerDuplicate(stateWith({ ...entry, title: 'D1' }), {
        ...observation,
        merchant: 'D1',
      })?.id,
    ).toBe('le-1')
  })

  test('reversed entries are ignored and a later replacement remains visible', () => {
    const reversal: LedgerEntry = {
      ...entry,
      id: 'le-2',
      kind: 'rule_payment_reversal',
      amount: 45000,
      reversesId: entry.id,
    }
    expect(findInboxLedgerDuplicate(stateWith(entry, reversal), observation)).toBeUndefined()
    expect(
      findInboxLedgerDuplicate(stateWith(entry, reversal, { ...entry, id: 'le-3' }), observation)
        ?.id,
    ).toBe('le-3')
  })
})
