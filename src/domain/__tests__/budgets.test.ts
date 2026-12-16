import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import {
  buildBudgetOverview,
  monthlyExpensesByCategory,
  sanitizeBudgets,
  suggestBudgets,
} from '../budgets'
import type { FinancialState, LedgerEntry } from '../types'

function state(): FinancialState {
  const s = createEmptyFinancialState('2026-04-15')
  s.initialized = true
  s.pockets = [
    {
      id: 'operating',
      name: 'Cuenta operativa',
      balance: 1_000_000,
      rateEA: 0,
      system: true,
      createdAtISO: '2026-01-01',
    },
  ]
  return s
}

function entry(overrides: Partial<LedgerEntry>): LedgerEntry {
  return {
    id: 'e1',
    kind: 'rule_payment',
    effectiveDateISO: '2026-04-10',
    recordedDateISO: '2026-04-10',
    amount: -100_000,
    pocketDeltas: { operating: -100_000 },
    cashAffected: true,
    title: 'Gasto',
    category: 'Alimentación',
    ...overrides,
  }
}

describe('budgets', () => {
  test('conserva el monto de límites históricos distintos sin duplicar su gasto', () => {
    const s = state()
    s.ledger = [
      entry({ category: ' Comida ', amount: -18000 }),
      entry({ id: 'e2', category: 'alimentacion', amount: -2000 }),
    ]
    const legacy = [
      { category: 'Comida', monthlyLimit: 50000 },
      { category: 'Comida', monthlyLimit: 60000 },
      { category: 'Alimentación', monthlyLimit: 120000 },
    ]
    const normalized = sanitizeBudgets(legacy)
    expect(normalized).toEqual([{ category: 'Alimentación', monthlyLimit: 180000 }])
    expect(sanitizeBudgets(normalized)).toEqual(normalized)
    const overview = buildBudgetOverview(s, legacy, '2026-04-15')
    expect(overview.totalSpent).toBe(20000)
    expect(overview.totalRemaining).toBe(160000)
    expect(overview.unbudgeted).toEqual([])
  })

  test('los gastos sin categoría se pueden limitar y los nombres personalizados son seguros', () => {
    const s = state()
    s.ledger = [
      entry({ category: '  ', amount: -18000 }),
      entry({ id: 'e2', category: '__proto__', amount: -1200 }),
    ]
    const overview = buildBudgetOverview(
      s,
      [{ category: 'Sin categoría', monthlyLimit: 20000 }],
      '2026-04-15',
    )
    expect(overview.totalSpent).toBe(18000)
    expect(overview.unbudgeted).toEqual([{ category: '__proto__', amount: 1200 }])
    expect(
      sanitizeBudgets([
        null,
        {},
        { category: ' ', monthlyLimit: 1 },
        { category: 'Casa', monthlyLimit: Infinity },
        { category: 'Casa', monthlyLimit: -1 },
      ]),
    ).toEqual([])
  })

  test('deshacer un pago corrige el mes original y las sugerencias, sin contar ingresos revertidos', () => {
    const s = state()
    s.ledger = [
      entry({ id: 'old', effectiveDateISO: '2026-03-31', category: 'Comida', amount: -900000 }),
      entry({ id: 'undo', kind: 'rule_payment_reversal', reversesId: 'old', amount: 900000 }),
      entry({
        id: 'undoSalary',
        kind: 'rule_payment_reversal',
        amount: -1500000,
        category: 'Ingresos',
      }),
      entry({ id: 'paid', category: 'Comida', amount: -42000 }),
      entry({ id: 'unlinked', kind: 'rule_payment_reversal', amount: 2000 }),
      entry({ id: 'other', category: ' ', effectiveDateISO: '2026-03-10', amount: -120000 }),
    ]
    expect(monthlyExpensesByCategory(s, '2026-04-15')).toEqual({ Alimentación: 40000 })
    expect(monthlyExpensesByCategory(s, '2026-03-31')).toEqual({ 'Sin categoría': 120000 })
    expect(suggestBudgets(s, '2026-04-15')).toEqual([
      { category: 'Sin categoría', monthlyLimit: 40000 },
    ])
  })
  test('incluye compras a crédito y gastos ya reflejados en el saldo sin descontarlos otra vez', () => {
    const s = state()
    s.ledger = [
      entry({ id: 'food1', amount: -200_000, category: 'Alimentación' }),
      entry({
        id: 'food2',
        effectiveDateISO: '2026-04-20',
        amount: -50_000,
        category: 'Alimentación',
      }),
      entry({ id: 'transport', amount: -100_000, category: 'Transporte' }),
      entry({ id: 'income', amount: 2_000_000, category: 'Ingresos' }),
      entry({ id: 'history', amount: -45_000, category: 'Ocio', cashAffected: false }),
      entry({ id: 'transfer', kind: 'pocket_transfer', amount: 0, category: 'Transferencia' }),
      entry({
        id: 'card',
        kind: 'card_purchase',
        amount: -500_000,
        category: 'Ocio',
        cashAffected: false,
      }),
      entry({
        id: 'old',
        effectiveDateISO: '2026-03-31',
        amount: -900_000,
        category: 'Alimentación',
      }),
    ]
    expect(monthlyExpensesByCategory(s, '2026-04-15')).toEqual({
      Alimentación: 250_000,
      Transporte: 100_000,
      Ocio: 545_000,
    })
  })

  test('la cuota del mes siguiente solo suma intereses y capital sin compra asociada', () => {
    const s = state()
    s.ledger = [
      entry({
        id: 'books',
        kind: 'card_purchase',
        category: 'Educación',
        cashAffected: false,
        effectiveDateISO: '2026-03-29',
        amount: -90_000,
      }),
      entry({
        id: 'paid',
        kind: 'debt_payment',
        category: 'Deudas',
        amount: -60_000,
        coveredPurchasePrincipal: 45_000,
      }),
      entry({
        id: 'second',
        kind: 'debt_payment',
        category: 'Deudas',
        amount: -45_000,
        coveredPurchasePrincipal: 45_000,
      }),
      entry({ id: 'legacy', kind: 'debt_payment', category: 'Deudas', amount: -10_000 }),
    ]
    expect(monthlyExpensesByCategory(s, '2026-03-30')).toEqual({ Educación: 90_000 })
    expect(monthlyExpensesByCategory(s, '2026-04-30')).toEqual({ Deudas: 25_000 })
  })

  test('revertir una compra y una cuota retira ambas del presupuesto original', () => {
    const s = state()
    s.ledger = [
      entry({
        id: 'books',
        kind: 'card_purchase',
        category: 'Educación',
        cashAffected: false,
        effectiveDateISO: '2026-03-29',
        amount: -90_000,
      }),
      entry({
        id: 'paid',
        kind: 'debt_payment',
        category: 'Deudas',
        amount: -95_000,
        effectiveDateISO: '2026-03-30',
        coveredPurchasePrincipal: 90_000,
      }),
      entry({
        id: 'undo-pay',
        kind: 'debt_payment_reversal',
        reversesId: 'paid',
        category: 'Deudas',
        amount: 95_000,
        coveredPurchasePrincipal: 90_000,
      }),
      entry({
        id: 'undo-books',
        kind: 'card_purchase_reversal',
        reversesId: 'books',
        category: 'Educación',
        cashAffected: false,
        amount: 90_000,
      }),
    ]
    expect(monthlyExpensesByCategory(s, '2026-03-30')).toEqual({})
    expect(monthlyExpensesByCategory(s, '2026-04-30')).toEqual({})
  })

  test('computes remaining, progress and over-budget envelopes', () => {
    const s = state()
    s.ledger = [
      entry({ id: 'food', amount: -250_000, category: 'Alimentación' }),
      entry({ id: 'transport', amount: -150_000, category: 'Transporte' }),
      entry({ id: 'other', amount: -80_000, category: 'Salud' }),
    ]
    const overview = buildBudgetOverview(
      s,
      [
        { category: 'Alimentación', monthlyLimit: 300_000 },
        { category: 'Transporte', monthlyLimit: 100_000 },
      ],
      '2026-04-15',
    )
    expect(overview.items[0]).toEqual({
      category: 'Alimentación',
      limit: 300_000,
      spent: 250_000,
      remaining: 50_000,
      progress: 250_000 / 300_000,
      over: false,
    })
    expect(overview.items[1]?.over).toBe(true)
    expect(overview.totalLimit).toBe(400_000)
    expect(overview.totalSpent).toBe(400_000)
    expect(overview.overCount).toBe(1)
    expect(overview.unbudgeted).toEqual([{ category: 'Salud', amount: 80_000 }])
  })

  test('suggests envelopes from the last three full months', () => {
    const s = state()
    s.ledger = [
      entry({
        id: 'jan-food',
        effectiveDateISO: '2026-01-10',
        amount: -300_000,
        category: 'Alimentación',
      }),
      entry({
        id: 'feb-food',
        effectiveDateISO: '2026-02-10',
        amount: -300_000,
        category: 'Alimentación',
      }),
      entry({
        id: 'mar-food',
        effectiveDateISO: '2026-03-10',
        amount: -300_000,
        category: 'Alimentación',
      }),
      entry({
        id: 'mar-transport',
        effectiveDateISO: '2026-03-12',
        amount: -90_000,
        category: 'Transporte',
      }),
      entry({
        id: 'apr-food',
        effectiveDateISO: '2026-04-02',
        amount: -900_000,
        category: 'Alimentación',
      }),
    ]
    const suggestions = suggestBudgets(s, '2026-04-15')
    expect(suggestions[0]).toEqual({ category: 'Alimentación', monthlyLimit: 300_000 })
    expect(suggestions.find((item) => item.category === 'Transporte')?.monthlyLimit).toBe(30_000)
  })

  test('falls back to editable default categories without history', () => {
    const suggestions = suggestBudgets(state(), '2026-04-15')
    expect(suggestions.length).toBeGreaterThan(0)
    expect(suggestions.every((item) => item.monthlyLimit === 0)).toBe(true)
  })
})
