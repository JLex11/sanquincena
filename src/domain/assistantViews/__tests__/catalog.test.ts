import { describe, expect, test } from 'bun:test'
import { ACTION_IDS, ACTIONS, DESTINATION_IDS, DESTINATIONS } from '../../assistantActions'
import type { ChatAnswer, MetricDetail } from '../../chat/query/types'
import type { ChatHandoff } from '../../chat/types'
import {
  HANDOFF_RECIPES,
  hasPayableDebtBalance,
  resolveAnswerView,
  resolveHandoff,
  resolveViewId,
  VIEW_IDS,
  VIEW_RECIPES,
} from '..'

function metric(detail?: MetricDetail): Extract<ChatAnswer, { kind: 'metric' }> {
  return {
    kind: 'metric',
    title: 'Título',
    overline: 'Overline',
    amount: 1000,
    caption: 'Caption',
    filter: {},
    ...(detail !== undefined ? { detail } : {}),
  }
}

const breakdown: ChatAnswer = {
  kind: 'breakdown',
  title: 'Desglose',
  total: 1000,
  scope: 'paid',
  rows: [],
  caption: 'Caption',
}
const trend: ChatAnswer = {
  kind: 'trend',
  title: 'Tendencia',
  scope: 'paid',
  months: [],
  caption: 'Caption',
  filter: {},
}
const comparison: ChatAnswer = {
  kind: 'comparison',
  title: 'Comparación',
  overline: 'Overline',
  current: {
    period: { startISO: '2026-12-01', endISO: '2026-12-31' },
    label: 'Dic',
    amount: 1,
    caption: '',
  },
  previous: {
    period: { startISO: '2026-11-01', endISO: '2026-11-30' },
    label: 'Nov',
    amount: 1,
    caption: '',
  },
  delta: 0,
  deltaPercent: 0,
  direction: 'equal',
  scope: 'paid',
  caption: 'Caption',
  filter: {},
}
const events: ChatAnswer = {
  kind: 'events',
  title: 'Eventos',
  events: [],
  hasMore: false,
  filter: {},
}
const projection: ChatAnswer = {
  kind: 'projection',
  title: 'Proyección',
  endBalance: 1,
  endDateISO: '2026-12-31',
  lowest: { dateISO: '2026-12-01', total: 1 },
  points: [],
  breaches: 0,
  caption: 'Caption',
}
const debts: ChatAnswer = {
  kind: 'debts',
  title: 'Deudas',
  total: 0,
  rows: [],
  caption: 'Caption',
}
const receivables: ChatAnswer = {
  kind: 'receivables',
  title: 'Por cobrar',
  total: 0,
  rows: [],
  caption: 'Caption',
}
const triageBase = { title: 'Triage', total: 0, items: [], hasMore: false, caption: 'Caption' }
const clarify: ChatAnswer = { kind: 'clarify', title: 'Aclarar', body: 'Cuerpo', suggestions: [] }

const DETAILS: MetricDetail[] = [
  { kind: 'tool', rows: [] },
  { kind: 'vehicle', rows: [] },
  { kind: 'goals', rows: [] },
  { kind: 'balance', rows: [] },
  { kind: 'movements', periodLabel: 'Dic', rows: [] },
  { kind: 'available', rows: [] },
  { kind: 'briefing', spent: 0, expected: 0, pendingCount: 0, pendingTotal: 0, status: 'OK' },
  { kind: 'simulation', scenario: 'Escenario', explanation: 'Explicación' },
  { kind: 'affordability', targetAmount: 1_000_000, baseFloor: 0, months: [] },
  {
    kind: 'net_worth',
    availableTotal: 0,
    debtsTotal: 0,
    receivablesTotal: 0,
    monthlyIncome: 0,
  },
  { kind: 'rate_comparison', rows: [] },
  {
    kind: 'income_split',
    monthlyIncome: 0,
    recurringExpenses: 0,
    debtPayments: 0,
    surplus: 0,
    surplusWithoutDebts: 0,
  },
]

