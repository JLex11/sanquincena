import { describe, expect, it } from 'bun:test'
import { foldMessage } from '../fold'
import { detectIssuer } from '../issuers'
import { analyzeMessage } from '../pipeline'
import type { MessageEnvelope } from '../types'

function envelope(body: string, issuerHint?: string, title?: string): MessageEnvelope {
  return {
    id: 'issuer-test',
    source: 'notification',
    ...(issuerHint !== undefined ? { issuerHint } : {}),
    ...(title !== undefined ? { title } : {}),
    body,
    receivedAtISO: '2026-12-05T12:00:00-05:00',
  }
}

function issuerIdFor(body: string, hint?: string): string {
  return detectIssuer(envelope(body, hint), foldMessage(body)).id
}

describe('detectIssuer', () => {
  it('detects each supported bank by app label or body', () => {
    expect(issuerIdFor('Compraste $25.000 en EXITO.', 'Nequi')).toBe('nequi')
    expect(issuerIdFor('Nequi: Compraste $25.000 en EXITO.')).toBe('nequi')
    expect(issuerIdFor('Pagaste COP500.000 a tu tarjeta.', 'Nu')).toBe('nu')
    expect(issuerIdFor('Daviplata: Pagaste $12.500 en D1.')).toBe('daviplata')
    expect(issuerIdFor('Davivienda: Compraste $45.000 en TERPEL.')).toBe('davivienda')
    expect(issuerIdFor('Banco de Bogotá: Compraste $38.000 en CARULLA.')).toBe('bogota')
    expect(issuerIdFor('Sistecrédito: Compra aprobada por $250.000.')).toBe('sistecredito')
    expect(issuerIdFor('Compraste $10.000 en TIENDA.', 'Banco de Bogotá')).toBe('bogota')
  })

  it('keeps unknown banks on the generic profile', () => {
    expect(issuerIdFor('Banco X: Compraste $10.000 en TIENDA.')).toBe('generic')
  })

  it('does not confuse "nuevo" with Nu', () => {
    expect(issuerIdFor('Nuevo saldo disponible: $10.000.')).toBe('generic')
  })
})

