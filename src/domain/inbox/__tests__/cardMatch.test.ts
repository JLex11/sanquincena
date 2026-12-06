import { describe, expect, test } from 'bun:test'
import type { Debt } from '../../types'
import { matchCreditCardForObservation } from '../cardMatch'

function makeDebt(overrides: Partial<Debt> & { id: string; name: string }): Debt {
  return {
    kind: 'credit_card',
    balance: 500_000,
    monthlyPayment: 200_000,
    annualRateEA: 0.28,
    cutoffDay: 15,
    paymentDay: 5,
    extraPayments: [],
    active: true,
    ...overrides,
  }
}

describe('matchCreditCardForObservation', () => {
  test('returns undefined when observation is undefined or no active credit cards exist', () => {
    const loan = makeDebt({ id: 'loan-1', name: 'Libre inversión', kind: 'loan' })
    const inactiveCard = makeDebt({
      id: 'card-inactive',
      name: 'Visa vieja',
      cardLast4: '1234',
      active: false,
    })

    expect(matchCreditCardForObservation([loan, inactiveCard], undefined)).toBeUndefined()
    expect(
      matchCreditCardForObservation([loan, inactiveCard], {
        accountLast4: '1234',
        cardKind: 'credit',
        type: 'purchase',
      }),
    ).toBeUndefined()
  })

  test('matches active credit card by exact cardLast4 across multiple cards', () => {
    const cardA = makeDebt({ id: 'card-a', name: 'Nu', cardLast4: '1234' })
    const cardB = makeDebt({ id: 'card-b', name: 'Bancolombia', cardLast4: '5678' })

    const matched = matchCreditCardForObservation([cardA, cardB], {
      accountLast4: '5678',
      cardKind: 'credit',
      type: 'purchase',
    })

    expect(matched?.id).toBe('card-b')
  })

  test('does not match debit card purchases even when last4 matches a credit card', () => {
    const card = makeDebt({ id: 'card-a', name: 'Nu', cardLast4: '1234' })

    const matched = matchCreditCardForObservation([card], {
      accountLast4: '1234',
      cardKind: 'debit',
      type: 'purchase',
    })

    expect(matched).toBeUndefined()
  })

  test('falls back to single active credit card when accountLast4 is missing for credit purchase or card_payment', () => {
    const card = makeDebt({ id: 'card-a', name: 'Nu' })
    const inactiveCard = makeDebt({ id: 'card-b', name: 'Vieja', active: false })
    const loan = makeDebt({ id: 'loan-1', name: 'Préstamo', kind: 'loan' })

    expect(
      matchCreditCardForObservation([card, inactiveCard, loan], {
        cardKind: 'credit',
        type: 'purchase',
      })?.id,
    ).toBe('card-a')

    expect(
      matchCreditCardForObservation([card, inactiveCard, loan], {
        type: 'card_payment',
      })?.id,
    ).toBe('card-a')
  })

  test('falls back to single active credit card when accountLast4 has no exact match on credit purchase or card_payment', () => {
    const card = makeDebt({ id: 'card-a', name: 'Nu' })

    expect(
      matchCreditCardForObservation([card], {
        accountLast4: '9999',
        cardKind: 'credit',
        type: 'purchase',
      })?.id,
    ).toBe('card-a')

    expect(
      matchCreditCardForObservation([card], {
        accountLast4: '9999',
        type: 'card_payment',
      })?.id,
    ).toBe('card-a')
  })

  test('never guesses ambiguously when multiple active credit cards exist and last4 does not match', () => {
    const cardA = makeDebt({ id: 'card-a', name: 'Nu', cardLast4: '1234' })
    const cardB = makeDebt({ id: 'card-b', name: 'Bancolombia', cardLast4: '5678' })

    expect(
      matchCreditCardForObservation([cardA, cardB], {
        cardKind: 'credit',
        type: 'purchase',
      }),
    ).toBeUndefined()

    expect(
      matchCreditCardForObservation([cardA, cardB], {
        accountLast4: '9999',
        type: 'card_payment',
      }),
    ).toBeUndefined()
  })

  test('returns undefined when two active credit cards share the same cardLast4', () => {
    const cardA = makeDebt({ id: 'card-a', name: 'Nu 1', cardLast4: '1234' })
    const cardB = makeDebt({ id: 'card-b', name: 'Nu 2', cardLast4: '1234' })

    expect(
      matchCreditCardForObservation([cardA, cardB], {
        accountLast4: '1234',
        cardKind: 'credit',
        type: 'purchase',
      }),
    ).toBeUndefined()
  })

  test('does not match non-credit purchases without matching accountLast4 even with one active card', () => {
    const card = makeDebt({ id: 'card-a', name: 'Nu', cardLast4: '1234' })

    expect(
      matchCreditCardForObservation([card], {
        type: 'purchase',
      }),
    ).toBeUndefined()
  })
})
