import { describe, expect, test } from 'bun:test'
import { saveReceivableDetails } from '../receivable'

const base = {
  debtor: 'Carlos Pérez',
  title: 'Préstamo a Carlos Pérez',
  amount: 50_000,
  expectedDateISO: '2026-04-01',
  collected: false,
}

describe('receivable contact phone', () => {
  test('stores the picked phone trimmed', () => {
    const saved = saveReceivableDetails('rec-1', { ...base, contactPhone: '  +57 311 555 0100  ' })
    expect(saved.contactPhone).toBe('+57 311 555 0100')
  })

  test('omits the phone when none was captured', () => {
    const saved = saveReceivableDetails('rec-2', { ...base, contactPhone: undefined })
    expect(saved.contactPhone).toBeUndefined()
    expect('contactPhone' in saved).toBe(false)
  })

  test('clears a previously captured phone when the new one is empty', () => {
    const existing = saveReceivableDetails('rec-3', {
      ...base,
      contactPhone: '+57 311 555 0100',
    })
    const saved = saveReceivableDetails('rec-3', { ...base, contactPhone: '' }, existing)
    expect(saved.contactPhone).toBeUndefined()
  })
})
