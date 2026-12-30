import { describe, expect, it } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import {
  buildBusinessMonthCsv,
  buildBusinessYearCsv,
  computeBusinessMonthSummary,
  computeBusinessYearSummary,
  formatBusinessMonthText,
} from '../businessSummary'
import { appendLedgerEntry } from '../ledger'

describe('computeBusinessMonthSummary', () => {
  it('returns zeros when no economic movements exist in the month', () => {
    const state = createEmptyFinancialState('2026-12-30')
    expect(computeBusinessMonthSummary(state, '2026-12-30')).toEqual({
      monthKey: '2026-12',
      income: 0,
      expense: 0,
      operatingMargin: 0,
      marginPct: null,
      payrollExpense: 0,
      ownerDraws: 0,
      movementCount: 0,
      byCategory: [],
    })
  })

  it('aggregates income, expenses, payroll, and owner draws while excluding non-economic and reversed entries', () => {
    let state = createEmptyFinancialState('2026-12-30')

    // Valid sale in December
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-05',
      recordedDateISO: '2026-12-05',
      amount: 3_000_000,
      pocketDeltas: { operating: 3_000_000 },
      title: 'Ventas semana 1',
      category: 'Ventas',
    })

    // Valid payroll expense in December
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-15',
      recordedDateISO: '2026-12-15',
      amount: -900_000,
      pocketDeltas: { operating: -900_000 },
      title: 'Nómina · Carlos',
      category: 'Nómina',
    })

    // Valid owner draw in December
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-20',
      recordedDateISO: '2026-12-20',
      amount: -500_000,
      pocketDeltas: { operating: -500_000 },
      title: 'Retiro dueño',
      category: 'Retiro del dueño',
    })

    // Reversed expense + its reversal (must cancel out completely)
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-21',
      recordedDateISO: '2026-12-21',
      amount: -200_000,
      pocketDeltas: { operating: -200_000 },
      title: 'Error insumos',
      category: 'Insumos',
    })
    const errorId = state.ledger![state.ledger!.length - 1]!.id
    state = appendLedgerEntry(state, {
      kind: 'rule_payment_reversal',
      effectiveDateISO: '2026-12-21',
      recordedDateISO: '2026-12-21',
      amount: 200_000,
      pocketDeltas: { operating: 200_000 },
      title: 'Reverso error insumos',
      category: 'Insumos',
      reversesId: errorId,
    })

    // Transfer & reconciliation & previous month (all excluded)
    state = appendLedgerEntry(state, {
      kind: 'pocket_transfer',
      effectiveDateISO: '2026-12-10',
      recordedDateISO: '2026-12-10',
      amount: -400_000,
      pocketDeltas: { operating: -400_000, remunerated: 400_000 },
      title: 'Transferencia',
      category: 'Transferencia',
    })
    state = appendLedgerEntry(state, {
      kind: 'balance_adjustment',
      effectiveDateISO: '2026-12-12',
      recordedDateISO: '2026-12-12',
      amount: 100_000,
      pocketDeltas: { operating: 100_000 },
      title: 'Ajuste',
      category: 'Ajuste',
    })
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-11-28',
      recordedDateISO: '2026-11-28',
      amount: 800_000,
      pocketDeltas: { operating: 800_000 },
      title: 'Venta noviembre',
      category: 'Ventas',
    })

    const summary = computeBusinessMonthSummary(state, '2026-12-30')
    expect(summary).toEqual({
      monthKey: '2026-12',
      income: 3_000_000,
      expense: 1_400_000,
      operatingMargin: 1_600_000,
      marginPct: 53,
      payrollExpense: 900_000,
      ownerDraws: 500_000,
      movementCount: 3,
      byCategory: [
        { category: 'Ventas', kind: 'income', amount: 3_000_000 },
        { category: 'Nómina', kind: 'expense', amount: 900_000 },
        { category: 'Retiro del dueño', kind: 'expense', amount: 500_000 },
      ],
    })

    const text = formatBusinessMonthText(summary, {
      businessName: 'Panadería Sol',
      estimatedPila: 300_000,
    })
    expect(text).toContain('Resumen mensual — Panadería Sol')
    expect(text).toContain('Ingresos: $3.000.000')
    expect(text).toContain('PILA patronal estimada (informativa): $300.000')
    expect(text).toContain('- Ventas (Ingreso): $3.000.000')

    const { csv, suggestedFileName } = buildBusinessMonthCsv(summary, {
      businessName: 'Panadería, "Sol"',
      estimatedPila: 300_000,
    })
    expect(suggestedFileName).toBe('resumen-negocio-2026-12.csv')
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain('"Negocio: Panadería, ""Sol"""')
    expect(csv).toContain('Categoría,Ventas,Ingreso,3000000')
  })

  it('excludes receivable principal, debt coveredPurchasePrincipal, reduces expense on refunds, and honors snapshot category overrides', () => {
    let state = createEmptyFinancialState('2026-12-30')

    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-02',
      recordedDateISO: '2026-12-02',
      amount: 2_000_000,
      pocketDeltas: { operating: 2_000_000 },
      title: 'Ventas',
      category: 'Ventas',
    })

    // Expense reclassified via paidOccurrenceSnapshots to 'Retiro del dueño'
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-04',
      recordedDateISO: '2026-12-04',
      amount: -300_000,
      pocketDeltas: { operating: -300_000 },
      title: 'Retiro',
      category: 'Otros',
      occurrenceKey: 'rule-1:2026-12-04',
    })
    state = {
      ...state,
      paidOccurrenceKeys: { 'rule-1:2026-12-04': true },
      paidOccurrenceSnapshots: {
        'rule-1:2026-12-04': {
          title: 'Retiro',
          category: 'Retiro del dueño',
          kind: 'expense',
          amount: -300_000,
          pocketId: 'operating',
          scheduledDateISO: '2026-12-04',
        },
      },
    }

    // Expense + linked refund of 100k -> net expense should drop by 100k, income untouched
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-06',
      recordedDateISO: '2026-12-06',
      amount: -500_000,
      pocketDeltas: { operating: -500_000 },
      title: 'Compra insumos',
      category: 'Insumos',
    })
    const insumosId = state.ledger![state.ledger!.length - 1]!.id
    state = appendLedgerEntry(state, {
      kind: 'expense_refund',
      effectiveDateISO: '2026-12-07',
      recordedDateISO: '2026-12-07',
      amount: 100_000,
      pocketDeltas: { operating: 100_000 },
      title: 'Devolución insumos',
      category: 'Insumos',
      sourceId: insumosId,
    })

    // Receivable disbursement (principal lent out) -> must not inflate expense
    state = appendLedgerEntry(state, {
      kind: 'receivable_disbursement',
      effectiveDateISO: '2026-12-08',
      recordedDateISO: '2026-12-08',
      amount: -400_000,
      pocketDeltas: { operating: -400_000 },
      title: 'Préstamo cliente',
      category: 'Por cobrar',
      sourceId: 'rec-1',
    })

    // Receivable collection (principal repaid) -> must not inflate income
    state = appendLedgerEntry(state, {
      kind: 'receivable_collection',
      effectiveDateISO: '2026-12-09',
      recordedDateISO: '2026-12-09',
      amount: 400_000,
      principal: 400_000,
      pocketDeltas: { operating: 400_000 },
      title: 'Cobro cliente',
      category: 'Por cobrar',
      sourceId: 'rec-1',
    })

    // Debt payment with coveredPurchasePrincipal -> only excess counts as expense
    state = appendLedgerEntry(state, {
      kind: 'debt_payment',
      effectiveDateISO: '2026-12-10',
      recordedDateISO: '2026-12-10',
      amount: -350_000,
      coveredPurchasePrincipal: 300_000,
      pocketDeltas: { operating: -350_000 },
      title: 'Pago tarjeta',
      category: 'Deudas',
      sourceId: 'debt-1',
    })

    const summary = computeBusinessMonthSummary(state, '2026-12-30')
    expect(summary.income).toBe(2_000_000)
    expect(summary.expense).toBe(750_000) // 300k + (500k - 100k) + 50k excess debt
    expect(summary.ownerDraws).toBe(300_000)
    expect(summary.operatingMargin).toBe(1_250_000)
  })

  it('does not double-subtract expense_refund linked via sourceRecordId in the same month', () => {
    let state = createEmptyFinancialState('2026-12-30')
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-05',
      recordedDateISO: '2026-12-05',
      amount: -500_000,
      pocketDeltas: { operating: -500_000 },
      title: 'Compra insumos',
      category: 'Insumos',
    })
    const insumosId = state.ledger![state.ledger!.length - 1]!.id
    state = appendLedgerEntry(state, {
      kind: 'expense_refund',
      effectiveDateISO: '2026-12-07',
      recordedDateISO: '2026-12-07',
      amount: 100_000,
      pocketDeltas: { operating: 100_000 },
      title: 'Devolución insumos',
      category: 'Insumos',
      sourceRecordId: insumosId,
    })

    const summary = computeBusinessMonthSummary(state, '2026-12-30')
    expect(summary.expense).toBe(400_000)
    expect(summary.byCategory).toEqual([{ category: 'Insumos', kind: 'expense', amount: 400_000 }])
  })

  it('computes annual P&G with month-by-month breakdown and exports accountant CSV', () => {
    let state = createEmptyFinancialState('2026-12-30')
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2025-11-10',
      recordedDateISO: '2025-11-10',
      amount: 900_000,
      pocketDeltas: { operating: 900_000 },
      title: 'Venta 2025',
      category: 'Ventas',
    })
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-01-15',
      recordedDateISO: '2026-01-15',
      amount: 2_000_000,
      pocketDeltas: { operating: 2_000_000 },
      title: 'Ventas enero',
      category: 'Ventas',
    })
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-01-20',
      recordedDateISO: '2026-01-20',
      amount: -800_000,
      pocketDeltas: { operating: -800_000 },
      title: 'Nómina enero',
      category: 'Nómina',
    })
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-06-10',
      recordedDateISO: '2026-06-10',
      amount: 3_000_000,
      pocketDeltas: { operating: 3_000_000 },
      title: 'Ventas junio',
      category: 'Ventas',
    })
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-06-15',
      recordedDateISO: '2026-06-15',
      amount: -500_000,
      pocketDeltas: { operating: -500_000 },
      title: 'Retiro junio',
      category: 'Retiro del dueño',
    })

    const yearly = computeBusinessYearSummary(state, 2026)
    expect(yearly.availableYears).toEqual([2026, 2025])
    expect(yearly.income).toBe(5_000_000)
    expect(yearly.expense).toBe(1_300_000)
    expect(yearly.operatingMargin).toBe(3_700_000)
    expect(yearly.marginPct).toBe(74)
    expect(yearly.payrollExpense).toBe(800_000)
    expect(yearly.ownerDraws).toBe(500_000)
    expect(yearly.months.map((m) => m.monthKey)).toEqual(['2026-06', '2026-01'])

    const { csv, suggestedFileName } = buildBusinessYearCsv(yearly, {
      businessName: 'Panadería Sol',
    })
    expect(suggestedFileName).toBe('resumen-negocio-2026.csv')
    expect(csv.startsWith('\uFEFF')).toBe(true)
    const janIdx = csv.indexOf('Mes 2026-01')
    const junIdx = csv.indexOf('Mes 2026-06')
    expect(janIdx).toBeGreaterThan(-1)
    expect(junIdx).toBeGreaterThan(janIdx)
    expect(csv).toContain('Categoría anual,Ventas,Ingreso,5000000')
  })
})
