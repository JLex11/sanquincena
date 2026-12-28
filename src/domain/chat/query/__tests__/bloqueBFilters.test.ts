import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../backup'
import { applyCloudChatFallback } from '../../../cloudAssistant/chatFallback'
import { parseAndValidateCloudOutput } from '../../../cloudAssistant/contract'
import { appendLedgerEntry } from '../../../ledger'
import { projectCashFlow } from '../../../projection'
import type { FinancialState } from '../../../types'
import { interpretChatMessage } from '../../interpret'
import { buildBoundAnswer } from '../engine'

const TODAY = '2026-12-27'

function makeState(): FinancialState {
  let state = createEmptyFinancialState(TODAY)
  state.initialized = true
  state.pockets = [
    { id: 'operating', name: 'Operativa', balance: 2_000_000, rateEA: 0, createdAtISO: TODAY },
  ]
  state.rules = [
    {
      id: 'rule-arriendo',
      title: 'Arriendo',
      kind: 'expense',
      amount: 1_200_000,
      frequency: 'monthly',
      startDateISO: '2026-12-01',
      dayOfMonth: 1,
      pocketId: 'operating',
      category: 'Vivienda',
      active: true,
    },
    {
      id: 'rule-rappi',
      title: 'Rappi Almuerzo',
      kind: 'expense',
      amount: 35_000,
      frequency: 'once',
      startDateISO: '2026-12-10',
      pocketId: 'operating',
      category: 'Comida',
      active: true,
    },
  ]
  state.debts = [
    {
      id: 'debt-nu',
      name: 'Tarjeta Nu',
      kind: 'credit_card',
      balance: 850_000,
      monthlyPayment: 250_000,
      cutoffDay: 1,
      paymentDay: 15,
      annualRateEA: 0.28,
      extraPayments: [],
      active: true,
      scheduleStartDateISO: '2026-12-01',
    },
  ]
  state.receivables = [
    {
      id: 'rec-juan-1',
      debtor: 'Juan',
      title: 'Almuerzo',
      amount: 45_000,
      expectedDateISO: '2026-12-29',
      includedInProjection: false,
      collected: false,
    },
    {
      id: 'rec-juan-2',
      debtor: 'Juan',
      title: 'Taxi',
      amount: 20_000,
      expectedDateISO: '2027-01-05',
      includedInProjection: false,
      collected: false,
    },
  ]

  state = appendLedgerEntry(state, {
    kind: 'rule_payment',
    sourceId: 'rule-arriendo',
    effectiveDateISO: '2026-12-02',
    recordedDateISO: '2026-12-02',
    amount: -1_200_000,
    pocketDeltas: { operating: -1_200_000 },
    title: 'Arriendo',
    category: 'Vivienda',
  })
  state = appendLedgerEntry(state, {
    kind: 'rule_payment',
    sourceId: 'rule-rappi',
    effectiveDateISO: '2026-12-10',
    recordedDateISO: '2026-12-10',
    amount: -40_000,
    pocketDeltas: { operating: -40_000 },
    title: 'Rappi',
    category: 'Comida',
  })
  state = appendLedgerEntry(state, {
    kind: 'rule_payment',
    sourceId: 'rule-rappi',
    effectiveDateISO: '2026-12-15',
    recordedDateISO: '2026-12-15',
    amount: -60_000,
    pocketDeltas: { operating: -60_000 },
    title: 'Rappi',
    category: 'Comida',
  })
  state = appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: '2026-12-18',
    recordedDateISO: '2026-12-18',
    amount: -25_000,
    pocketDeltas: { operating: -25_000 },
    title: 'El Corral',
    category: 'Comida',
  })
  state = appendLedgerEntry(state, {
    kind: 'debt_payment',
    sourceId: 'debt-nu',
    effectiveDateISO: '2026-12-20',
    recordedDateISO: '2026-12-20',
    amount: -250_000,
    pocketDeltas: { operating: -250_000 },
    title: 'Pago Tarjeta Nu',
    category: 'Deudas',
  })
  return state
}

const THIS_MONTH = {
  id: 'this_month' as const,
  startISO: '2026-12-01',
  endISO: TODAY,
  label: 'Diciembre',
  direction: 'current' as const,
}

