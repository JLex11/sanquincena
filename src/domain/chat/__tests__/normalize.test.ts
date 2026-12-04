import { describe, expect, test } from 'bun:test'
import { normalizeText, sliceNormalized, tokenizeNormalized, toOriginalSpan } from '../normalize'

describe('normalizeText', () => {
  test('lowercases, strips accents and collapses whitespace', () => {
    const result = normalizeText('  GASTÉ   $45.000 en el Almuerzo  ')
    expect(result.text).toBe('gaste $45.000 en el almuerzo')
  })

  test('keeps amount punctuation and drops sentence punctuation', () => {
    const result = normalizeText('¿Cuánto gasté? $1.200.000, 50%')
    expect(result.text).toBe('cuanto gaste $1.200.000 50%')
  })

  test('maps normalized spans back to the original accents and casing', () => {
    const input = 'Gasté $45.000 en el almuerzo'
    const normalized = normalizeText(input)
    const start = normalized.text.indexOf('$45.000')
    expect(sliceNormalized(normalized.text, { start, end: start + 8 })).toBe('$45.000')
    expect(toOriginalSpan(normalized, { start, end: start + 7 })).toEqual({ start: 6, end: 13 })
  })

  test('maps a word with accents back to the full original word', () => {
    const input = 'Día de pago'
    const normalized = normalizeText(input)
    expect(normalized.text).toBe('dia de pago')
    expect(toOriginalSpan(normalized, { start: 0, end: 3 })).toEqual({ start: 0, end: 3 })
  })

  test('trims leading and trailing whitespace from the index map', () => {
    const normalized = normalizeText('   hola   mundo   ')
    expect(normalized.text).toBe('hola mundo')
    expect(normalized.indexMap).toHaveLength(normalized.text.length)
    expect(normalized.indexMap[0]).toBe(3)
  })
})

describe('tokenizeNormalized', () => {
  test('keeps amounts as one token and strips trailing punctuation', () => {
    const tokens = tokenizeNormalized('gaste $45.000 en almuerzo, hoy.')
    expect(tokens.map((token) => token.text)).toEqual(['gaste', '$45.000', 'en', 'almuerzo', 'hoy'])
    expect(tokens[1]).toEqual({ text: '$45.000', start: 6, end: 13 })
  })

  test('splits magnitude suffixes attached to numbers for later parsing', () => {
    const tokens = tokenizeNormalized('pague 45mil y 1,2m')
    expect(tokens.map((token) => token.text)).toEqual(['pague', '45mil', 'y', '1,2', 'm'])
  })
})