describe('assistant view catalog', () => {
  test('view ids and recipes are closed and aligned', () => {
    expect(new Set(VIEW_IDS).size).toBe(VIEW_IDS.length)
    expect(Object.keys(VIEW_RECIPES).sort()).toEqual([...VIEW_IDS].sort())
    expect(VIEW_IDS).toHaveLength(23)
  })

  test('every answer variant resolves to its expected view', () => {
    expect(resolveViewId(metric())).toBe('answer.metric.generic')
    expect(resolveViewId(metric(DETAILS[0]))).toBe('answer.metric.tool')
    expect(resolveViewId(metric(DETAILS[1]))).toBe('answer.metric.vehicle')
    expect(resolveViewId(metric(DETAILS[2]))).toBe('answer.metric.goals')
    expect(resolveViewId(metric(DETAILS[3]))).toBe('answer.metric.balance')
    expect(resolveViewId(metric(DETAILS[4]))).toBe('answer.metric.movements')
    expect(resolveViewId(metric(DETAILS[5]))).toBe('answer.metric.available')
    expect(resolveViewId(metric(DETAILS[6]))).toBe('answer.metric.briefing')
    expect(resolveViewId(metric(DETAILS[7]))).toBe('answer.metric.simulation')
    expect(resolveViewId(metric(DETAILS[8]))).toBe('answer.metric.affordability')
    expect(resolveViewId(metric(DETAILS[9]))).toBe('answer.metric.net_worth')
    expect(resolveViewId(metric(DETAILS[10]))).toBe('answer.metric.rate_comparison')
    expect(resolveViewId(metric(DETAILS[11]))).toBe('answer.metric.income_split')
    expect(resolveViewId(breakdown)).toBe('answer.breakdown')
    expect(resolveViewId(trend)).toBe('answer.trend')
    expect(resolveViewId(comparison)).toBe('answer.comparison')
    expect(resolveViewId(events)).toBe('answer.events')
    expect(resolveViewId(projection)).toBe('answer.projection')
    expect(resolveViewId(debts)).toBe('answer.debts')
    expect(resolveViewId(receivables)).toBe('answer.receivables')
    expect(resolveViewId({ kind: 'inbox', ...triageBase })).toBe('answer.inbox')
    expect(resolveViewId({ kind: 'receipts', ...triageBase })).toBe('answer.receipts')
    expect(resolveViewId(clarify)).toBe('answer.clarify')
  })

  test('resolved answer keeps id and subtype correlated for narrowing', () => {
    const resolved = resolveAnswerView(metric(DETAILS[3]))
    expect(resolved.id).toBe('answer.metric.balance')
    if (resolved.id === 'answer.metric.balance') {
      expect(resolved.answer.detail.kind).toBe('balance')
      expect(resolved.answer.detail.rows).toEqual([])
    }
    const generic = resolveAnswerView(metric())
    if (generic.id === 'answer.metric.generic') {
      expect(generic.answer.detail).toBeUndefined()
    }
  })

  test('debt plan condition is a pure data predicate', () => {
    expect(hasPayableDebtBalance(debts as Extract<ChatAnswer, { kind: 'debts' }>)).toBe(false)
    const payable: ChatAnswer = {
      kind: 'debts',
      title: 'Deudas',
      total: 100,
      rows: [{ debtId: 'd1', name: 'Tarjeta', balance: 100, monthlyPayment: 10 }],
      caption: '1 deuda',
    }
    expect(hasPayableDebtBalance(payable as Extract<ChatAnswer, { kind: 'debts' }>)).toBe(true)
  })

  test('handoff recipes cover every intent and reference valid contracts', () => {
    const handoffs: ChatHandoff[] = [
      { intent: 'create_debt', label: 'deuda', prefill: { name: 'X' } },
      { intent: 'create_receivable', label: 'cobro', prefill: { debtor: 'Y' } },
      { intent: 'transfer_pockets', label: 'transferencia', prefill: { amount: 10 } },
    ]
    for (const handoff of handoffs) {
      const resolved = resolveHandoff(handoff)
      if (resolved === undefined) throw new Error('expected a resolved handoff')
      const recipe = HANDOFF_RECIPES[resolved.id]
      expect(recipe.intent).toBe(handoff.intent)
      expect(DESTINATION_IDS).toContain(recipe.formDestination)
      if (recipe.confirmAction !== undefined) expect(ACTION_IDS).toContain(recipe.confirmAction)
    }
    expect(Object.keys(HANDOFF_RECIPES)).toHaveLength(3)

    const unknown = {
      intent: 'future_intent',
      label: 'Futuro',
      prefill: {},
    } as unknown as ChatHandoff
    expect(resolveHandoff(unknown)).toBeUndefined()
  })

  test('action and destination contracts are closed', () => {
    expect(ACTION_IDS).toHaveLength(Object.keys(ACTIONS).length)
    expect(new Set(ACTION_IDS).size).toBe(ACTION_IDS.length)
    expect(new Set(DESTINATION_IDS).size).toBe(DESTINATION_IDS.length)
    for (const id of ACTION_IDS) {
      expect(ACTIONS[id].description.length).toBeGreaterThan(0)
    }
    for (const id of DESTINATION_IDS) {
      expect(DESTINATIONS[id].description.length).toBeGreaterThan(0)
    }
  })
})