describe('Bloque B — merchant breakdown, filters, top N, and enriched captions', () => {
  test('groups breakdown by merchant globally and scoped to category', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 60 })

    const global = buildBoundAnswer(
      {
        kind: 'breakdown',
        grouping: 'merchant',
        movementKind: 'expense',
        period: THIS_MONTH,
        scope: 'paid',
      },
      state,
      TODAY,
      projection,
    )
    expect(global.kind).toBe('breakdown')
    if (global.kind === 'breakdown') {
      expect(global.title).toBe('Por comercio')
      expect(global.caption).toContain('comercios')
      expect(global.rows[0]?.label).toBe('Arriendo')
      expect(global.rows[0]?.filter.search).toBe('Arriendo')
      expect(global.rows[0]?.filter.category).toBeUndefined()
    }

    const comida = buildBoundAnswer(
      {
        kind: 'breakdown',
        grouping: 'merchant',
        movementKind: 'expense',
        category: 'Comida',
        period: THIS_MONTH,
        scope: 'paid',
      },
      state,
      TODAY,
      projection,
    )
    expect(comida.kind).toBe('breakdown')
    if (comida.kind === 'breakdown') {
      expect(comida.title).toBe('Por comercio · Alimentación')
      expect(comida.rows.map((row) => [row.label, row.amount])).toEqual([
        ['Rappi', 100_000],
        ['El Corral', 25_000],
      ])
    }
  })

  test('supports minAmount, maxAmount, sortBy amount + limit, sourceFilter, and excludeCategory', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 60 })

    const minFiltered = buildBoundAnswer(
      {
        kind: 'events',
        movementKind: 'expense',
        minAmount: 50_000,
        period: THIS_MONTH,
        scope: 'paid',
      },
      state,
      TODAY,
      projection,
    )
    expect(minFiltered.kind).toBe('events')
    if (minFiltered.kind === 'events') {
      expect(minFiltered.events.every((e) => e.amount >= 50_000)).toBe(true)
      expect(minFiltered.events).toHaveLength(3)
    }

    const maxFiltered = buildBoundAnswer(
      {
        kind: 'movements',
        movementKind: 'expense',
        maxAmount: 40_000,
        period: THIS_MONTH,
        scope: 'paid',
      },
      state,
      TODAY,
      projection,
    )
    expect(maxFiltered.kind).toBe('metric')
    if (maxFiltered.kind === 'metric') {
      expect(maxFiltered.amount).toBe(65_000)
    }

    const top2 = buildBoundAnswer(
      {
        kind: 'events',
        movementKind: 'expense',
        sortBy: 'amount',
        limit: 2,
        period: THIS_MONTH,
        scope: 'paid',
      },
      state,
      TODAY,
      projection,
    )
    expect(top2.kind).toBe('events')
    if (top2.kind === 'events') {
      expect(top2.events.map((e) => e.amount)).toEqual([1_200_000, 250_000])
      expect(top2.total).toBe(1_450_000)
      expect(top2.hasMore).toBe(true)
    }

    const recurring = buildBoundAnswer(
      {
        kind: 'movements',
        movementKind: 'expense',
        sourceFilter: 'recurring',
        period: THIS_MONTH,
        scope: 'paid',
      },
      state,
      TODAY,
      projection,
    )
    expect(recurring.kind).toBe('metric')
    if (recurring.kind === 'metric') expect(recurring.amount).toBe(1_200_000)

    const once = buildBoundAnswer(
      {
        kind: 'movements',
        movementKind: 'expense',
        sourceFilter: 'once',
        period: THIS_MONTH,
        scope: 'paid',
      },
      state,
      TODAY,
      projection,
    )
    expect(once.kind).toBe('metric')
    if (once.kind === 'metric') expect(once.amount).toBe(125_000)

    const debt = buildBoundAnswer(
      {
        kind: 'movements',
        movementKind: 'expense',
        sourceFilter: 'debt',
        period: THIS_MONTH,
        scope: 'paid',
      },
      state,
      TODAY,
      projection,
    )
    expect(debt.kind).toBe('metric')
    if (debt.kind === 'metric') expect(debt.amount).toBe(250_000)

    const withoutVivienda = buildBoundAnswer(
      {
        kind: 'movements',
        movementKind: 'expense',
        excludeCategory: 'Vivienda',
        period: THIS_MONTH,
        scope: 'paid',
      },
      state,
      TODAY,
      projection,
    )
    expect(withoutVivienda.kind).toBe('metric')
    if (withoutVivienda.kind === 'metric') expect(withoutVivienda.amount).toBe(375_000)
  })

  test('enriches single-debt and single-debtor receivable captions', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 60 })

    const singleDebt = buildBoundAnswer({ kind: 'debts', debtName: 'Nu' }, state, TODAY, projection)
    expect(singleDebt.kind).toBe('debts')
    if (singleDebt.kind === 'debts') {
      expect(singleDebt.caption).toContain('Cuota')
      expect(singleDebt.caption).toContain('28% EA')
      expect(singleDebt.caption).toContain('Día 15')
    }

    const singleDebtor = buildBoundAnswer(
      { kind: 'receivables', search: 'Juan' },
      state,
      TODAY,
      projection,
    )
    expect(singleDebtor.kind).toBe('receivables')
    if (singleDebtor.kind === 'receivables') {
      expect(singleDebtor.caption).toContain('Próximo')
    }
  })

  test('parses Bloque B queries end-to-end from natural Spanish phrases', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 60 })

    const merchants = interpretChatMessage('en qué comercios gasté más este mes?', {
      state,
      todayISO: TODAY,
      projection,
    })
    expect(merchants.query?.kind).toBe('breakdown')
    expect(merchants.query?.grouping).toBe('merchant')

    const top3 = interpretChatMessage('mis 3 gastos más grandes este mes', {
      state,
      todayISO: TODAY,
      projection,
    })
    expect(top3.query?.kind).toBe('events')
    expect(top3.query?.limit).toBe(3)
    expect(top3.query?.sortBy).toBe('amount')

    const over50k = interpretChatMessage('gastos mayores a 50k este mes', {
      state,
      todayISO: TODAY,
      projection,
    })
    expect(over50k.query?.kind).toBe('events')
    expect(over50k.query?.minAmount).toBe(50_000)

    const hormiga = interpretChatMessage('gastos puntuales este mes', {
      state,
      todayISO: TODAY,
      projection,
    })
    expect(hormiga.query?.sourceFilter).toBe('once')

    const excluded = interpretChatMessage('cuánto gasté este mes sin contar vivienda?', {
      state,
      todayISO: TODAY,
      projection,
    })
    expect(excluded.query?.excludeCategory).toBe('Vivienda')
    expect(excluded.query?.category).toBeUndefined()
  })

  test('validates and routes new Bloque B fields through cloud contract and fallback', () => {
    const state = makeState()
    const validated = parseAndValidateCloudOutput({
      kind: 'query',
      query: {
        queryKind: 'events',
        periodPreset: 'this_month',
        movementKind: 'expense',
        grouping: 'merchant',
        minAmount: 50_000,
        maxAmount: 500_000,
        limit: 5,
        sortBy: 'amount',
        sourceFilter: 'once',
        excludeCategory: 'Vivienda',
      },
    })
    expect(validated.ok).toBe(true)
    if (!validated.ok) return

    const base = interpretChatMessage('top gastos', { state, todayISO: TODAY })
    const routed = applyCloudChatFallback(validated.data, base, {
      rawText: 'top gastos',
      state,
      todayISO: TODAY,
    })
    expect(routed?.query?.grouping).toBe('merchant')
    expect(routed?.query?.minAmount).toBe(50_000)
    expect(routed?.query?.maxAmount).toBe(500_000)
    expect(routed?.query?.limit).toBe(5)
    expect(routed?.query?.sortBy).toBe('amount')
    expect(routed?.query?.sourceFilter).toBe('once')
    expect(routed?.query?.excludeCategory).toBe('Vivienda')
  })

  test('follow-ups preserve, switch, and clear Bloque B filters', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 60 })

    const top3 = interpretChatMessage('mis 3 gastos más grandes este mes', {
      state,
      todayISO: TODAY,
      projection,
    })
    expect(top3.query?.limit).toBe(3)
    const top3Prev = interpretChatMessage('y el mes pasado?', {
      state,
      todayISO: TODAY,
      projection,
      lastQuery: top3.query,
    })
    expect(top3Prev.query?.limit).toBe(3)
    expect(top3Prev.query?.sortBy).toBe('amount')
    expect(top3Prev.query?.period?.id).toBe('last_month')

    const baseExpenses = interpretChatMessage('gastos este mes', {
      state,
      todayISO: TODAY,
      projection,
    })
    const byMerchant = interpretChatMessage('por comercio', {
      state,
      todayISO: TODAY,
      projection,
      lastQuery: baseExpenses.query,
    })
    expect(byMerchant.query?.kind).toBe('breakdown')
    expect(byMerchant.query?.grouping).toBe('merchant')

    const backToCat = interpretChatMessage('por categoría', {
      state,
      todayISO: TODAY,
      projection,
      lastQuery: byMerchant.query,
    })
    expect(backToCat.query?.kind).toBe('breakdown')
    expect(backToCat.query?.grouping).toBe('category')

    const excluded = interpretChatMessage('sin contar vivienda', {
      state,
      todayISO: TODAY,
      projection,
      lastQuery: baseExpenses.query,
    })
    expect(excluded.query?.excludeCategory).toBe('Vivienda')

    const over50k = interpretChatMessage('mayores a 50k', {
      state,
      todayISO: TODAY,
      projection,
      lastQuery: baseExpenses.query,
    })
    expect(over50k.query?.minAmount).toBe(50_000)

    const onceOnly = interpretChatMessage('solo puntuales', {
      state,
      todayISO: TODAY,
      projection,
      lastQuery: baseExpenses.query,
    })
    expect(onceOnly.query?.sourceFilter).toBe('once')

    const cleared = interpretChatMessage('todos', {
      state,
      todayISO: TODAY,
      projection,
      lastQuery: over50k.query,
    })
    expect(cleared.query?.minAmount).toBeUndefined()
  })
})
