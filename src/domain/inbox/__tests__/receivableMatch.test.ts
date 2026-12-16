import { describe, expect, test } from 'bun:test'
import type { Receivable } from '../../types'
import {
  bestDebtorMatch,
  bestReceivableMatch,
  matchReceivablesForObservation,
} from '../receivableMatch'
import type { TransactionObservation } from '../types'

function makeReceivable(overrides: Partial<Receivable> & { id: string }): Receivable {
  return {
    debtor: 'Juan Pérez',
    title: 'Préstamo',
    amount: 200_000,
    expectedDateISO: '2026-12-15',
    includedInProjection: true,
    collected: false,
    ...overrides,
  }
}

function makeObs(overrides: Partial<TransactionObservation> = {}): TransactionObservation {
  return {
    issuerId: 'nequi',
    type: 'transfer_in',
    direction: 'income',
    amount: 100_000,
    currency: 'COP',
    occurredAtISO: '2026-12-14',
    dateSource: 'message',
    payer: 'JUAN PEREZ',
    isInstallment: false,
    confidence: 0.9,
    evidence: { amount: { start: 0, end: 10 } },
    warnings: [],
    ...overrides,
  }
}

test('matches a unique total and prioritizes debtor identity over amount', () => {
  const rows = [
    makeReceivable({ id: 'a', debtor: 'Danilo', amount: 250_000, contactPhone: '3005559876' }),
    makeReceivable({ id: 'b', debtor: ' DANILO ', amount: 170_000 }),
  ]
  const others = [...rows, makeReceivable({ id: 'c', amount: 420_000 })]
  const obs = makeObs({ amount: 420_000, payer: undefined })
  expect(bestDebtorMatch(rows, obs)).toBe('danilo')
  expect(bestDebtorMatch(others, obs)).toBeUndefined()
  expect(bestDebtorMatch(others, { ...obs, payer: 'DANILO' })).toBe('danilo')
  expect(bestDebtorMatch(others, { ...obs, counterpartyAccount: '9876' })).toBe('danilo')
  expect(
    bestDebtorMatch(others, { ...obs, payer: 'Juan Pérez', counterpartyAccount: '9876' }),
  ).toBeUndefined()
  expect(bestDebtorMatch(rows, { ...obs, direction: 'expense' })).toBeUndefined()
})

describe('matchReceivablesForObservation', () => {
  test('strongly matches a pending receivable by accent-insensitive debtor name and partial amount', () => {
    const rec = makeReceivable({ id: 'r1' })
    const match = bestReceivableMatch([rec], makeObs({ amount: 80_000, payer: 'JUAN PEREZ' }))
    expect(match?.receivable.id).toBe('r1')
    expect(match?.strength).toBe('strong')
    expect(match?.reason).toBe('person')
    expect(match?.remainingAmount).toBe(200_000)
  })

  test('strongly matches by contact phone last4', () => {
    const rec = makeReceivable({
      id: 'r1',
      debtor: 'Hermano',
      contactPhone: '+57 300 555 9876',
    })
    const match = bestReceivableMatch(
      [rec],
      makeObs({
        payer: undefined,
        merchant: undefined,
        counterpartyAccount: '9876',
        amount: 50_000,
      }),
    )
    expect(match?.receivable.id).toBe('r1')
    expect(match?.strength).toBe('strong')
    expect(match?.reason).toBe('phone')
  })

  test('strongly matches a unique exact remaining amount on transfer_in', () => {
    const rec = makeReceivable({
      id: 'r1',
      debtor: 'Ana Gómez',
      amount: 200_000,
      collections: [
        { id: 'c1', dateISO: '2026-12-01', amount: 80_000, pocketId: 'nequi', cashAffected: true },
      ],
    })
    const match = bestReceivableMatch(
      [rec],
      makeObs({ payer: undefined, merchant: undefined, amount: 120_000 }),
    )
    expect(match?.receivable.id).toBe('r1')
    expect(match?.strength).toBe('strong')
    expect(match?.reason).toBe('exact_amount')
    expect(match?.remainingAmount).toBe(120_000)
  })

  test('downgrades to possible when multiple receivables share the same exact amount', () => {
    const r1 = makeReceivable({ id: 'r1', debtor: 'Ana', amount: 100_000 })
    const r2 = makeReceivable({ id: 'r2', debtor: 'Luis', amount: 100_000 })
    const matches = matchReceivablesForObservation(
      [r1, r2],
      makeObs({ payer: undefined, merchant: undefined, amount: 100_000 }),
    )
    expect(matches).toHaveLength(2)
    expect(matches[0]?.strength).toBe('possible')
  })

  test('ignores expenses and already collected receivables', () => {
    const collected = makeReceivable({ id: 'r1', collected: true })
    const pending = makeReceivable({ id: 'r2', debtor: 'Juan Pérez' })
    expect(bestReceivableMatch([collected], makeObs())).toBeUndefined()
    expect(
      bestReceivableMatch([pending], makeObs({ direction: 'expense', type: 'transfer_out' })),
    ).toBeUndefined()
  })
})
