import { describe, expect, test } from 'bun:test'
import { buildContextChips, safeToSpendWarningForExpense } from '../components/chatLayout'

describe('buildContextChips', () => {
  test('orders payment, balance and triage and caps at three', () => {
    const chips = buildContextChips({
      paymentLabel: 'Hoy pagas Servicios',
      pendingReceipts: 2,
      pendingInbox: 5,
    })
    expect(chips.map((chip) => chip.id)).toEqual(['payment', 'balance', 'receipts'])
    expect(chips[0]?.label).toBe('Hoy pagas Servicios')
    expect(chips[1]?.prompt).toBe('¿Cómo voy esta quincena?')
    expect(chips[2]?.label).toBe('2 comprobantes por revisar')
  })

  test('uses singular labels and falls back to the inbox', () => {
    const chips = buildContextChips({ pendingReceipts: 1, pendingInbox: 1 })
    expect(chips.map((chip) => chip.label)).toContain('1 comprobante por revisar')
    expect(chips.map((chip) => chip.label)).toContain('1 mensaje en bandeja')
  })

  test('always offers the balance chip and ignores blank payments', () => {
    const chips = buildContextChips({ paymentLabel: '  ' })
    expect(chips).toEqual([
      { id: 'balance', label: '¿Cómo voy esta quincena?', prompt: '¿Cómo voy esta quincena?' },
    ])
  })

  test('uses business wording for the balance chip when isBusiness is true', () => {
    const chips = buildContextChips({ isBusiness: true })
    expect(chips).toEqual([
      {
        id: 'balance',
        label: '¿Cómo va el mes del negocio?',
        prompt: '¿Cómo va el mes del negocio?',
      },
    ])
  })
})

describe('safeToSpendWarningForExpense', () => {
  test('warns when the expense exceeds the available amount', () => {
    expect(
      safeToSpendWarningForExpense({ kind: 'expense', amount: 100000, available: 60000 }),
    ).toBe('Supera tu disponible seguro ($60.000)')
  })

  test('warns with the remainder when the expense lands tight', () => {
    expect(safeToSpendWarningForExpense({ kind: 'expense', amount: 20000, available: 60000 })).toBe(
      'Deja tu disponible en $40.000',
    )
  })

  test('stays silent when the expense fits comfortably', () => {
    expect(
      safeToSpendWarningForExpense({ kind: 'expense', amount: 5000, available: 600000 }),
    ).toBeUndefined()
  })

  test('ignores income, missing amounts and mark-paid candidates', () => {
    expect(
      safeToSpendWarningForExpense({ kind: 'income', amount: 100000, available: 0 }),
    ).toBeUndefined()
    expect(safeToSpendWarningForExpense({ kind: 'expense', available: 0 })).toBeUndefined()
    expect(
      safeToSpendWarningForExpense({ kind: 'expense', amount: 0, available: 0 }),
    ).toBeUndefined()
    expect(
      safeToSpendWarningForExpense({
        intent: 'mark_paid',
        kind: 'expense',
        amount: 100000,
        available: 0,
      }),
    ).toBeUndefined()
  })
})
