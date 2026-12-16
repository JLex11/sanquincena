import { expect, test } from 'bun:test'
import { analyzeMessage, bankAmountOptions } from '../pipeline'

const date = '2026-12-15'
function parse(text: string) {
  const body = `Bancolombia: ${text} el 15/12/26 a las 09:38.`
  const result = analyzeMessage(
    { id: 'transfer', source: 'paste', body, receivedAtISO: '2026-12-15T12:00:00' },
    { todayISO: date },
  )
  if (result.status === 'rejected' || !result.observation) throw Error('Expected transfer')
  expect(result.observation.amount).toBe(42000)
  expect(bankAmountOptions(body, date)).toEqual([42000])
  return result.observation
}

test('incoming transfers separate the sender account from the customer and amount', () => {
  for (const body of [
    'Recibiste una transferencia por $42,000.00 desde la cuenta *9876543210 a tu cuenta *5678',
    'Recibiste $42,000.00 de la cuenta 9876543210 en tu cuenta *5678',
    'Transferencia recibida desde la cuenta 9876543210 por $42,000.00 en tu cuenta *5678',
  ]) {
    const obs = parse(body)
    expect(obs).toMatchObject({
      issuerId: 'bancolombia',
      type: 'transfer_in',
      counterpartyAccount: '9876543210',
      accountLast4: '5678',
      accountLast4Provenance: 'account',
    })
    expect(obs.payer).toBeUndefined()
  }
})

test('the name is preserved separately when sender and account are explicit', () => {
  const obs = parse(
    'Recibiste una transferencia de $42,000.00 de Danilo desde la cuenta *9876543210 a tu cuenta *5678',
  )
  expect(obs).toMatchObject({ payer: 'Danilo', counterpartyAccount: '9876543210' })
})

test('ambiguous or unlabeled account numbers are not a counterparty', () => {
  for (const body of [
    'Recibiste una transferencia por $42,000.00 desde tu cuenta *9876543210',
    'Recibiste una transferencia por $42,000.00 a la cuenta *9876543210',
    'Recibiste una transferencia por $42,000.00 •••• 9876543210',
    'Recibiste una transferencia por $42,000.00 desde la cuenta 9876543210 o desde la cuenta 1234567890',
    'Transferiste $42,000.00 a la cuenta 9876543210 o a la cuenta 1234567890',
    'Transferiste $42,000.00 desde tu cuenta 9876543210 a la cuenta 9876543210',
  ])
    expect(parse(body).counterpartyAccount).toBeUndefined()
})
