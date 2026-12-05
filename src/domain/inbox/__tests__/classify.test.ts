import { describe, expect, test } from 'bun:test'
import { classifyMessage } from '../classify'

describe('classifyMessage', () => {
  test('accepts a purchase even with contact and marketing tails', () => {
    const result = classifyMessage(
      'bancolombia: compraste cop3.200,00 en novaventa con tu t.cred *1234. si tienes dudas, llamanos al 018000000000. estamos cerca.',
    )

    expect(result.kind).toBe('transaction')
  })

  test('rejects OTP messages', () => {
    const result = classifyMessage('tu codigo de verificacion es 123456. no lo compartas.')
    expect(result).toEqual({ kind: 'rejected', reason: 'otp', confidence: 0.95 })
  })

  test('rejects marketing without a transaction verb', () => {
    const result = classifyMessage('aprovecha 20% de descuento en tu proxima compra.')
    expect(result).toEqual({ kind: 'rejected', reason: 'marketing', confidence: 0.85 })
  })

  test('rejects balance-only messages', () => {
    const result = classifyMessage('tu saldo disponible es $1.234.567.')
    expect(result).toEqual({ kind: 'rejected', reason: 'balance_only', confidence: 0.85 })
  })
})
