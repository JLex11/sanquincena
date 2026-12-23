import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState, createSampleFinancialState } from '../backup'
import { exportMovementsCsv } from '../csvExport'

const TODAY = '2026-12-23'

describe('csvExport', () => {
  test('emits UTF-8 BOM and header row for an empty ledger', () => {
    const state = createEmptyFinancialState(TODAY)
    state.ledger = []
    const result = exportMovementsCsv(state, TODAY)

    expect(result.rowCount).toBe(0)
    expect(result.suggestedFileName).toBe('sanquincena-movimientos-2026.csv')
    expect(result.csv.startsWith('\uFEFF')).toBe(true)
    const body = result.csv.slice(1)
    expect(body).toBe(
      'Fecha,Fecha registro,Tipo,Título,Categoría,Monto,Bolsillo,Afecta saldo,ID,Reversa de,Estimada',
    )
  })

  test('escapes commas, double quotes, and newlines per RFC 4180', () => {
    const state = createEmptyFinancialState(TODAY)
    state.ledger = [
      {
        id: 'le-1',
        kind: 'rule_payment',
        effectiveDateISO: '2026-05-10',
        recordedDateISO: '2026-05-10',
        amount: -45_000,
        pocketDeltas: { operating: -45_000 },
        cashAffected: true,
        title: 'Mercado, "Éxito"\nquincena',
        category: 'Comida',
      },
    ]

    const result = exportMovementsCsv(state, TODAY)
    expect(result.rowCount).toBe(1)
    const lines = result.csv.slice(1).split('\r\n')
    expect(lines).toHaveLength(2)
    expect(lines[1]).toBe(
      '2026-05-10,2026-05-10,Movimiento,"Mercado, ""Éxito""\nquincena",Comida,-45000,Cuenta operativa,Sí,le-1,,No',
    )
  })

  test('sorts chronologically and resolves pocket names including transfers', () => {
    const state = createSampleFinancialState(TODAY)
    state.ledger = [
      {
        id: 'le-2',
        kind: 'pocket_transfer',
        effectiveDateISO: '2026-06-02',
        recordedDateISO: '2026-06-02',
        amount: 0,
        pocketDeltas: { operating: -200_000, remunerated: 200_000 },
        cashAffected: true,
        title: 'Ahorro',
        category: 'Transferencia',
      },
      {
        id: 'le-1',
        kind: 'yield_accrual',
        effectiveDateISO: '2026-06-01',
        recordedDateISO: '2026-06-01',
        amount: 12_345,
        pocketDeltas: { remunerated: 12_345 },
        cashAffected: true,
        title: 'Rendimiento',
        category: 'Rendimientos',
        estimatedDate: true,
      },
    ]

    const result = exportMovementsCsv(state, TODAY)
    const rows = result.csv.slice(1).split('\r\n').slice(1)
    expect(result.rowCount).toBe(2)
    expect(rows[0]).toContain(',Rendimiento,Rendimientos,12345,Bolsillo remunerado,Sí,le-1,,Sí')
    expect(rows[1]).toContain(
      ',Transferencia,Ahorro,Transferencia,0,Cuenta operativa / Bolsillo remunerado,Sí,le-2,,No',
    )
  })

  test('filters by year, date range, pocketId, and categoryId', () => {
    const state = createSampleFinancialState(TODAY)
    state.ledger = [
      {
        id: 'le-1',
        kind: 'rule_payment',
        effectiveDateISO: '2025-12-30',
        recordedDateISO: '2025-12-30',
        amount: -10_000,
        pocketDeltas: { operating: -10_000 },
        cashAffected: true,
        title: 'Café 2025',
        category: 'Comida',
      },
      {
        id: 'le-2',
        kind: 'rule_payment',
        effectiveDateISO: '2026-03-10',
        recordedDateISO: '2026-03-10',
        amount: -50_000,
        pocketDeltas: { operating: -50_000 },
        cashAffected: true,
        title: 'Almuerzo',
        category: 'Comida',
      },
      {
        id: 'le-3',
        kind: 'rule_payment',
        effectiveDateISO: '2026-03-15',
        recordedDateISO: '2026-03-15',
        amount: -80_000,
        pocketDeltas: { remunerated: -80_000 },
        cashAffected: true,
        title: 'Transporte',
        category: 'Transporte',
      },
    ]

    const byYear = exportMovementsCsv(state, TODAY, { year: 2025 })
    expect(byYear.rowCount).toBe(1)
    expect(byYear.suggestedFileName).toBe('sanquincena-movimientos-2025.csv')
    expect(byYear.csv).toContain('Café 2025')

    const byRange = exportMovementsCsv(state, TODAY, {
      fromISO: '2026-03-01',
      toISO: '2026-03-12',
    })
    expect(byRange.rowCount).toBe(1)
    expect(byRange.suggestedFileName).toBe('sanquincena-movimientos-2026-03-01-2026-03-12.csv')
    expect(byRange.csv).toContain('Almuerzo')

    const byPocket = exportMovementsCsv(state, TODAY, { pocketId: 'remunerated' })
    expect(byPocket.rowCount).toBe(1)
    expect(byPocket.csv).toContain('Transporte')

    const byCategory = exportMovementsCsv(state, TODAY, { categoryId: 'comida' })
    expect(byCategory.rowCount).toBe(2)
    expect(byCategory.csv).toContain('Café 2025')
    expect(byCategory.csv).toContain('Almuerzo')
  })

  test('neutralizes spreadsheet formula prefixes on text cells without altering negative numbers', () => {
    const state = createEmptyFinancialState(TODAY)
    state.ledger = [
      {
        id: 'le-f1',
        kind: 'rule_payment',
        effectiveDateISO: '2026-05-10',
        recordedDateISO: '2026-05-10',
        amount: -12_000,
        pocketDeltas: { operating: -12_000 },
        cashAffected: true,
        title: '=SUM(A1:A2)',
        category: '+Ajuste',
      },
    ]

    const result = exportMovementsCsv(state, TODAY)
    const row = result.csv.slice(1).split('\r\n')[1]
    expect(row).toBe(
      "2026-05-10,2026-05-10,Movimiento,'=SUM(A1:A2),'+Ajuste,-12000,Cuenta operativa,Sí,le-f1,,No",
    )
  })
})
