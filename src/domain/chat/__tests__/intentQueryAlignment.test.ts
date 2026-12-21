import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { appendLedgerEntry } from '../../ledger'
import { projectCashFlow } from '../../projection'
import type { Budget, FinancialState } from '../../types'
import { interpretChatMessage } from '../interpret'
import type { QueryKind, TriageSnapshot } from '../query/types'
import type { ChatIntent } from '../types'

const TODAY = '2026-12-21'

function createFixture(withExpenses = true) {
  let state: FinancialState = createEmptyFinancialState(TODAY)
  state.initialized = true
  if (withExpenses) {
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-03',
      recordedDateISO: '2026-12-03',
      amount: -50_000,
      pocketDeltas: { operating: -50_000 },
      title: 'Bus',
      category: 'Transporte',
    })
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-08',
      recordedDateISO: '2026-12-08',
      amount: -220_000,
      pocketDeltas: { operating: -220_000 },
      title: 'Mercado grande',
      category: 'Comida',
    })
  }
  const projection = projectCashFlow(state, {
    startDateISO: TODAY,
    horizonDays: 365,
  })
  const triage: TriageSnapshot = {
    inboxLoaded: true,
    receiptsLoaded: true,
    inbox: [],
    receipts: [],
  }
  const run = (text: string) =>
    interpretChatMessage(text, {
      state,
      todayISO: TODAY,
      projection,
      triage,
      budgets: [{ category: 'Comida', monthlyLimit: 500_000 } satisfies Budget],
    })
  return { state, projection, triage, run }
}

