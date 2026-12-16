import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import type { FinancialState, LedgerEntry } from '../../types'
import { collectionLinks } from '../collectionLinks'

const day = '2026-12-15'
function receipt(id: string, amount: number, overrides: Partial<LedgerEntry> = {}): LedgerEntry {
  return {
    id,
    sourceId: 'loan1',
    kind: 'receivable_collection',
    effectiveDateISO: day,
    recordedDateISO: '2026-12-16',
    amount,
    pocketDeltas: { operating: amount },
    cashAffected: true,
    title: 'Pago',
    category: 'Por cobrar',
    ...overrides,
  }
}

function state(...ledger: LedgerEntry[]): FinancialState {
  return {
    ...createEmptyFinancialState(day),
    receivables: ['Danilo', ' DANILO ', 'Luisa'].map((debtor, index) => ({
      id: `loan${index + 1}`,
      debtor,
      title: 'Préstamo',
      amount: 420_000,
      expectedDateISO: day,
      includedInProjection: true,
      collected: true,
    })),
    ledger,
  }
}

describe('collectionLinks', () => {
  const a = receipt('a', 200_000)
  const b = receipt('b', 220_000, { sourceId: 'loan2' })
  const c = receipt('c', 420_000, { sourceRecordId: 'split:one' })

  test('a known sender distinguishes two manual collections with the same amount', () => {
    const saved = state(c, receipt('l', 420000, { sourceId: 'loan3' }))
    expect(collectionLinks(saved, 420000, day, [], { payer: ' LUISA ' })).toEqual([
      { debtor: 'Luisa', entryIds: ['l'] },
    ])
    expect(collectionLinks(saved, 420000, day, ['l'], { payer: 'Luisa' })).toEqual([])
  })

  test('matches two manual receipts by debtor and effective date, once', () => {
    const saved = state(a, receipt('other', 1000), b)
    expect(collectionLinks(saved, 420_000, day)).toEqual([
      { debtor: 'Danilo', entryIds: ['a', 'b'] },
    ])
    expect(collectionLinks(saved, 420_000, '2026-12-16')).toEqual([])
    expect(collectionLinks(saved, 420_000, day, ['a'])).toEqual([])
    expect(collectionLinks(saved, 419_999, day)).toEqual([])
  })

  test('never combines people and returns independent choices for the same total', () => {
    const luisa = receipt('l', 220_000, { sourceId: 'loan3' })
    expect(collectionLinks(state(a, luisa), 420_000, day)).toEqual([])
    expect(collectionLinks(state(b, luisa), 220_000, day)).toEqual([
      { debtor: 'DANILO', entryIds: ['b'] },
      { debtor: 'Luisa', entryIds: ['l'] },
    ])
  })

  test('handles a grouped receipt as one entry, omitting ambiguous combinations', () => {
    expect(collectionLinks(state(c), 420_000, day)).toEqual([{ debtor: 'Danilo', entryIds: ['c'] }])
    expect(collectionLinks(state(c, a, b), 420_000, day)).toEqual([])
    expect(collectionLinks(state(a, b, receipt('d', 200_000)), 420_000, day)).toEqual([])
    expect(collectionLinks(state(c, receipt('d', 420_000)), 420_000, day)).toEqual([])
  })

  test('excludes reversed, noncash, unrelated and orphaned entries', () => {
    const saved = state(
      c,
      receipt('reversal', -420_000, {
        kind: 'receivable_collection_reversal',
        reversesId: c.id,
        effectiveDateISO: '2026-12-17',
      }),
      receipt('no-cash', 420_000, { cashAffected: false }),
      receipt('other', 420_000, { kind: 'receivable_disbursement' }),
      receipt('missing', 420_000, { sourceId: 'removed' }),
    )
    expect(collectionLinks(saved, 420_000, day)).toEqual([])
    expect(collectionLinks(createEmptyFinancialState(day), 420_000, day)).toEqual([])
    expect(collectionLinks(saved, 0, day)).toEqual([])
  })
})
