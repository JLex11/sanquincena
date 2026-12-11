import { describe, expect, test } from 'bun:test'
import { detectForeignCurrency } from '../foreignCurrency'

describe('detectForeignCurrency', () => {
  test('detects foreign currency words, codes and symbols', () => {
    const cases = [
      'USD 50',
      'pagé 50 dólares',
      'US$100 en la tienda',
      'cuesta €30',
      'precio en euros',
      '£20',
      '50 yenes',
      'dolar de 100',
    ]

    for (const text of cases) {
      expect(detectForeignCurrency(text)).toBe(true)
    }
  })

  test('detects every listed token, symbol and Spanish name', () => {
    const cases = ['EUR 50', 'precio en GBP', 'JPY 500', '¥500', '1 euro', '1000 yen', '50 dolares']

    for (const text of cases) {
      expect(detectForeignCurrency(text)).toBe(true)
    }
  })

  test('is case-insensitive and handles symbols glued to the amount', () => {
    expect(detectForeignCurrency('UsD 50')).toBe(true)
    expect(detectForeignCurrency('€30')).toBe(true)
  })

  test('detects codes glued to digits on either side', () => {
    const cases = ['gasté USD50 en taxi', 'pagé 50usd', 'cuesta 30EUR', 'EUR30 de comida']

    for (const text of cases) {
      expect(detectForeignCurrency(text)).toBe(true)
    }
  })

  test('detects remaining foreign names and the U$S spelling', () => {
    const cases = ['U$S 100', '50 yuanes', 'pagé 20 libras esterlinas', 'son 100 pesos mexicanos']

    for (const text of cases) {
      expect(detectForeignCurrency(text)).toBe(true)
    }
  })

  test('detects the currency at the end of a sentence with punctuation', () => {
    expect(detectForeignCurrency('¿cuánto es 50 dólares?')).toBe(true)
  })

  test('returns false for COP amounts and ordinary words', () => {
    const cases = [
      'compré 2 libras de café',
      'gasté 50 mil en almuerzo',
      'gasté $50.000 en almuerzo',
      'me duele la cabeza, dolores fuertes',
      'usable el cupón',
      'guardé en el bolsillo',
      '',
      '   ',
    ]

    for (const text of cases) {
      expect(detectForeignCurrency(text)).toBe(false)
    }
  })

  test('"libras de café" does not trigger detection even with an amount', () => {
    expect(detectForeignCurrency('2 libras de café por $20000')).toBe(false)
  })
})
