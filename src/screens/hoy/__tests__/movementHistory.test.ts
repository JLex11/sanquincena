import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../domain/backup'
import { appendLedgerEntry } from '../../../domain/ledger'
import {
  recordCollectionSplit,
  reverseReceivableCollectionInState,
  upsertReceivableInState,
} from '../../../domain/receivable'
import { buildRuleOccurrenceEvent } from '../../../domain/ruleOccurrence'
import {
  duplicateGroups,
  filterHistory,
  hasMovementHistory,
  movementHistory,
} from '../movementHistory'
import { todayActivity } from '../todayActivity'

const today = '2026-12-15'
test('la devolución se ve en su fecha y reduce la compra sin inflar ingresos', () => {
  const paid = appendLedgerEntry(createEmptyFinancialState(today), {
    kind: 'rule_payment',
    title: 'Café',
    category: 'Alimentación',
    amount: -18000,
    pocketDeltas: { operating: -18000 },
    effectiveDateISO: today,
    recordedDateISO: today,
  })
  const state = appendLedgerEntry(paid, {
    kind: 'expense_refund',
    title: 'Devolución · Café',
    category: 'Alimentación',
    amount: 7000,
    pocketDeltas: { operating: 7000 },
    effectiveDateISO: today,
    recordedDateISO: today,
    sourceRecordId: paid.ledger!.at(-1)!.id,
  })
  const summary = filterHistory(movementHistory(state, today, []), 'all', '')
  expect(summary.income).toBe(0)
  expect(summary.expenses).toBe(11000)
  expect(summary.rows.find((row) => row.refund)?.refund).toBe(7000)
})

for (const extraIncome of [0, 10000]) {
  test(`un cobro agrupado se busca y revierte completo con ${extraIncome} de ingreso extra`, () => {
    const initial = createEmptyFinancialState(today)
    const common = {
      debtor: 'Danilo',
      expectedDateISO: today,
      includedInProjection: true,
      collected: false,
    }
    initial.receivables = [
      { ...common, id: 'a', title: 'Viaje', amount: 300000 },
      { ...common, id: 'b', title: 'Médico', amount: 120000 },
    ]
    const amount = 420000 + extraIncome
    const result = recordCollectionSplit(
      initial,
      {
        amount,
        dateISO: today,
        affectsCash: true,
        allocations: initial.receivables.map((row) => ({
          receivableId: row.id,
          amount: row.amount,
        })),
        extraIncome: extraIncome || undefined,
      },
      'split:danilo',
    )
    if (!result.ok) throw new Error(result.error)
    const history = movementHistory(result.state, today, [])
    expect(history.rows).toHaveLength(1)
    expect(history.rows[0]?.breakdown).toEqual([
      { id: 'account:a', receivableId: 'a', title: 'Viaje', amount: 300000 },
      { id: 'account:b', receivableId: 'b', title: 'Médico', amount: 120000 },
      ...(extraIncome ? [{ id: 'extra', title: 'Ingreso extra', amount: extraIncome }] : []),
    ])
    for (const term of ['', 'Danilo', 'medico', 'viaje']) {
      const summary = filterHistory(history, 'all', term)
      expect(summary.rows.map((r) => r.amount)).toEqual([amount])
      expect(summary.income).toBe(extraIncome)
    }
    const activity = todayActivity(result.state, [], today)
    expect(activity).toHaveLength(1)
    expect(activity[0]).toMatchObject({
      debtorKey: 'danilo',
      commitment: { title: 'Cobro de Danilo', direction: 'in', amount },
    })
    const reversal = reverseReceivableCollectionInState(
      result.state,
      'b',
      result.collectionId,
      today,
    )
    if (!reversal.ok) throw new Error(reversal.error)
    expect(hasMovementHistory(reversal.state, today)).toBe(false)
    expect(todayActivity(reversal.state, [], today)).toEqual([])
    expect(movementHistory(reversal.state, today, []).rows).toEqual([])
  })
}

test('el dinero prestado se ve en ambas vistas sin aumentar consumo ni quedar marcado como pendiente', () => {
  const { state } = upsertReceivableInState(
    createEmptyFinancialState(today),
    'viaje',
    { title: 'Viaje', debtor: 'Danilo', amount: 220000, expectedDateISO: today, collected: false },
    { deductFromOperating: true, todayISO: today },
  )
  const withLunch = appendLedgerEntry(state, { ...lunch, effectiveDateISO: today })
  const history = movementHistory(withLunch, today, [])
  const filtered = filterHistory(history, 'all', 'Danilo')
  expect(filtered.rows).toHaveLength(1)
  expect(filtered.rows[0]).toMatchObject({
    title: 'Préstamo a Danilo',
    category: 'Viaje',
    amount: -220000,
    receivableId: 'viaje',
  })
  expect(filtered.expenses).toBe(0)
  expect(filterHistory(history, 'all', '')).toMatchObject({ income: 0, expenses: 18000 })
  expect(todayActivity(withLunch, [], today)[0]).toMatchObject({
    commitment: {
      title: 'Préstamo a Danilo',
      amount: 220000,
      direction: 'out',
      receivableId: 'viaje',
    },
  })
})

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

test('combina palabras, fechas y montos COP sin confundir el signo ni el período', () => {
  const initial = createEmptyFinancialState(today)
  initial.pockets[0]!.name = 'Nequi'
  let state = appendLedgerEntry(initial, lunch)
  state = appendLedgerEntry(state, {
    ...lunch,
    amount: -180000,
    occurrenceKey: 'large:2026-11-29',
    pocketDeltas: { operating: -180000 },
  })
  state = appendLedgerEntry(state, {
    ...lunch,
    title: 'Venta',
    category: 'Ingresos',
    occurrenceKey: `sale:${today}`,
    effectiveDateISO: today,
    amount: 18000,
    pocketDeltas: { operating: 18000 },
  })
  const history = movementHistory(state, today, [])
  for (const query of [
    'nequi ALMUERZO $18.000',
    'comida 18000',
    '18,000 noviembre',
    '-$ 18.000',
    '−18000',
  ]) {
    expect(filterHistory(history, 'all', query)).toMatchObject({ expenses: 18000, income: 0 })
  }
  expect(filterHistory(history, 'all', '+$18.000')).toMatchObject({ expenses: 0, income: 18000 })
  expect(filterHistory(history, { startISO: today, endISO: today }, '18.000')).toMatchObject({
    expenses: 0,
    income: 18000,
    outside: 1,
  })
  expect(filterHistory(history, '2026-12', '')).toMatchObject({ outside: 0 })
})

test('la revisión solo junta registros visibles con acceso al detalle', () => {
  const rows = movementHistory(
    appendLedgerEntry(createEmptyFinancialState(today), lunch),
    today,
    [],
  ).rows
  const a = { ...rows[0]!, id: 'a', occurrenceKey: 'one' }
  const b = { ...a, id: 'b', occurrenceKey: 'two' }
  const groups = [['b', 'a']]
  expect(duplicateGroups([a, b], groups)).toEqual([[b, a]])
  expect(duplicateGroups([b], groups)).toEqual([])
  expect(duplicateGroups([a, { ...b, occurrenceKey: undefined }], groups)).toEqual([])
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
