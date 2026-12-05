import { describe, expect, test } from 'bun:test'
import { extractAccounts } from '../accounts'
import { type AmountSelection, findAmountTokens, parseCopAmount, selectAmount } from '../amounts'
import { extractBalance } from '../balance'
import { extractMessageDate } from '../dates'
import { foldMessage } from '../fold'
import { findPhoneMasks } from '../phones'
import { extractReference } from '../reference'

function selectFrom(text: string): AmountSelection | null {
  const folded = foldMessage(text)
  const dates = extractMessageDate(folded, '2026-12-05')
  const accounts = extractAccounts(folded)
  const balance = extractBalance(folded)
  const reference = extractReference(folded)
  const masks = [
    ...dates.masks,
    ...accounts.masks,
    ...balance.masks,
    ...reference.masks,
    ...findPhoneMasks(folded),
  ]
  return selectAmount(findAmountTokens(folded, masks), folded)
}

describe('parseCopAmount', () => {
  test('handles Colombian and US separator conventions', () => {
    const cases: Array<[string, number]> = [
      ['COP3.200,00', 3_200],
      ['COP57.070,00', 57_070],
      ['$2,150,000.00', 2_150_000],
      ['$30,000', 30_000],
      ['$30,000.00', 30_000],
      ['$1.750.000,00', 1_750_000],
      ['$1,750', 1_750],
      ['$1.75', 2],
      ['$50', 50],
    ]

    for (const [raw, expected] of cases) {
      expect(parseCopAmount(raw)).toBe(expected)
    }
  })

  test('rejects empty or non-positive values', () => {
    expect(parseCopAmount('')).toBeNull()
    expect(parseCopAmount('$0')).toBeNull()
    expect(parseCopAmount('hola')).toBeNull()
  })
})

describe('selectAmount', () => {
  test('never chooses the balance or a phone number', () => {
    const selection = selectFrom(
      'Bancolombia: Compraste COP3.200,00 en NOVAVENTA. Saldo: $1.234.567. Dudas: 018000000000.',
    )

    expect(selection?.token.value).toBe(3_200)
  })

  test('ignores a number that belongs to the merchant name', () => {
    const selection = selectFrom(
      'Bancolombia: Compraste COP57.070,00 en TEXACO 80 con tu T.Cred *1234, el 03/09/2026 a las 14:27.',
    )

    expect(selection?.token.value).toBe(57_070)
  })

  test('parses the US-style salary amount', () => {
    const selection = selectFrom(
      'Bancolombia: Recibiste un pago de Nomina de EMPRESA SA por $2,150,000.00 el 05/09/2026 a las 09:49.',
    )

    expect(selection?.token.value).toBe(2_150_000)
  })

  test('ignores account numbers in a transfer', () => {
    const selection = selectFrom(
      'Bancolombia: Transferiste $30,000.00 desde tu cuenta *5678 a la cuenta *9876543210 el 10/09/26 a las 17:38.',
    )

    expect(selection?.token.value).toBe(30_000)
  })
})
