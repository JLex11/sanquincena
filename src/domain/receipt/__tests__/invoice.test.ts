import { describe, expect, test } from 'bun:test'
import { findTotal } from '../amounts'
import { analyzeReceipt } from '../pipeline'
import { repairNumericOcr, splitLines } from '../text'
import { MOTO_INVOICE_TEXT } from './invoiceFixture'

const TODAY = '2026-12-05'
const RECEIVED = '2026-12-05T15:30:00.000Z'

function totalOf(text: string) {
  const lines = splitLines(text)
  return findTotal(lines, lines.join('\n'))
}

describe('receipt totals — invoice with a tax detail table', () => {
  test('uses TOTAL NETO instead of the bottom tax-table TOTAL', () => {
    const total = totalOf(MOTO_INVOICE_TEXT)
    expect(total?.value).toBe(255100)
    expect(total?.label).toBe('total neto')
    expect(total?.ambiguous).toBe(false)
  })

  test('falls back to VALOR NETO when TOTAL NETO was not read', () => {
    const total = totalOf(MOTO_INVOICE_TEXT.replace('TOTAL NETO : 255,100.00\n', ''))
    expect(total?.value).toBe(255100)
    expect(total?.label).toBe('valor neto')
  })

  test('keeps the net amount when both net labels are missing', () => {
    const total = totalOf(
      MOTO_INVOICE_TEXT.replace('TOTAL NETO : 255,100.00\n', '').replace(
        'VALOR NETO : 255,100.00\n',
        '',
      ),
    )
    expect(total?.value).toBe(255100)
  })

  test('analyzes the invoice as an accepted purchase for the net total', () => {
    const result = analyzeReceipt({
      text: MOTO_INVOICE_TEXT,
      todayISO: TODAY,
      receivedAtISO: RECEIVED,
    })
    expect(result.status).toBe('accepted')
    if (result.status !== 'accepted') return
    expect(result.observation.amount).toBe(255100)
  })

  test('does not turn an item code into an amount', () => {
    expect(repairNumericOcr('S13780-41K00-000')).toBe('S13780-41K00-000')
    expect(repairNumericOcr('O5/12/2026')).toBe('05/12/2026')
    expect(totalOf(MOTO_INVOICE_TEXT)?.value).not.toBe(513780)
  })
})
