import { describe, expect, test } from 'bun:test'
import type { Pocket } from '../../types'
import { matchPocketForObservation } from '../pocketMatch'

function makePocket(overrides: Partial<Pocket> & { id: string; name: string }): Pocket {
  return {
    balance: 0,
    rateEA: 0,
    createdAtISO: '2026-01-15',
    ...overrides,
  }
}

const FROM_ACCOUNT = { accountLast4Provenance: 'account' as const }

describe('matchPocketForObservation', () => {
  test('returns undefined without observation, last4, provenance or account references', () => {
    const pockets = [
      makePocket({ id: 'pk-1', name: 'Nequi' }),
      makePocket({ id: 'pk-2', name: 'Bancolombia', accountRef: '030012345678' }),
    ]
    expect(matchPocketForObservation(pockets, undefined)).toBeUndefined()
    expect(matchPocketForObservation(pockets, {})).toBeUndefined()
    expect(matchPocketForObservation(pockets, { ...FROM_ACCOUNT })).toBeUndefined()
    expect(
      matchPocketForObservation(pockets, { accountLast4: '9999', ...FROM_ACCOUNT }),
    ).toBeUndefined()
  })

  test('never matches card endings or bare masked numbers, even when the ending collides', () => {
    const pockets = [makePocket({ id: 'pk-1', name: 'Nequi', accountRef: '3001234567' })]
    expect(
      matchPocketForObservation(pockets, {
        accountLast4: '4567',
        accountLast4Provenance: 'credit',
      }),
    ).toBeUndefined()
    expect(
      matchPocketForObservation(pockets, { accountLast4: '4567', accountLast4Provenance: 'debit' }),
    ).toBeUndefined()
    expect(
      matchPocketForObservation(pockets, {
        accountLast4: '4567',
        accountLast4Provenance: 'masked',
      }),
    ).toBeUndefined()
    // Legacy observations without provenance must not match either.
    expect(matchPocketForObservation(pockets, { accountLast4: '4567' })).toBeUndefined()
  })

  test('matches the single active pocket whose account ends in the last4', () => {
    const pockets = [
      makePocket({ id: 'pk-1', name: 'Nequi', accountRef: '3001234567' }),
      makePocket({ id: 'pk-2', name: 'Bancolombia', accountRef: '030098765432' }),
    ]
    expect(matchPocketForObservation(pockets, { accountLast4: '4567', ...FROM_ACCOUNT })?.id).toBe(
      'pk-1',
    )
    expect(matchPocketForObservation(pockets, { accountLast4: '5432', ...FROM_ACCOUNT })?.id).toBe(
      'pk-2',
    )
  })

  test('returns undefined when two active pockets share the same ending', () => {
    const pockets = [
      makePocket({ id: 'pk-1', name: 'Nequi 1', accountRef: '3001234567' }),
      makePocket({ id: 'pk-2', name: 'Nequi 2', accountRef: '3117654567' }),
    ]
    expect(
      matchPocketForObservation(pockets, { accountLast4: '4567', ...FROM_ACCOUNT }),
    ).toBeUndefined()
  })

  test('ignores archived pockets', () => {
    const pockets = [
      makePocket({ id: 'pk-1', name: 'Nequi', accountRef: '3001234567' }),
      makePocket({ id: 'pk-2', name: 'Nequi viejo', accountRef: '3007654567', archived: true }),
    ]
    expect(matchPocketForObservation(pockets, { accountLast4: '4567', ...FROM_ACCOUNT })?.id).toBe(
      'pk-1',
    )
  })
})
