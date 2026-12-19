import { describe, expect, test } from 'bun:test'
import { ACTION_IDS, ACTIONS, DESTINATION_IDS, DESTINATIONS } from '../../assistantActions'
import type { ChatAnswer, MetricDetail } from '../../chat/query/types'
import type { ChatHandoff } from '../../chat/types'
import {
  BLOCK_SOURCES,
  DATA_SOURCES,
  HANDOFF_RECIPES,
  hasPayableDebtBalance,
  resolveAnswerView,
  resolveHandoff,
  resolvePresentation,
  resolveViewId,
  VIEW_IDS,
  VIEW_RECIPES,
  validatePresentation,
} from '..'
import { presentationSchema } from '../schema'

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
    const fixtures: ChatAnswer[] = [
      metric(),
      ...DETAILS.map(metric),
      breakdown,
      trend,
      comparison,
      events,
      projection,
      debts,
      receivables,
      { kind: 'inbox', ...triageBase },
      { kind: 'receipts', ...triageBase },
      clarify,
      { kind: 'compound', title: 'Resumen', answers: [metric(), debts] },
    ]
    expect(fixtures.map(resolveViewId).sort()).toEqual([...VIEW_IDS].sort())
    for (const answer of fixtures) {
      const view = resolveAnswerView(answer)
      const recipe = resolvePresentation(view)
      expect(VIEW_RECIPES[view.id].answerKind).toBe(answer.kind)
      expect(VIEW_RECIPES[view.id].metricDetail).toBe(
        answer.kind === 'metric' ? answer.detail?.kind : undefined,
      )
      expect(validatePresentation(JSON.parse(JSON.stringify(recipe)), recipe)).toBe(true)
      for (const block of recipe.blocks) {
        expect([...BLOCK_SOURCES[block.type]]).toContain(block.source)
        expect(DATA_SOURCES[block.source].length).toBeGreaterThan(0)
      }
    }
  })

  test('binds compound blocks only to their authorized result references', () => {
    for (const answers of [
      [metric(), debts],
      [debts, clarify, events],
      [metric(), debts, clarify, events],
    ]) {
      const view = resolveAnswerView({ kind: 'compound', title: 'Resumen', answers })
      const recipe = resolvePresentation(view)
      expect([...new Set(recipe.blocks.flatMap((b) => b.inputs ?? []))].sort()).toEqual(
        answers.map((_, index) => `query.${index + 1}`),
      )
      expect(recipe.blocks.every((b) => b.source.startsWith('compound.'))).toBe(true)
      for (const blocks of [
        recipe.blocks.slice(1),
        [{ ...recipe.blocks[0], inputs: ['query.9'] }, ...recipe.blocks.slice(1)],
        [{ ...recipe.blocks[0], amount: 42 }, ...recipe.blocks.slice(1)],
        [...recipe.blocks, recipe.blocks[0]],
      ]) {
        expect(validatePresentation({ ...recipe, blocks }, recipe)).toBe(false)
      }
      expect(presentationSchema(recipe).oneOf[0]?.properties.blocks).toEqual({
        const: recipe.blocks,
      })
    }
  })

  test('derives a closed schema for the catalog and a narrower schema for one answer', () => {
    const schema = presentationSchema()
    expect(schema.properties.view.enum).toEqual(VIEW_IDS)
    expect(schema.oneOf.map((item) => item.properties.view.const)).toEqual(VIEW_IDS)
    for (const action of Object.values(schema['x-session-actions'] ?? {})) {
      expect(['query', 'navigation']).toContain(action.sideEffect)
    }
    const recipe = resolvePresentation(resolveAnswerView(metric(DETAILS[9])))
    const scoped = presentationSchema(recipe)
    expect(scoped.properties.view.enum).toEqual(['answer.metric.net_worth'])
    expect(Object.keys(scoped['x-sources'])).toEqual([
      'netWorth.metrics',
      'netWorth.total',
      'metric.caption',
    ])
    expect(scoped['x-session-actions']).toBeUndefined()
  })

  test('supports compact layouts and preserves local interaction boundaries', () => {
    const rows = [
      { label: 'Caja', amount: 100 },
      { label: 'Ahorro', amount: 900 },
    ]
    const view = resolveAnswerView(metric({ kind: 'balance', rows }))
    const recipe = resolvePresentation(view)
    expect(recipe.blocks.map((b) => b.source)).toEqual([
      'balance.selection',
      'balance.distribution',
      'balance.pockets',
    ])
    const compact = { ...recipe, blocks: recipe.blocks.filter((b) => b.type !== 'shareBar') }
    expect(resolvePresentation(view, {}, compact)).toEqual(compact)
    const archived = resolvePresentation(view, { readOnly: true }, compact)
    expect(archived.blocks.map((b) => b.source)).toEqual(['metric.summary', 'metric.rows'])
    expect(
      resolvePresentation(
        resolveAnswerView(
          metric({ kind: 'balance', rows: [{ label: 'Caja', amount: -1 }, rows[1]!] }),
        ),
      ).blocks,
    ).toEqual(archived.blocks)
  })

  test('selects KPI grids by data and accepts a list alternative without dropping financial notes', () => {
    const rows = [
      { label: 'Caja', amount: 100 },
      { label: 'Ahorro', amount: 900 },
    ]
    const view = resolveAnswerView({
      ...metric({ kind: 'goals', rows }),
      footnote: 'Excluye rendimientos.',
    })
    const recipe = resolvePresentation(view)
    expect(recipe.blocks.map((b) => b.type)).toEqual(['financialHero', 'metricGrid', 'insight'])
    const proposed = {
      ...recipe,
      blocks: [
        recipe.blocks[0],
        { type: 'breakdownList', source: 'metric.rows' },
        recipe.blocks[2],
      ],
    }
    expect(resolvePresentation(view, {}, proposed)).toEqual(proposed)
    const long = resolveAnswerView(
      metric({ kind: 'goals', rows: [{ ...rows[0]!, caption: 'A largo plazo' }, rows[1]!] }),
    )
    expect(resolvePresentation(long).blocks[1]?.type).toBe('breakdownList')
  })

  test('rejects foreign sources, extra fields, duplicated blocks and unbound actions atomically', () => {
    const view = resolveAnswerView({ ...metric(), footnote: 'Nota' })
    const recipe = resolvePresentation(view)
    const [hero, note] = recipe.blocks
    const active = resolvePresentation(view, { filter: true })
    for (const proposal of [
      null,
      [],
      { ...recipe, version: 2 },
      { ...recipe, view: 'answer.metric.tool' },
      { ...recipe, blocks: [] },
      { ...recipe, blocks: [hero, hero] },
      { ...recipe, blocks: [hero] },
      { ...recipe, blocks: [hero, null] },
      { ...recipe, blocks: [{ ...hero, amount: 999 }, note] },
      { ...recipe, blocks: [{ ...hero, source: 'balance.selection' }, note] },
      { ...recipe, blocks: [{ ...hero, type: ['financialHero'] }, note] },
      { ...recipe, action: 'pay_debt' },
      active,
    ]) {
      expect(validatePresentation(proposal, recipe)).toBe(false)
      expect(resolvePresentation(view, {}, proposal)).toEqual(recipe)
    }
    expect(validatePresentation({ ...active, blocks: [...active.blocks].reverse() }, active)).toBe(
      false,
    )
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
