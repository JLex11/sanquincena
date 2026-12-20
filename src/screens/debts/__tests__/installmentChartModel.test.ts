import { describe, expect, test } from 'bun:test'
import { generateDebtSchedule } from '../../../domain/amortization'
import type { Debt } from '../../../domain/types'
import { installmentPage, installmentSplit } from '../installmentChartModel'

function schedule(overrides: Partial<Debt> = {}) {
  return generateDebtSchedule(
    {
      id: 'loan',
      name: 'Préstamo',
      kind: 'loan',
      balance: 4_850_000,
      monthlyPayment: 100_000,
      annualRateEA: 0,
      cutoffDay: 20,
      paymentDay: 5,
      extraPayments: [],
      active: true,
      ...overrides,
    },
    '2026-01-01',
  ).rows
}

describe('installmentPage', () => {
  test('mantiene una escala válida sin cuotas ni pagos positivos', () => {
    expect(installmentPage(schedule({ balance: 0 }), 0)).toMatchObject({
      visible: [],
      peak: 1,
      previous: undefined,
      next: undefined,
    })
    const page = installmentPage(schedule({ monthlyPayment: 0 }), 600)
    expect(page.selected).toBe(599)
    expect(page.peak).toBe(1)
    expect(page.next).toBeUndefined()
  })

  test('recorre grupos de 24 sin saltos y ajusta la escala a la última cuota', () => {
    const rows = schedule()
    const first = installmentPage(rows, -1)
    expect(first.selected).toBe(0)
    expect(first.previous).toBeUndefined()
    expect(first.next).toBe(24)
    expect(first.peak).toBe(100_000)
    expect(installmentPage(rows, 23).start).toBe(0)
    const second = installmentPage(rows, 24)
    expect(second.previous).toBe(0)
    expect(second.next).toBe(48)
    const last = installmentPage(rows, 99)
    expect(last.selected).toBe(48)
    expect(last.previous).toBe(24)
    expect(last.next).toBeUndefined()
    expect(last.peak).toBe(50_000)
    expect([...first.visible, ...second.visible, ...last.visible]).toEqual(rows)
    expect(installmentSplit(last.visible[0]!)).toEqual({ capital: 50_000, interest: 0, unpaid: 0 })
  })
})

describe('installmentSplit', () => {
  test('conserva los importes de la tabla incluso cuando la última cuota es menor', () => {
    const rows = schedule({ balance: 2_400_000, monthlyPayment: 450_000, annualRateEA: 0.28 })
    expect(rows.at(-1)!.payment).toBeLessThan(rows[0]!.payment)
    for (const row of rows) {
      const split = installmentSplit(row)
      expect(split).toEqual({ capital: row.principal, interest: row.interest, unpaid: 0 })
      expect(split.capital + split.interest).toBe(row.payment)
    }
  })

  test('separa el interés descubierto sin dibujar capital negativo', () => {
    const row = schedule({ monthlyPayment: 10_000, annualRateEA: 0.28 })[0]!
    expect(row.principal).toBeLessThan(0)
    expect(installmentSplit(row)).toEqual({
      capital: 0,
      interest: row.payment,
      unpaid: row.endingBalance - row.startingBalance,
    })
  })
})
