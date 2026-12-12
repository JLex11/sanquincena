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
  test('separates a preapproved credit offer from a disbursement', () => {
    const options = { todayISO: '2026-12-05' }
    for (const offer of [
      'Tienes un credito preaprobado de hasta $20.000.000 con tasa especial. Solicitalo hoy!',
      'Préstamo pre-aprobado por hasta $900.000. Simula tu pago.',
    ]) {
      expect(analyzeMessage(envelope(offer), options)).toMatchObject({
        status: 'rejected',
        reason: 'marketing',
      })
    }
    expect(
      analyzeMessage(envelope('Recibiste $900.000 por desembolso de tu crédito.'), options),
    ).toMatchObject({ observation: { direction: 'income', amount: 900000 } })
  })

  test('separates promised driver bonuses from completed payouts and purchases', () => {
    const options = { todayISO: '2026-12-05' }
    for (const offer of [
      'Uber: Genera hasta $90,000 adicionales este fin de semana con Uber Moto. Conoce más en tu app. Aplican T&CS: https://example.com/oferta',
      'Completa 15 viajes y recibe $90.000 este finde.',
      'Puedes ganar $90.000 con el pago de tu próximo viaje.',
    ]) {
      expect(analyzeMessage(envelope(offer), options)).toMatchObject({
        status: 'rejected',
        reason: 'marketing',
      })
    }
    expect(analyzeMessage(envelope('Consulta $90.000 en tu app.'), options).status).toBe('rejected')
    expect(
      analyzeMessage(envelope('Si completas 15 viajes te abonamos $90.000.'), options).status,
    ).toBe('rejected')
    for (const verb of ['Te consignamos', 'Te abonamos', 'Te abonaron', 'Recibiste']) {
      const message = envelope(`Uber: ${verb} $90.000 por tus viajes de esta semana.`)
      expect(analyzeMessage(message, options)).toMatchObject({
        observation: { direction: 'income', amount: 90000 },
      })
    }
    expect(analyzeMessage(envelope('$90.000 en Uber Moto'), options)).toMatchObject({
      observation: { direction: 'expense', amount: 90000 },
    })
  })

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

  test('detects a credit-card payment as card_payment, not a purchase', () => {
    const result = analyzeMessage(envelope('Nu: Pagaste COP500.000 a tu tarjeta de credito Nu.'), {
      todayISO: '2026-12-05',
    })

    if (result.status !== 'review' || result.observation === undefined) {
      throw new Error('Expected review with an observation')
    }
    expect(result.reason).toBe('card_payment')
    expect(result.observation.type).toBe('card_payment')
  })

  test('keeps a purchase paid with a credit card as a purchase', () => {
    const result = analyzeMessage(
      envelope('Bancolombia: Pagaste COP50.000 en EXITO con tu tarjeta de credito *1234.'),
      { todayISO: '2026-12-05' },
    )

    if (result.status === 'rejected' || result.observation === undefined) {
      throw new Error('Expected an observation')
    }
    expect(result.observation.type).toBe('purchase')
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
    expect('installmentsCount' in result.observation).toBe(false)
  })

  test('extracts installmentsCount when bank message mentions cuotas', () => {
    const sixInstallments = analyzeMessage(
      envelope(
        'Bancolombia: Compraste COP300.000 en MERCADOLIBRE con tu T.Cred *1234 a 6 cuotas el 02/12/2026.',
      ),
      { todayISO: '2026-12-05' },
    )
    if (sixInstallments.status === 'rejected' || sixInstallments.observation === undefined) {
      throw new Error('Expected observation for 6 cuotas')
    }
    expect(sixInstallments.observation.isInstallment).toBe(true)
    expect(sixInstallments.observation.installmentsCount).toBe(6)

    const threeInstallments = analyzeMessage(
      envelope('Nu: Compraste COP120.000 en RAPPI con tu tarjeta de credito *4321 en 3 cuotas.'),
      { todayISO: '2026-12-05' },
    )
    if (threeInstallments.status === 'rejected' || threeInstallments.observation === undefined) {
      throw new Error('Expected observation for 3 cuotas')
    }
    expect(threeInstallments.observation.isInstallment).toBe(true)
    expect(threeInstallments.observation.installmentsCount).toBe(3)

    const oneInstallment = analyzeMessage(
      envelope('Nu: Compraste COP45.000 en EXITO con tu tarjeta de credito *4321, 1 cuota.'),
      { todayISO: '2026-12-05' },
    )
    if (oneInstallment.status === 'rejected' || oneInstallment.observation === undefined) {
      throw new Error('Expected observation for 1 cuota')
    }
    expect(oneInstallment.observation.isInstallment).toBe(true)
    expect(oneInstallment.observation.installmentsCount).toBe(1)

    const outOfRange = analyzeMessage(
      envelope('Nu: Compraste COP45.000 en EXITO con tu tarjeta de credito *4321 a 0 cuotas.'),
      { todayISO: '2026-12-05' },
    )
    if (outOfRange.status === 'rejected' || outOfRange.observation === undefined) {
      throw new Error('Expected observation for out-of-range cuotas')
    }
    expect(outOfRange.observation.installmentsCount).toBeUndefined()
  })
})
