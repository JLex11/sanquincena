import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../backup'
import { projectCashFlow } from '../../../projection'
import type { FinancialState } from '../../../types'
import { interpretChatMessage } from '../../interpret'
import { buildBoundAnswer } from '../engine'

const TODAY = '2026-12-27'

function makeState(): FinancialState {
  const state = createEmptyFinancialState(TODAY)
  state.initialized = true
  state.pockets = [
    { id: 'operating', name: 'Operativa', balance: 1_000_000, rateEA: 0, createdAtISO: TODAY },
    { id: 'nequi', name: 'Nequi', balance: 400_000, rateEA: 0, createdAtISO: TODAY },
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
    {
      id: 'debt-bancolombia',
      name: 'Bancolombia Libre',
      kind: 'loan',
      balance: 2_400_000,
      monthlyPayment: 300_000,
      cutoffDay: 1,
      paymentDay: 5,
      annualRateEA: 0.22,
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
    {
      id: 'rec-maria',
      debtor: 'María',
      title: 'Concierto',
      amount: 120_000,
      expectedDateISO: '2026-12-30',
      includedInProjection: false,
      collected: false,
    },
  ]
  state.rules = [
    {
      id: 'rule-netflix',
      title: 'Netflix',
      kind: 'expense',
      amount: 32_900,
      frequency: 'monthly',
      startDateISO: '2026-12-29',
      dayOfMonth: 29,
      pocketId: 'nequi',
      category: 'Ocio',
      active: true,
    },
    {
      id: 'rule-arriendo',
      title: 'Arriendo',
      kind: 'expense',
      amount: 1_200_000,
      frequency: 'monthly',
      startDateISO: '2026-12-30',
      dayOfMonth: 30,
      pocketId: 'operating',
      category: 'Vivienda',
      active: true,
    },
  ]
  return state
}

describe('specific query filters (Bloque A)', () => {
  test('filters debts by debtName and scopes nextPayment to matched debts', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 60 })

    const answer = buildBoundAnswer({ kind: 'debts', debtName: 'Nu' }, state, TODAY, projection)
    expect(answer.kind).toBe('debts')
    if (answer.kind === 'debts') {
      expect(answer.title).toBe('Tarjeta Nu')
      expect(answer.total).toBe(850_000)
      expect(answer.rows).toHaveLength(1)
      expect(answer.rows[0]?.debtId).toBe('debt-nu')
      expect(answer.nextPayment?.debtId).toBe('debt-nu')
    }

    const missing = buildBoundAnswer(
      { kind: 'debts', debtName: 'Davivienda' },
      state,
      TODAY,
      projection,
    )
    expect(missing.kind).toBe('clarify')
    if (missing.kind === 'clarify') {
      expect(missing.title).toBe('Sin deudas · Davivienda')
      expect(missing.suggestions[0]?.label).toBe('Ver todas las deudas')
    }
  })

  test('filters receivables by debtor or concept search', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 60 })

    const byDebtor = buildBoundAnswer(
      { kind: 'receivables', search: 'Juan' },
      state,
      TODAY,
      projection,
    )
    expect(byDebtor.kind).toBe('receivables')
    if (byDebtor.kind === 'receivables') {
      expect(byDebtor.title).toBe('Por cobrar · Juan')
      expect(byDebtor.total).toBe(65_000)
      expect(byDebtor.rows).toHaveLength(2)
    }

    const byTitle = buildBoundAnswer(
      { kind: 'receivables', search: 'concierto' },
      state,
      TODAY,
      projection,
    )
    expect(byTitle.kind).toBe('receivables')
    if (byTitle.kind === 'receivables') {
      expect(byTitle.title).toBe('Por cobrar · María')
      expect(byTitle.total).toBe(120_000)
      expect(byTitle.rows).toHaveLength(1)
    }

    const none = buildBoundAnswer(
      { kind: 'receivables', search: 'Pedro' },
      state,
      TODAY,
      projection,
    )
    expect(none.kind).toBe('clarify')
    if (none.kind === 'clarify') {
      expect(none.title).toBe('Sin cobros pendientes · Pedro')
      expect(none.suggestions[0]?.label).toBe('Ver todos los cobros')
    }
  })

  test('filters upcoming payments by search and pocketId and propagates filter fields', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 60 })

    const bySearch = buildBoundAnswer(
      { kind: 'upcoming', search: 'netflix', horizonDays: 30 },
      state,
      TODAY,
      projection,
    )
    expect(bySearch.kind).toBe('events')
    if (bySearch.kind === 'events') {
      expect(bySearch.title).toBe('Próximos pagos · netflix')
      expect(bySearch.events).toHaveLength(1)
      expect(bySearch.events[0]?.title).toBe('Netflix')
      expect(bySearch.events[0]?.pocketId).toBe('nequi')
      expect(bySearch.filter.search).toBe('netflix')
    }

    const byPocket = buildBoundAnswer(
      { kind: 'upcoming', pocketId: 'nequi', horizonDays: 30 },
      state,
      TODAY,
      projection,
    )
    expect(byPocket.kind).toBe('events')
    if (byPocket.kind === 'events') {
      expect(byPocket.events.every((event) => event.pocketId === 'nequi')).toBe(true)
      expect(byPocket.filter.pocketId).toBe('nequi')
    }

    const empty = buildBoundAnswer(
      { kind: 'upcoming', search: 'spotify', horizonDays: 30 },
      state,
      TODAY,
      projection,
    )
    expect(empty.kind).toBe('clarify')
    if (empty.kind === 'clarify') {
      expect(empty.title).toBe('Sin pagos próximos · spotify')
      expect(empty.suggestions[0]?.label).toBe('Ver todos los próximos')
    }
  })

  test('parses specific entity filters end-to-end from natural Spanish phrases', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 60 })

    const debt = interpretChatMessage('cuánto debo de la Nu?', {
      state,
      todayISO: TODAY,
      projection,
    })
    expect(debt.query?.kind).toBe('debts')
    expect(debt.query?.debtName).toBe('nu')
    if (debt.answer?.kind === 'debts') {
      expect(debt.answer.rows).toHaveLength(1)
      expect(debt.answer.rows[0]?.name).toBe('Tarjeta Nu')
    }

    const receivable = interpretChatMessage('cuánto me debe Juan?', {
      state,
      todayISO: TODAY,
      projection,
    })
    expect(receivable.query?.kind).toBe('receivables')
    expect(receivable.query?.search).toBe('juan')
    if (receivable.answer?.kind === 'receivables') {
      expect(receivable.answer.total).toBe(65_000)
    }

    const upcomingPocket = interpretChatMessage('qué pagos salen de Nequi esta semana?', {
      state,
      todayISO: TODAY,
      projection,
    })
    expect(upcomingPocket.query?.kind).toBe('upcoming')
    expect(upcomingPocket.query?.pocketId).toBe('nequi')
    if (upcomingPocket.answer?.kind === 'events') {
      expect(upcomingPocket.answer.events).toHaveLength(1)
      expect(upcomingPocket.answer.events[0]?.title).toBe('Netflix')
    }
  })
})
