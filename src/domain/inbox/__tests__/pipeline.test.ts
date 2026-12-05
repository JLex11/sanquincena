import { describe, expect, test } from 'bun:test'
import { analyzeMessage } from '../pipeline'
import type { MessageEnvelope } from '../types'

function envelope(body: string): MessageEnvelope {
  return {
    id: 'message-1',
    source: 'paste',
    body,
    receivedAtISO: '2026-12-05T12:00:00-05:00',
  }
}

describe('analyzeMessage', () => {
  test('rejects OTP', () => {
    const result = analyzeMessage(
      envelope('Tu codigo de verificacion es 123456. No lo compartas.'),
      {
        todayISO: '2026-12-05',
      },
    )
    expect(result).toEqual({ status: 'rejected', reason: 'otp', confidence: 0.95 })
  })

  test('rejects marketing', () => {
    const result = analyzeMessage(envelope('Aprovecha 20% de descuento en tu proxima compra.'), {
      todayISO: '2026-12-05',
    })
    expect(result).toEqual({ status: 'rejected', reason: 'marketing', confidence: 0.85 })
  })

  test('rejects balance-only', () => {
    const result = analyzeMessage(envelope('Tu saldo disponible es $1.234.567.'), {
      todayISO: '2026-12-05',
    })
    expect(result).toEqual({ status: 'rejected', reason: 'balance_only', confidence: 0.85 })
  })

  test('produces stable identity keys', () => {
    const result = analyzeMessage(
      envelope(
        'Bancolombia: Compraste COP3.200,00 en NOVAVENTA con tu T.Cred *1234, el 02/09/2026 a las 17:47.',
      ),
      { todayISO: '2026-12-05' },
    )

    if (result.status !== 'accepted') throw new Error('Expected accepted')
    expect(result.identity.strongKey).toBe('bancolombia:purchase:3200:1234::2026-09-02:novaventa')
    expect(result.identity.softKey).toBe('bancolombia:purchase:3200:1234::2026-09-02')
  })
})
