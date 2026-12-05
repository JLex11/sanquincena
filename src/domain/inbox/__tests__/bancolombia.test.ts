import { describe, expect, test } from 'bun:test'
import { analyzeMessage } from '../pipeline'
import type { EngineResult, MessageEnvelope } from '../types'

const RECEIVED_AT = '2026-12-05T12:00:00-05:00'

function envelope(body: string): MessageEnvelope {
  return {
    id: 'message-1',
    source: 'notification',
    issuerHint: 'Bancolombia',
    title: 'Bancolombia',
    body,
    receivedAtISO: RECEIVED_AT,
  }
}

function accepted(result: EngineResult) {
  if (result.status !== 'accepted') {
    throw new Error(`Expected accepted, received ${result.status}`)
  }
  return result
}

describe('Bancolombia profile', () => {
  test('purchase with COP amount, credit card and contact phones', () => {
    const result = accepted(
      analyzeMessage(
        envelope(
          'Bancolombia: Compraste COP3.200,00 en NOVAVENTA con tu T.Cred *1234, el 02/09/2026 a las 17:47. Si tienes dudas, encuentranos aqui: 6010000000 o 018000000000. Estamos cerca.',
        ),
        { todayISO: '2026-12-05' },
      ),
    )

    expect(result.observation).toMatchObject({
      issuerId: 'bancolombia',
      type: 'purchase',
      direction: 'expense',
      amount: 3_200,
      currency: 'COP',
      occurredAtISO: '2026-09-02',
      dateSource: 'message',
      merchant: 'NOVAVENTA',
      accountLast4: '1234',
      cardKind: 'credit',
    })
    expect(result.draft).toMatchObject({
      kind: 'expense',
      title: 'NOVAVENTA',
      amount: 3_200,
      frequency: 'once',
      startDateISO: '2026-09-02',
      category: '',
      pocketId: 'operating',
    })
  })

  test('purchase with a number inside the merchant name', () => {
    const result = accepted(
      analyzeMessage(
        envelope(
          'Bancolombia: Compraste COP57.070,00 en TEXACO 80 con tu T.Cred *1234, el 03/09/2026 a las 14:27. Si tienes dudas, encuentranos aqui: 6010000000 o 018000000000. Estamos cerca.',
        ),
        { todayISO: '2026-12-05' },
      ),
    )

    expect(result.observation).toMatchObject({
      type: 'purchase',
      amount: 57_070,
      merchant: 'TEXACO 80',
      occurredAtISO: '2026-09-03',
    })
    expect(result.draft.category).toBe('Transporte')
  })

  test('income with US-style amount and payer', () => {
    const result = accepted(
      analyzeMessage(
        envelope(
          'Bancolombia: Recibiste un pago de Nomina de EMPRESA SA por $2,150,000.00 en tu cuenta de Ahorros el 05/09/2026 a las 09:49. Si tienes dudas, llamanos al 018000000000. A tu lado siempre.',
        ),
        { todayISO: '2026-12-05' },
      ),
    )

    expect(result.observation).toMatchObject({
      type: 'income',
      direction: 'income',
      amount: 2_150_000,
      concept: 'Nomina',
      payer: 'EMPRESA SA',
      occurredAtISO: '2026-09-05',
    })
    expect(result.draft).toMatchObject({
      kind: 'income',
      title: 'Nómina · EMPRESA SA',
      amount: 2_150_000,
      category: 'Ingresos',
    })
  })

  test('withdrawal with a branch location', () => {
    const result = accepted(
      analyzeMessage(
        envelope(
          'Bancolombia: Retiraste $30,000 en nuestro corresponsal BARRIO ROBLEDO LA AURORA MEDEL en MEDELLIN, el 07/09/26 a las 20:07. Si tienes dudas, hablemos: 018000000000. A tu lado siempre.',
        ),
        { todayISO: '2026-12-05' },
      ),
    )

    expect(result.observation).toMatchObject({
      type: 'withdrawal',
      direction: 'expense',
      amount: 30_000,
      location: 'BARRIO ROBLEDO LA AURORA MEDEL',
      occurredAtISO: '2026-09-07',
    })
    expect(result.draft).toMatchObject({
      kind: 'expense',
      title: 'Retiro · BARRIO ROBLEDO LA AURORA MEDEL',
      amount: 30_000,
      category: 'Efectivo',
    })
  })

  test('external transfer goes to review with source and counterparty accounts', () => {
    const result = analyzeMessage(
      envelope(
        'Bancolombia: Transferiste $30,000.00 desde tu cuenta *5678 a la cuenta *9876543210 el 10/09/26 a las 17:38. ¿Dudas? Llamanos al 018000000000. Estamos cerca.',
      ),
      { todayISO: '2026-12-05' },
    )

    if (result.status !== 'review') {
      throw new Error(`Expected review, received ${result.status}`)
    }

    expect(result.reason).toBe('external_transfer')
    expect(result.observation).toMatchObject({
      type: 'transfer_out',
      direction: 'expense',
      amount: 30_000,
      accountLast4: '5678',
      counterpartyAccount: '9876543210',
      occurredAtISO: '2026-09-10',
    })
    expect(result.draft).toMatchObject({
      kind: 'expense',
      title: 'Transferencia a cuenta *9876543210',
      amount: 30_000,
    })
  })
})
