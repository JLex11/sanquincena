import { expect, test } from 'bun:test'
import type { LedgerEntry } from '../../../domain/types'
import { vehicleNetSpent } from '../../../domain/vehicles'
import { motoBudgetComparison, motoSpending } from '../motoSpending'

const today = '2024-03-15'
function entry(id: string, amount: number, options: Partial<LedgerEntry> = {}): LedgerEntry {
  return {
    id,
    amount,
    title: id,
    kind: 'rule_payment',
    category: 'Moto',
    vehicleId: 'moto',
    effectiveDateISO: today,
    recordedDateISO: today,
    pocketDeltas: {},
    cashAffected: true,
    ...options,
  }
}

test('compara solo el gasto habitual contra todas las partidas de su tipo, incluso pendientes', () => {
  const rules = [
    { id: 'a', vehicleExpenseKind: 'gasolina' },
    { id: 'b', vehicleExpenseKind: 'gasolina' },
    { id: 'c', vehicleExpenseKind: 'gasolina' },
    { id: 'único', vehicleExpenseKind: 'gasolina' },
    { id: 'taller', vehicleExpenseKind: 'mantenimiento' },
  ] as const
  const budgetItems = [
    { ruleId: 'a', amount: 100 },
    { ruleId: 'b', amount: 200 },
    { ruleId: 'c', amount: 300 },
    { ruleId: 'taller', amount: 900 },
  ]
  const { rows } = motoSpending(
    [
      entry('pago a', -70, { sourceId: 'a', vehicleExpenseKind: 'gasolina' }),
      entry('pago b', -80, { sourceId: 'b', vehicleExpenseKind: 'gasolina' }),
      entry('único', -50, { sourceId: 'único', vehicleExpenseKind: 'gasolina' }),
      entry('archivado', -40, { sourceId: 'inactivo', vehicleExpenseKind: 'gasolina' }),
      entry('anterior', -20, { sourceId: 'taller', vehicleExpenseKind: 'gasolina' }),
      entry('manual', -80, { vehicleExpenseKind: 'mantenimiento' }),
      entry('abono', 30, { kind: 'expense_refund', sourceId: 'b', vehicleExpenseKind: 'gasolina' }),
    ],
    'moto',
    today,
    'month',
  )
  expect([...motoBudgetComparison(rows, budgetItems, rules)]).toEqual([
    ['Gasolina', { spent: 150, budget: 600 }],
  ])
})

test('un pago revertido no hace comparable el gasto sin regla de la misma categoría', () => {
  const common = { sourceId: 'a', vehicleExpenseKind: 'gasolina' } as const
  const { rows } = motoSpending(
    [
      entry('pago', -70, common),
      entry('anulación', 70, { ...common, kind: 'rule_payment_reversal', reversesId: 'pago' }),
      entry('manual', -80, { vehicleExpenseKind: 'gasolina' }),
    ],
    'moto',
    today,
    'month',
  )
  expect(
    motoBudgetComparison(
      rows,
      [{ ruleId: 'a', amount: 100 }],
      [{ id: 'a', vehicleExpenseKind: 'gasolina' }],
    ).size,
  ).toBe(0)
})

test('respeta las ventanas de la ficha incluso en año bisiesto y ordena por fecha efectiva', () => {
  const ledger = [
    entry('inicio', -200, { effectiveDateISO: '2024-03-01' }),
    entry('antes', -300, { effectiveDateISO: '2023-03-15' }),
    entry('año', -400, { effectiveDateISO: '2023-03-16' }),
    entry('otra', -500, { vehicleId: 'otra' }),
    entry('mañana', -600, { effectiveDateISO: '2024-03-16' }),
    entry('hoy', -700),
    entry('cero', 0),
  ]
  const month = motoSpending(ledger, 'moto', today, 'month')
  const year = motoSpending(ledger, 'moto', today, 'year')
  expect(month.positiveTotal).toBe(vehicleNetSpent(ledger, 'moto', '2024-03-01', today))
  expect(year.positiveTotal).toBe(vehicleNetSpent(ledger, 'moto', '2023-03-16', today))
  expect(month.rows[0]?.entries.map((e) => e.id)).toEqual(['hoy', 'inicio'])
  expect(year.rows[0]?.entries.map((e) => e.id)).toEqual(['hoy', 'inicio', 'año'])
  expect(ledger[0]?.id).toBe('inicio')
})

test('integra las etiquetas históricas y evita filtrar el historial por una categoría ambigua', () => {
  const { rows } = motoSpending(
    [
      entry('anterior', -50, { category: 'Gasolina' }),
      entry('nuevo', -200, { vehicleExpenseKind: 'gasolina' }),
      entry('sin categoría', -100, { category: '' }),
      entry('taller', -150, { vehicleExpenseKind: 'mantenimiento' }),
    ],
    'moto',
    today,
    'month',
  )
  expect(rows.map((r) => [r.label, r.share, r.singleCategory])).toEqual([
    ['Gasolina', '50 %', undefined],
    ['Mantenimiento', '30 %', 'Moto'],
    ['Moto', '20 %', undefined],
  ])
  expect(rows[0]?.kind).toBe('gasolina')
})

test('descuenta reversiones y separa los saldos a favor del reparto', () => {
  const ledger = [
    entry('pago', -800),
    entry('ajuste', 100, { kind: 'expense_refund' }),
    entry('póliza', -500, { vehicleExpenseKind: 'soat' }),
    entry('reverso', 500, {
      vehicleExpenseKind: 'soat',
      kind: 'rule_payment_reversal',
      reversesId: 'póliza',
    }),
    entry('devolución', 300, { vehicleExpenseKind: 'seguro', kind: 'expense_refund' }),
  ]
  const { rows, positiveTotal, credits } = motoSpending(ledger, 'moto', today, 'month')
  expect(rows.map((r) => [r.label, r.net, r.share])).toEqual([
    ['Moto', 700, '100 %'],
    ['Seguro', -300, undefined],
  ])
  expect(credits).toBe(300)
  expect(positiveTotal - credits).toBe(vehicleNetSpent(ledger, 'moto', '2024-03-01', today))
})

test('un periodo vacío o solo con devoluciones no genera porcentajes', () => {
  expect(motoSpending([], 'moto', today, 'month')).toEqual({
    rows: [],
    positiveTotal: 0,
    credits: 0,
  })
  const result = motoSpending(
    [entry('abono', 300, { kind: 'expense_refund' })],
    'moto',
    today,
    'year',
  )
  expect(result.positiveTotal).toBe(0)
  expect(result.rows[0]?.share).toBeUndefined()
})
