import { describe, expect, test } from 'bun:test'
import {
  findCategories,
  findFrequencies,
  findFuzzyCategories,
  findFuzzyKind,
  findKind,
  findPockets,
} from '../lexicon'
import { normalizeText } from '../normalize'

function repeatTo(base: string, size: number): string {
  let out = ''
  while (out.length < size) out += base
  return out.slice(0, size)
}

describe('lexicon — caracterización de entradas degeneradas', () => {
  test('returns no entities for empty and single-character text', () => {
    for (const text of ['', ' ', '\n', 'a', '7', '.']) {
      expect(findCategories(text)).toEqual([])
      expect(findFrequencies(text)).toEqual([])
      expect(findPockets(text)).toEqual([])
      expect(findKind(text)).toBeUndefined()
      expect(findFuzzyCategories(text)).toEqual([])
      expect(findFuzzyKind(text)).toBeUndefined()
    }
  })

  test('keeps accents working through normalizeText', () => {
    const normalized = normalizeText('ALMUERZO Y CAFÉ en la REMUNERADA').text
    expect(findCategories(normalized).map((entry) => entry.category)).toEqual(['Comida', 'Comida'])
    expect(findPockets(normalized).map((entry) => entry.pocketId)).toEqual(['remunerated'])
  })

  test('ignores emoji without breaking surrounding matches', () => {
    expect(findCategories('comida 🍔 uber')).toEqual([
      { start: 0, end: 6, category: 'Comida', alias: 'comida' },
      { start: 10, end: 14, category: 'Transporte', alias: 'uber' },
    ])
  })

  test('finds every repeated alias in order', () => {
    expect(findCategories('comida comida').map((entry) => entry.start)).toEqual([0, 7])
    expect(findFuzzyCategories('almuerso almuerso').map((entry) => entry.start)).toEqual([0, 9])
  })

  test('keeps longest-match selection stable for nested aliases', () => {
    const matches = findCategories('el supermercado y el mercado')
    expect(matches.map((entry) => entry.alias)).toEqual(['supermercado', 'mercado'])
    expect(findFrequencies('todos los meses').map((entry) => entry.frequency)).toEqual(['monthly'])
  })

  test('fuzzy kind and fuzzy category stay deterministic on ambiguity', () => {
    // "casa" is a known content word and must never be corrected.
    expect(findFuzzyCategories('casa')).toEqual([])
    // Two unrelated typos in one sentence keep their own spans.
    expect(findFuzzyCategories('almuerso y mercdo')).toEqual([
      { start: 0, end: 8, category: 'Comida', alias: 'almuerso' },
      { start: 11, end: 17, category: 'Comida', alias: 'mercdo' },
    ])
  })

  test('handles a 10 KB text without changing the match count', () => {
    const text = normalizeText(
      repeatTo('comida uber mercado arriendo luz salud cine ropa ', 10_240),
    ).text
    const categories = findCategories(text)
    expect(categories).toHaveLength(8 * Math.ceil(10_240 / 49))
    expect(categories[0]?.category).toBe('Comida')
    expect(categories[categories.length - 1]?.category).toBe('Ropa')
  })
})
