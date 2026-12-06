import { describe, expect, test } from 'bun:test'
import { normalizeText } from '../normalize'
import { segmentGluedText } from '../segment'

function repeatTo(base: string, size: number): string {
  let out = ''
  while (out.length < size) out += base
  return out.slice(0, size)
}

describe('segmentGluedText — bordes y estabilidad', () => {
  test('empty, single characters and punctuation pass through', () => {
    expect(segmentGluedText('')).toBe('')
    expect(segmentGluedText('a')).toBe('a')
    expect(segmentGluedText('5')).toBe('5')
    expect(segmentGluedText('...')).toBe('...')
    expect(segmentGluedText('🍔')).toBe('🍔')
  })

  test('known words and innocent prefixes are untouched', () => {
    expect(segmentGluedText('gaste 45 mil en almuerzo')).toBe('gaste 45 mil en almuerzo')
    expect(segmentGluedText('paguemos el arriendo')).toBe('paguemos el arriendo')
    expect(segmentGluedText('ventana escritorio pantalla')).toBe('ventana escritorio pantalla')
  })

  test('glued digits are split exactly once per boundary', () => {
    expect(segmentGluedText('a1b2c')).toBe('a 1 b 2 c')
    expect(segmentGluedText('gaste45milenalmuerzo')).toBe('gaste 45 mil en almuerzo')
  })

  test('accents and emoji next to glued words do not break the repair', () => {
    expect(segmentGluedText(normalizeText('paguéelarriendo 🍔').text)).toBe('pague el arriendo')
    expect(segmentGluedText(normalizeText('GASTÉ45MIL').text)).toBe('gaste 45 mil')
  })

  test('a 10 KB known-text paragraph is unchanged', () => {
    const text = repeatTo('gaste 45 mil en almuerzo y pague el arriendo ', 10_240)
    expect(segmentGluedText(text)).toBe(text)
  })

  test('pathological long tokens terminate and stay bounded', () => {
    const token = 'a'.repeat(5000)
    expect(segmentGluedText(token)).toBe(token)
  })
})
