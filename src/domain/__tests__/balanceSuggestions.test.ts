import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { balanceSuggestions } from '../balanceSuggestions'
import { buildCommitments } from '../commitments'
import { setOccurrencePaid } from '../occurrencePayment'
import { totalPocketBalance } from '../pockets'
import type { TimelineEvent } from '../types'

const today = '2026-12-15'
function event(patch: Partial<TimelineEvent> = {}): TimelineEvent {
  return {
    id: 'e',
    key: `coffee:${today}`,
    source: 'rule',
    kind: 'expense',
    dateISO: today,
    scheduledDateISO: today,
    originalDateISO: today,
    pocketId: 'operating',
    amount: -20000,
    title: 'Café',
    category: 'Comida',
    paid: false,
    skipped: false,
    isException: false,
    balanceAfter: 750000,
    ...patch,
  }
}
function setup() {
  const state = createEmptyFinancialState(today)
  state.pockets.find((p) => p.id === 'operating')!.balance = 770000
  return state
}
describe('balanceSuggestions', () => {
  test('confirming an exact expense closes the difference with one payment and no adjustment', () => {
    const state = setup()
    const expense = event()
    const matches = balanceSuggestions(
      buildCommitments([expense], today),
      state.pockets,
      { operating: 750000 },
      today,
    )
    expect(matches.map((m) => m.key)).toEqual([expense.key])
    const next = setOccurrencePaid(state, matches[0]!.key, true, expense, true, today)
    expect(totalPocketBalance(next)).toBe(750000)
    expect(next.ledger).toHaveLength(1)
    expect(balanceSuggestions(matches, next.pockets, { operating: 750000 }, today)).toEqual([])
  })
  test('matches remaining amount and retains ambiguous options without choosing', () => {
    const pending = buildCommitments(
      [
        event({ amount: -90000, remainingAmount: -20000, scheduledDateISO: '2026-12-05' }),
        event({ key: 'other' }),
        event({ paid: true }),
        event({ skipped: true }),
        event({ pocketId: 'remunerated' }),
        event({ source: 'card_purchase' }),
        event({ source: 'scenario' }),
        event({ source: 'debt' }),
        event({ scheduledDateISO: '2026-11-10' }),
        event({ scheduledDateISO: '2027-01-01' }),
        event({ kind: 'income', amount: 20000 }),
      ],
      today,
      { includeSkipped: true },
    )
    expect(
      balanceSuggestions(pending, setup().pockets, { operating: 750000 }, today).map((m) => m.key),
    ).toEqual([`coffee:${today}`, 'other'])
  })
  test('can identify early salary and pending receivables but not later cycles', () => {
    const salary = event({
      key: 'salary',
      kind: 'income',
      amount: 20000,
      scheduledDateISO: '2026-12-17',
    })
    const pending = buildCommitments(
      [
        salary,
        { ...salary, key: 'next', scheduledDateISO: '2026-12-31' },
        event({
          key: 'loan',
          kind: 'income',
          source: 'receivable',
          receivableId: 'r',
          amount: 20000,
        }),
      ],
      today,
    )
    expect(
      balanceSuggestions(pending, setup().pockets, { operating: 790000 }, today).map((m) => m.key),
    ).toEqual(['salary', 'loan'])
  })
  test('both sides of a scheduled transfer must match the per-pocket differences', () => {
    const pending = buildCommitments(
      [
        event({
          kind: 'transfer',
          amount: 20000,
          source: 'transfer',
          transferId: 't',
          toPocketId: 'remunerated',
        }),
        event(),
      ],
      today,
    )
    const { pockets } = setup()
    expect(
      balanceSuggestions(pending, pockets, { operating: 750000, remunerated: 20000 }, today).map(
        (m) => m.transferId,
      ),
    ).toEqual(['t'])
    expect(
      balanceSuggestions(pending, pockets, { operating: 750000, remunerated: 10000 }, today),
    ).toEqual([])
  })
})