describe('intent and query parser alignment (end-to-end)', () => {
  const { run } = createFixture(true)
  const empty = createFixture(false)

  test('routes all largest_expense phrasings through interpretChatMessage', () => {
    const phrases = [
      'mayor gasto',
      'mayor gasto este mes',
      'mayor gasto del mes',
      'gasto mas grande',
      'compra mas grande',
      'mayor compra',
      'gasto mas costoso',
      'compra mas costosa',
      'gasto mas alto',
      'lo mas caro',
      'que fue lo mas caro',
      'lo que mas gaste',
      'cual es mi mayor gasto',
      'cual es el gasto mas grande',
      'cual fue mi mayor gasto',
      '¿mayor gasto?',
    ]
    for (const phrase of phrases) {
      const result = run(phrase)
      expect(result.parsed.intent).toBe('query_movements')
      expect(result.query?.kind).toBe('movements')
      expect(result.query?.measure).toBe('largest_expense')
      expect(result.candidates).toEqual([])
      expect(result.answer?.kind).toBe('metric')
      if (result.answer?.kind === 'metric') {
        expect(result.answer.title).toBe('Gasto más grande')
        expect(result.answer.amount).toBe(220_000)
      }
    }
    const card = run('mayor gasto con tarjeta')
    expect(card.parsed.intent).toBe('query_movements')
    expect(card.query?.kind).toBe('movements')
    expect(card.query?.measure).toBe('largest_expense')
    expect(card.query?.category).toBe('Deudas')
    expect(card.candidates).toEqual([])
  })

  test('clarifies when period has no expenses for largest_expense', () => {
    const result = empty.run('mayor gasto')
    expect(result.parsed.intent).toBe('query_movements')
    expect(result.query?.measure).toBe('largest_expense')
    expect(result.answer?.kind).toBe('clarify')
    if (result.answer?.kind === 'clarify') {
      expect(result.answer.title).toBe('Sin movimientos')
    }
  })

  test('routes all average_daily phrasings through interpretChatMessage', () => {
    const phrases = [
      'promedio diario',
      'promedio por dia',
      'promedio al dia',
      'gasto al dia',
      'gasto diario',
      'gasto por dia',
      'cual es mi promedio diario de gastos este mes',
    ]
    for (const phrase of phrases) {
      const result = run(phrase)
      expect(result.parsed.intent).toBe('query_movements')
      expect(result.query?.kind).toBe('movements')
      expect(result.query?.measure).toBe('average_daily')
      expect(result.candidates).toEqual([])
    }
  })

  test('routes savings queries while keeping savings transfers intact', () => {
    for (const phrase of [
      'ahorro este mes',
      'ahorro del mes',
      'ahorros del mes',
      'ahorro al mes',
      'he ahorrado',
    ]) {
      const result = run(phrase)
      expect(result.parsed.intent).toBe('query_movements')
      expect(result.query?.measure).toBe('savings')
      expect(result.candidates).toEqual([])
    }

    for (const phrase of ['ahorre 50 mil', 'ahorro 200 mil', 'ahorrar 200 mil']) {
      const result = run(phrase)
      expect(result.parsed.intent).toBe('transfer_pockets')
      expect(result.query).toBeUndefined()
    }
  })

  test('routes safe_to_spend phrasings without question marks', () => {
    for (const phrase of [
      'me queda libre',
      'queda libre',
      'disponible hoy',
      'disponible esta quincena',
      'disponible para gastar',
      'libre para gastar',
      'tengo disponible',
      'me queda disponible',
      'disponible diario',
    ]) {
      const result = run(phrase)
      expect(result.parsed.intent).toBe('query_balance')
      expect(result.query?.kind).toBe('safe_to_spend')
      expect(result.candidates).toEqual([])
    }
  })

  test('routes inbox and receipt triage queries without question marks', () => {
    for (const phrase of [
      'bandeja',
      'bandeja de entrada',
      'mensajes pendientes',
      'mensajes por revisar',
    ]) {
      const result = run(phrase)
      expect(result.parsed.intent).toBe('query_inbox')
      expect(result.query?.kind).toBe('inbox')
      expect(result.candidates).toEqual([])
    }

    for (const phrase of [
      'comprobantes pendientes',
      'comprobantes por revisar',
      'recibos por revisar',
      'facturas por revisar',
    ]) {
      const result = run(phrase)
      expect(result.parsed.intent).toBe('query_receipts')
      expect(result.query?.kind).toBe('receipts')
      expect(result.candidates).toEqual([])
    }
  })

  test('routes upcoming, balance, debts, receivables, budgets, payroll, yields and projection', () => {
    const cases: Array<[string, ChatIntent, QueryKind]> = [
      ['proximos pagos', 'query_upcoming', 'upcoming'],
      ['proximo pago', 'query_upcoming', 'upcoming'],
      ['que se viene', 'query_upcoming', 'upcoming'],
      ['sigue pendiente', 'query_upcoming', 'upcoming'],
      ['pagos pendientes', 'query_upcoming', 'upcoming'],
      ['pendientes', 'query_upcoming', 'upcoming'],
      ['balance', 'query_balance', 'balance'],
      ['mis cuotas', 'query_debts', 'debts'],
      ['cobros', 'query_receivables', 'receivables'],
      ['cuentas por cobrar', 'query_receivables', 'receivables'],
      ['presupuesto', 'query_movements', 'budgets'],
      ['presupuesto de comida', 'query_movements', 'budgets'],
      ['prima de junio', 'query_movements', 'payroll'],
      ['rentabilidad', 'query_movements', 'yields'],
      ['me rentan mis ahorros', 'query_movements', 'yields'],
      ['como me va', 'query_projection', 'projection'],
      ['donde gaste mas', 'query_movements', 'breakdown'],
    ]
    for (const [phrase, expectedIntent, expectedKind] of cases) {
      const result = run(phrase)
      expect(result.parsed.intent).toBe(expectedIntent)
      expect(result.query?.kind).toBe(expectedKind)
      expect(result.candidates).toEqual([])
    }
  })

  test('splits chained payment and largest_expense query into two steps', () => {
    const result = run('pague 50 mil y cual es mi mayor gasto')
    expect(result.steps?.length).toBe(2)
    expect(result.query?.kind).toBe('movements')
    expect(result.query?.measure).toBe('largest_expense')
  })

  test('keeps real registrations, commitments and bare nouns out of query lane', () => {
    const nonQueries = [
      'gaste 50 mil en comida',
      'pague el arriendo',
      'debo pagar el arriendo',
      'tengo que pagar el arriendo',
      'arriendo',
      'cafe',
      'deuda 500 mil',
      'me deben 350 mil',
      'prima 2 millones',
      'me llego la prima de junio 2 millones',
    ]
    for (const phrase of nonQueries) {
      const result = run(phrase)
      expect(result.query).toBeUndefined()
      expect(result.parsed.intent.startsWith('query_')).toBe(false)
    }
  })
})