describe('analyzeMessage per bank', () => {
  it('accepts clear Nequi purchases', () => {
    const result = analyzeMessage(
      envelope('Nequi: Compraste $25.000 en EXITO. Nuevo saldo: $75.000.', 'Nequi'),
    )
    expect(result.status).toBe('accepted')
    if (result.status !== 'accepted') return
    expect(result.observation.issuerId).toBe('nequi')
    expect(result.observation.type).toBe('purchase')
    expect(result.observation.amount).toBe(25_000)
  })

  it('accepts clear Daviplata purchases', () => {
    const result = analyzeMessage(
      envelope('Daviplata: Pagaste $12.500 en D1. Saldo disponible: $30.000.', 'Daviplata'),
    )
    expect(result.status).toBe('accepted')
    if (result.status !== 'accepted') return
    expect(result.observation.issuerId).toBe('daviplata')
    expect(result.observation.amount).toBe(12_500)
  })

  it('accepts Davivienda card purchases with last4 and date', () => {
    const result = analyzeMessage(
      envelope(
        'Davivienda: Compraste COP$45.000 en TERPEL con tu T.Cred *1234 el 03/12/2026 a las 10:15.',
        'Davivienda',
      ),
    )
    expect(result.status).toBe('accepted')
    if (result.status !== 'accepted') return
    expect(result.observation.issuerId).toBe('davivienda')
    expect(result.observation.amount).toBe(45_000)
    expect(result.observation.accountLast4).toBe('1234')
    expect(result.observation.cardKind).toBe('credit')
  })

  it('accepts Banco de Bogotá card purchases', () => {
    const result = analyzeMessage(
      envelope(
        'Banco de Bogotá: Compraste $38.000 en CARULLA con tu tarjeta *4321 el 02/12/2026.',
        'Banco de Bogotá',
      ),
    )
    expect(result.status).toBe('accepted')
    if (result.status !== 'accepted') return
    expect(result.observation.issuerId).toBe('bogota')
    expect(result.observation.amount).toBe(38_000)
  })

  it('accepts a Sistecrédito purchase when the total is explicit', () => {
    const result = analyzeMessage(
      envelope(
        'Sistecrédito: Compra aprobada por $250.000 en ALMACENES EXITO a 6 cuotas.',
        'Sistecrédito',
      ),
    )
    expect(result.status).toBe('accepted')
    if (result.status !== 'accepted') return
    expect(result.observation.issuerId).toBe('sistecredito')
    expect(result.observation.amount).toBe(250_000)
    expect(result.observation.installmentsCount).toBe(6)
  })

  it('keeps a Sistecrédito installment amount for review instead of guessing the total', () => {
    const result = analyzeMessage(
      envelope(
        'Sistecrédito: Compra aprobada en ALMACENES EXITO. 6 cuotas de $41.667.',
        'Sistecrédito',
      ),
    )
    expect(result.status).toBe('review')
    if (result.status !== 'review') return
    expect(result.reason).toBe('installment_amount')
    expect(result.observation?.issuerId).toBe('sistecredito')
    expect(result.observation?.installmentsCount).toBe(6)
  })

  it('keeps Nu card payments for review', () => {
    const result = analyzeMessage(
      envelope('Nu: Pagaste COP500.000 a tu tarjeta de credito Nu.', 'Nu'),
    )
    expect(result.status).toBe('review')
    if (result.status !== 'review') return
    expect(result.reason).toBe('card_payment')
    expect(result.observation?.issuerId).toBe('nu')
  })

  it('does not auto-accept an unknown bank without a profile', () => {
    const result = analyzeMessage(envelope('Banco X: Compraste $10.000 en TIENDA.', 'Banco X'))
    expect(result.status).not.toBe('accepted')
    if (result.status === 'rejected') return
    expect(result.observation?.issuerId).toBe('generic')
  })
})

describe('remaining bank profiles', () => {
  it('detects BBVA, Scotiabank Colpatria and Falabella', () => {
    expect(issuerIdFor('Compraste $30.000 en TERPEL.', 'BBVA')).toBe('bbva')
    expect(issuerIdFor('Scotiabank Colpatria: Compraste $22.000 en CARULLA.')).toBe('colpatria')
    expect(issuerIdFor('Banco Falabella: Compraste $60.000.', 'Falabella')).toBe('falabella')
  })

  it('accepts clear purchases for each one', () => {
    const bbva = analyzeMessage(
      envelope('BBVA: Compraste $30.000 en TERPEL con tu tarjeta *5678 el 04/12/2026.', 'BBVA'),
    )
    expect(bbva.status).toBe('accepted')
    if (bbva.status === 'accepted') {
      expect(bbva.observation.issuerId).toBe('bbva')
      expect(bbva.observation.amount).toBe(30_000)
    }

    const colpatria = analyzeMessage(
      envelope(
        'Scotiabank Colpatria: Compraste $22.000 en CARULLA con tu T.Cred *1111 el 04/12/2026.',
        'Scotiabank Colpatria',
      ),
    )
    expect(colpatria.status).toBe('accepted')
    if (colpatria.status === 'accepted') {
      expect(colpatria.observation.issuerId).toBe('colpatria')
      expect(colpatria.observation.amount).toBe(22_000)
    }

    const falabella = analyzeMessage(
      envelope(
        'Banco Falabella: Compraste $60.000 en FALABELLA con tu tarjeta *2222 el 04/12/2026.',
        'Falabella',
      ),
    )
    expect(falabella.status).toBe('accepted')
    if (falabella.status === 'accepted') {
      expect(falabella.observation.issuerId).toBe('falabella')
      expect(falabella.observation.amount).toBe(60_000)
    }
  })
})
