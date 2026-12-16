import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../domain/backup'
import { appendLedgerEntry } from '../../../domain/ledger'
import { buildRuleOccurrenceEvent } from '../../../domain/ruleOccurrence'
import { filterHistory, hasMovementHistory, movementHistory } from '../movementHistory'

const today = '2026-12-15'
const lunch = {
  kind: 'rule_payment',
  title: 'Almuerzo',
  amount: -18000,
  pocketDeltas: { operating: -18000 },
  category: 'Comida',
  effectiveDateISO: '2026-11-29',
  recordedDateISO: today,
  occurrenceKey: 'lunch:2026-11-29',
} as const

test('historial por fecha efectiva, sin anticipar ingresos pendientes y con búsqueda sin tildes', () => {
  const initial = createEmptyFinancialState(today)
  initial.pockets[0]!.name = 'Bancolombia'
  const state = appendLedgerEntry(initial, lunch)
  const paid = buildRuleOccurrenceEvent(
    {
      id: 'lunch',
      title: lunch.title,
      amount: 18000,
      category: 'Comida',
      frequency: 'once',
      startDateISO: lunch.effectiveDateISO,
      pocketId: 'operating',
      kind: 'expense',
      active: true,
    },
    lunch.effectiveDateISO,
  )!
  const withIncome = appendLedgerEntry(state, {
    ...lunch,
    title: 'Salario',
    amount: 1500000,
    effectiveDateISO: today,
    pocketDeltas: { operating: 1500000 },
    category: 'Ingresos',
    occurrenceKey: 'salary:2026-12-15',
  })
  const history = movementHistory(withIncome, today, [
    { ...paid, paid: true },
    { ...paid, amount: 100000, title: 'Pendiente', key: 'extra' },
  ])
  expect(history.months).toEqual(['2026-12', '2026-11'])
  expect(filterHistory(history, '2026-12', '')).toMatchObject({ expenses: 0, income: 1500000 })
  expect(filterHistory(history, 'all', '').rows.map((r) => r.title)).toEqual([
    'Salario',
    'Almuerzo',
  ])
  for (const search of ['ALMUERZO', 'alimentacion', 'comida', '  bancolombia  ']) {
    const result = filterHistory(history, '2026-11', search)
    expect(result.expenses).toBe(18000)
    expect(result.rows[0]?.occurrenceKey).toBe(lunch.occurrenceKey)
  }
})

test('permite abrir pagos anteriores a la ventana de proyección si hay registro histórico', () => {
  const state = appendLedgerEntry(createEmptyFinancialState(today), lunch)
  state.paidOccurrenceKeys[lunch.occurrenceKey] = true
  state.paidOccurrenceSnapshots = {
    [lunch.occurrenceKey]: {
      title: lunch.title,
      category: 'Transporte',
      kind: 'expense',
      amount: lunch.amount,
      pocketId: 'operating',
      scheduledDateISO: lunch.effectiveDateISO,
    },
  }
  expect(hasMovementHistory(state, today)).toBe(true)
  expect(movementHistory(state, today, []).rows[0]).toMatchObject({
    occurrenceKey: lunch.occurrenceKey,
    category: 'Transporte',
  })
})

test('excluye reversos fuera del mes, ajustes y transferencias, sin duplicar el capital de tarjeta', () => {
  let state = appendLedgerEntry(createEmptyFinancialState(today), lunch)
  const original = state.ledger![0]!
  state = appendLedgerEntry(state, {
    ...lunch,
    kind: 'rule_payment_reversal',
    effectiveDateISO: today,
    reversesId: original.id,
    amount: 18000,
    pocketDeltas: { operating: 18000 },
  })
  for (const kind of ['balance_adjustment', 'opening_balance', 'pocket_transfer'] as const)
    state = appendLedgerEntry(state, { ...lunch, kind })
  expect(hasMovementHistory(state, today)).toBe(false)
  state = appendLedgerEntry(state, {
    ...lunch,
    kind: 'card_purchase',
    cardDebtId: 'visa',
    sourceRecordId: 'order',
    cashAffected: false,
    pocketDeltas: {},
  })
  state = appendLedgerEntry(state, {
    ...lunch,
    kind: 'debt_payment',
    amount: -19000,
    coveredPurchasePrincipal: 18000,
  })
  const summary = filterHistory(movementHistory(state, today, []), 'all', '')
  expect(summary.expenses).toBe(19000)
  expect(summary.income).toBe(0)
  expect(summary.rows.map((r) => r.amount)).toEqual([-1000, -18000])
})
