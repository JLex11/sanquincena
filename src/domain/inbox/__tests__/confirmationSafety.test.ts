import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import type { FinancialState, LedgerEntry } from '../../types'
import { inboxPromptEligibility, resolveInboxAction } from '../actionable'
import {
  hideReversedLedgerMarker,
  inboxConfirmationChanged,
  inboxUndoRequiresRefresh,
  ledgerDuplicateRequiresReview,
  sameQuickPromptPlan,
} from '../confirmationSafety'
import type { InboxItem } from '../inboxItem'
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
  merchant: 'Exito',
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
const initial = () => createEmptyFinancialState('2026-12-01')
function item(id = 'ledger:le-1'): InboxItem {
  return {
    id: 'inbox',
    createdAtISO: `${date}T12:00:00Z`,
    source: 'notification',
    rawPreview: 'Exito',
    status: 'pending',
    duplicateOf: { kind: 'movement', id },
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
const reversal: LedgerEntry = {
  ...entry,
  id: 'le-2',
  kind: 'rule_payment_reversal',
  amount: 45000,
  reversesId: entry.id,
}

describe('stale confirmation safety', () => {
  test('undo must retry after any newer financial snapshot, not use an old closure', () => {
    const shown = initial()
    expect(inboxUndoRequiresRefresh(shown, shown)).toBe(false)
    expect(
      inboxUndoRequiresRefresh(shown, { ...shown, lastReconciledAt: '2026-12-05T14:00:00Z' }),
    ).toBe(true)
    expect(inboxUndoRequiresRefresh(shown, { ...shown, ledger: [] })).toBe(true)
  })
  test('requires review after reconciliation but preserves no-cash and existing-link choices', () => {
    const displayed = initial()
    const current = {
      ...displayed,
      anchorDateISO: '2026-12-06',
      lastReconciledAt: '2026-12-06T10:00:00Z',
    }
    const base = { displayed, current, observation, todayISO: date }
    expect(inboxConfirmationChanged({ ...base, affectsCash: true })).toBe(true)
    expect(inboxConfirmationChanged({ ...base, affectsCash: false })).toBe(false)
    expect(inboxConfirmationChanged({ ...base, linkedCollection: true })).toBe(false)
    expect(inboxConfirmationChanged({ ...base })).toBe(true)
    // After another render the explicit choice can be confirmed without being overwritten.
    expect(inboxConfirmationChanged({ ...base, displayed: current, affectsCash: true })).toBe(false)
  })

  test('detects same-day reconciliation, but ignores unrelated state updates', () => {
    const displayed = initial()
    const base = { displayed, observation, todayISO: date, affectsCash: true }
    expect(
      inboxConfirmationChanged({
        ...base,
        current: { ...displayed, lastReconciledAt: '2026-12-05T13:00:00Z' },
      }),
    ).toBe(true)
    expect(
      inboxConfirmationChanged({ ...base, current: { ...displayed, rules: [...displayed.rules] } }),
    ).toBe(false)
  })

  test('detects changed inferred pocket but preserves a user-selected pocket and reviewed draft', () => {
    const displayed = initial()
    displayed.pockets.push({ id: 'other', name: 'Otra', balance: 0, rateEA: 0, createdAtISO: date })
    const current = {
      ...displayed,
      pockets: displayed.pockets.map((p) =>
        p.id === 'other' ? { ...p, accountRef: '3001234567' } : p,
      ),
    }
    const obs = { ...observation, accountLast4: '4567', accountLast4Provenance: 'account' as const }
    const result = item().result
    if (result.status !== 'accepted') throw new Error('fixture')
    const base = {
      displayed,
      current,
      observation: obs,
      draft: result.draft,
      todayISO: date,
      affectsCash: true,
    }
    expect(inboxConfirmationChanged(base)).toBe(true)
    expect(inboxConfirmationChanged({ ...base, pocketId: 'operating' })).toBe(false)
    expect(inboxConfirmationChanged({ ...base, reviewedDraft: true })).toBe(false)
  })

  test('quick plans cannot silently change cash, pocket or card', () => {
    const shown = { affectsCash: true, pocketId: 'operating' }
    expect(sameQuickPromptPlan(shown, { ...shown })).toBe(true)
    expect(sameQuickPromptPlan(shown, { ...shown, affectsCash: false })).toBe(false)
    expect(sameQuickPromptPlan(shown, { ...shown, pocketId: 'other' })).toBe(false)
    expect(
      sameQuickPromptPlan(
        { affectsCash: false, cardPurchase: { debtId: 'a', installmentsTotal: 2 } },
        { affectsCash: false, cardPurchase: { debtId: 'a', installmentsTotal: 3 } },
      ),
    ).toBe(false)
  })

  test('only existing bank links bypass the manual ledger review', () => {
    for (const kind of [undefined, 'scheduled', 'debt', 'refund', 'transfer']) {
      expect(ledgerDuplicateRequiresReview(entry, false, kind)).toBe(true)
    }
    expect(ledgerDuplicateRequiresReview(entry, false, 'existing')).toBe(false)
    expect(ledgerDuplicateRequiresReview(entry, true, 'scheduled')).toBe(false)
    expect(ledgerDuplicateRequiresReview(undefined, false, 'scheduled')).toBe(false)
  })
})

describe('reversed saved duplicate marker', () => {
  test('hides a proven reversed ledger marker without mutating saved data', () => {
    const saved = item()
    const state = { ...initial(), ledger: [entry, reversal] }
    expect(hideReversedLedgerMarker(saved, state).duplicateOf).toBeUndefined()
    expect(saved.duplicateOf?.id).toBe('ledger:le-1')
    expect(hideReversedLedgerMarker(item('le-1'), state).duplicateOf).toBeUndefined()
    const viewItem = hideReversedLedgerMarker(saved, state)
    const view = resolveInboxAction(viewItem, {
      capture: { state, todayISO: date },
      debts: state.debts,
      pockets: state.pockets,
      anchorDateISO: state.anchorDateISO,
    })
    expect(inboxPromptEligibility(viewItem, view).eligible).toBe(true)
  })

  test('keeps unknown, live, unrelated and replaced markers conservatively', () => {
    const live = { ...initial(), ledger: [entry] }
    expect(hideReversedLedgerMarker(item(), live).duplicateOf).toBeDefined()
    expect(
      hideReversedLedgerMarker(item('not-ledger'), { ...live, ledger: [] }).duplicateOf,
    ).toBeDefined()
    const unrelated: FinancialState = { ...live, ledger: [{ ...entry, title: 'Otro' }, reversal] }
    expect(hideReversedLedgerMarker(item('le-1'), unrelated).duplicateOf).toBeDefined()
    const replaced = { ...live, ledger: [entry, reversal, { ...entry, id: 'le-3' }] }
    expect(hideReversedLedgerMarker(item(), replaced).duplicateOf).toBeDefined()
  })
})
