import { describe, expect, test } from 'bun:test'
import { parseAmounts } from '../amounts'

function values(text: string): Array<{ value: number; raw: string; ambiguous: boolean }> {
  return parseAmounts(text).map(({ value, raw, ambiguous }) => ({ value, raw, ambiguous }))
}

describe('parseAmounts', () => {
  test('returns no entities for empty or amount-free text', () => {
    expect(parseAmounts('')).toEqual([])
    expect(parseAmounts('hola mundo')).toEqual([])
    expect(parseAmounts('milanesa')).toEqual([])
  })

  test('parses currency and thousand separators', () => {
    expect(parseAmounts('pague $45.000')).toEqual([
      { start: 6, end: 13, value: 45000, raw: '$45.000', ambiguous: false },
    ])
    expect(values('1.200.000')).toEqual([{ value: 1200000, raw: '1.200.000', ambiguous: false }])
    expect(values('45000')).toEqual([{ value: 45000, raw: '45000', ambiguous: false }])
  })

  test('parses magnitude suffixes attached or separated by a space', () => {
    const cases: Array<[string, number]> = [
      ['45k', 45000],
      ['45 k', 45000],
      ['45mil', 45000],
      ['45 mil', 45000],
      ['1,2m', 1200000],
      ['1.5m', 1500000],
      ['1,5 millones', 1500000],
      ['2 millones', 2000000],
      ['2 millon', 2000000],
      ['1 millon', 1000000],
      ['1,5mm', 1500000000],
    ]

    for (const [text, value] of cases) {
      expect(values(text)).toEqual([{ value, raw: text, ambiguous: false }])
    }
  })

  test('treats dots as decimals only when they are not thousand groups', () => {
    expect(values('1.20')).toEqual([{ value: 1, raw: '1.20', ambiguous: false }])
    expect(values('1.5')).toEqual([{ value: 2, raw: '1.5', ambiguous: false }])
    expect(values('45.000,50')).toEqual([{ value: 45001, raw: '45.000,50', ambiguous: false }])
  })

  test('accepts space-separated thousands and the i/y typo in written numbers', () => {
    expect(values('45 000')).toEqual([{ value: 45_000, raw: '45.000', ambiguous: false }])
    expect(values('1 200 000')[0]?.value).toBe(1_200_000)
    expect(values('cuarenta i cinco mil')[0]?.value).toBe(45_000)
  })

  test('parses billions written as "mil millones"', () => {
    expect(values('45 mil millones')).toEqual([
      { value: 45_000_000_000, raw: '45.000 millones', ambiguous: false },
    ])
    expect(values('2 mil millones')[0]?.value).toBe(2_000_000_000)
  })

  test('rejects malformed grouped numbers instead of inventing an amount', () => {
    expect(values('1.2.3')).toEqual([])
    expect(values('1.200.00')).toEqual([])
    expect(values('1.200.000')).toEqual([{ value: 1_200_000, raw: '1.200.000', ambiguous: false }])
  })

  test('parses amounts written in Spanish words', () => {
    const cases: Array<[string, number]> = [
      ['cero', 0],
      ['veinte', 20],
      ['veintiun mil', 21000],
      ['cuarenta y cinco mil', 45000],
      ['doscientos mil', 200000],
      ['ciento veinte mil', 120000],
      ['un millon doscientos mil', 1200000],
      ['un millon', 1000000],
      ['dos millones quinientos mil', 2500000],
      ['novecientos noventa y nueve', 999],
      ['mil', 1000],
      ['medio millon', 500000],
    ]

    for (const [text, value] of cases) {
      expect(values(text)).toEqual([{ value, raw: text, ambiguous: false }])
    }
  })

  test('respects the maximum spelled amount', () => {
    const max =
      'novecientos noventa y nueve millones novecientos noventa y nueve mil novecientos noventa y nueve'
    expect(values(max)).toEqual([{ value: 999_999_999, raw: max, ambiguous: false }])
    expect(parseAmounts('mil millones')).toEqual([])
  })

  test('marks only bare integers from 1 to 999 as ambiguous', () => {
    expect(values('50')).toEqual([{ value: 50, raw: '50', ambiguous: true }])
    expect(values('320')).toEqual([{ value: 320, raw: '320', ambiguous: true }])
    expect(values('999')).toEqual([{ value: 999, raw: '999', ambiguous: true }])
    expect(values('$50')).toEqual([{ value: 50, raw: '$50', ambiguous: false }])
    expect(values('3200')).toEqual([{ value: 3200, raw: '3200', ambiguous: false }])
    expect(values('45k')).toEqual([{ value: 45000, raw: '45k', ambiguous: false }])
    expect(values('50 mil')).toEqual([{ value: 50000, raw: '50 mil', ambiguous: false }])
    expect(values('cuarenta y cinco')).toEqual([
      { value: 45, raw: 'cuarenta y cinco', ambiguous: false },
    ])
  })

  test('finds several amounts in order', () => {
    expect(parseAmounts('gaste 50 mas 30')).toEqual([
      { start: 6, end: 8, value: 50, raw: '50', ambiguous: true },
      { start: 13, end: 15, value: 30, raw: '30', ambiguous: true },
    ])
    expect(parseAmounts('gaste 45 mil en almuerzo')).toEqual([
      { start: 6, end: 12, value: 45000, raw: '45 mil', ambiguous: false },
    ])
  })

  test('does not read a magnitude suffix from a longer word', () => {
    expect(values('50 mas')).toEqual([{ value: 50, raw: '50', ambiguous: true }])
    expect(parseAmounts('45milanesa')).toEqual([])
  })

  test('keeps spans aligned with the normalized text and non-overlapping', () => {
    const text = 'pague $45.000 y gaste 30 mil'
    const amounts = parseAmounts(text)

    expect(amounts).toHaveLength(2)
    for (const amount of amounts) {
      expect(amount.raw).toBe(text.slice(amount.start, amount.end))
    }
    expect(amounts[0]!.end).toBeLessThanOrEqual(amounts[1]!.start)
  })
})
