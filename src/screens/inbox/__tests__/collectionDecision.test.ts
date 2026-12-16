import { expect, test } from 'bun:test'
import { suggestSplit } from '../../../domain/collectionSplit'
import type { TransactionObservation } from '../../../domain/inbox/types'
import { collectionDecision } from '../collectionDecision'

const date = '2026-12-14'
const rows = [200000, 220000].map((amount, i) => ({
  id: String(i),
  title: i ? 'Viaje' : 'Cena',
  debtor: 'Danilo',
  amount,
  expectedDateISO: date,
  collected: false,
  includedInProjection: true,
}))
const obs: TransactionObservation = {
  issuerId: 'nequi',
  type: 'transfer_in',
  direction: 'income',
  amount: 420000,
  currency: 'COP',
  occurredAtISO: date,
  dateSource: 'message',
  isInstallment: false,
  confidence: 1,
  evidence: { amount: { start: 0, end: 6 } },
  warnings: [],
}

test('a learned account never suggests an unrelated debtor by amount or part of a name', () => {
  const known = collectionDecision(rows, obs, 420000, date, true, 'm', undefined, 'Danilo')
  expect(known.suggestedDebtorKey).toBe('danilo')
  const changed = collectionDecision(
    rows,
    obs,
    420000,
    date,
    true,
    'm',
    { scope: known.scope, key: 'danilo' },
    'Danilo Gómez',
  )
  expect(changed.suggestedDebtorKey).toBeUndefined()
  expect(changed.current).toBeUndefined()
})

test('a combined amount asks for a decision before applying a split or independent income', () => {
  const { scope, needsChoice, suggestedDebtorKey, current } = collectionDecision(
    rows,
    obs,
    obs.amount,
    date,
    true,
    'message',
  )
  expect(needsChoice).toBe(true)
  expect(suggestedDebtorKey).toBe('danilo')
  expect(current).toBeUndefined()
  const separate = collectionDecision(rows, obs, obs.amount, date, true, 'message', { scope })
  expect(separate.needsChoice).toBe(false)
  expect(separate.current?.split).toBeUndefined()
  const split = suggestSplit(rows, obs.amount)
  const collection = collectionDecision(rows, obs, obs.amount, date, true, 'message', {
    scope,
    key: suggestedDebtorKey,
    split,
  })
  expect(collection.needsChoice).toBe(false)
  expect(collection.current?.split?.allocations.map((part) => part.amount)).toEqual([
    200000, 220000,
  ])
})

test('changing date, source, payer or amount cannot reuse the previous decision', () => {
  const { scope } = collectionDecision(rows, obs, obs.amount, date, true, 'message')
  for (const decision of [
    collectionDecision(rows, obs, obs.amount, '2026-12-13', true, 'message', { scope }),
    collectionDecision(rows, obs, obs.amount, date, true, 'new', { scope }),
    collectionDecision(rows, { ...obs, payer: 'Danilo' }, obs.amount, date, true, 'message', {
      scope,
    }),
    collectionDecision(rows, obs, 200000, date, true, 'message', { scope }),
  ])
    expect(decision.needsChoice).toBe(true)
  expect(
    collectionDecision(rows, obs, obs.amount, date, false, 'message', { scope }).needsChoice,
  ).toBe(false)
  expect(collectionDecision(rows, obs, 1000, date, true, 'message').needsChoice).toBe(false)
})
