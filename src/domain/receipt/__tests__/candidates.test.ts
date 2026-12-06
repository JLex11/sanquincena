import { describe, expect, test } from 'bun:test'
import { amountCandidates } from '../candidates'
import { MOTO_INVOICE_TEXT } from './invoiceFixture'

describe('receipt amount candidates', () => {
  test('lists the net total first and skips identifiers and item codes', () => {
    const candidates = amountCandidates(MOTO_INVOICE_TEXT)
    const values = candidates.map((candidate) => candidate.value)

    expect(candidates[0]?.value).toBe(255100)
    expect(candidates[0]?.label).toBe('TOTAL NETO')
    expect(values).toContain(271900)
    expect(values).toContain(214370)
    expect(values).not.toContain(513780)
    expect(values).not.toContain(2026)
    expect(values).not.toContain(1068805)
    expect(values.filter((value) => value === 255100)).toHaveLength(1)
  })

  test('returns nothing without OCR text', () => {
    expect(amountCandidates(undefined)).toEqual([])
    expect(amountCandidates('   ')).toEqual([])
  })

  test('returns nothing for metadata-only text', () => {
    expect(
      amountCandidates('TEL 3001234567\nNIT 900.123.456-7\nFACTURA 1068805\nFECHA 2026/11/07'),
    ).toEqual([])
  })

  test('respects the limit', () => {
    expect(amountCandidates(MOTO_INVOICE_TEXT, { limit: 2 })).toHaveLength(2)
  })
})
