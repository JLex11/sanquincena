import { describe, expect, test } from 'bun:test'
import { looksLikeBankMessage } from '../looksLike'

describe('looksLikeBankMessage', () => {
  test('recognizes bank prefixes', () => {
    expect(looksLikeBankMessage('Bancolombia: Compraste COP3.200,00 en NOVAVENTA')).toBe(true)
    expect(looksLikeBankMessage('Nequi: Enviaste $50.000 a Juan')).toBe(true)
    expect(looksLikeBankMessage('Google Wallet: You paid $45,000.00 at TERPEL')).toBe(true)
    expect(looksLikeBankMessage('You paid $45,000.00 at TERPEL')).toBe(false)
  })

  test('recognizes a transaction and amount without a prefix', () => {
    expect(looksLikeBankMessage('Compraste COP3200 en EXITO')).toBe(true)
    expect(looksLikeBankMessage('Retiraste $30,000 en el cajero')).toBe(true)
  })

  test('leaves normal chat phrases to the chat parser', () => {
    expect(looksLikeBankMessage('gasté 50 mil en mercado')).toBe(false)
    expect(looksLikeBankMessage('pagué 45.000 de arriendo')).toBe(false)
    expect(looksLikeBankMessage('compraste pan')).toBe(false)
    expect(looksLikeBankMessage('cuánto gasté este mes')).toBe(false)
  })
})
