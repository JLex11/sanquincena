import { describe, expect, test } from 'bun:test'
import { ACTION_IDS, DESTINATION_IDS } from '../../../../domain/assistantActions'
import { ACTIONS, PRESENTATION_ACTION_IDS } from '../../../../domain/assistantActions/actions'
import type { ChatAnswer, QueryKind, QuerySpec } from '../../../../domain/chat/query/types'
import type { AssistantActionBindings } from '../actionBindings'
import { createAssistantNavigationBindings } from '../actionBindings'
import type { AssistantNavigationAdapter } from '../navigationAdapter'
import {
  type AnswerLinkActionId,
  type AnswerLinkNode,
  type AnswerLinkSpec,
  answerCardHandlers,
  answerLinkNodes,
  canOpenAnswerFilter,
  queryDependsOnTriage,
  queryInvalidationKeys,
} from '../sessionPolicy'
import { TOOL_TOPICS } from '../toolTopics'

const baseQuery = (kind: QueryKind, overrides: Partial<QuerySpec> = {}): QuerySpec => ({
  kind,
  ...overrides,
})

const metric = (
  detail?: Extract<ChatAnswer, { kind: 'metric' }>['detail'],
  review?: Extract<ChatAnswer, { kind: 'metric' }>['review'],
): Extract<ChatAnswer, { kind: 'metric' }> => ({
  kind: 'metric',
  title: 'Respuesta',
  overline: 'Overline',
  amount: 100,
  caption: 'Caption',
  filter: {},
  ...(detail !== undefined ? { detail } : {}),
  ...(review !== undefined ? { review } : {}),
})

const debts = (balances: readonly number[]): Extract<ChatAnswer, { kind: 'debts' }> => ({
  kind: 'debts',
  title: 'Deudas',
  total: 0,
  rows: balances.map((balance, index) => ({
    debtId: `d${index}`,
    name: `Deuda ${index}`,
    balance,
    monthlyPayment: 10,
  })),
  caption: 'Deudas activas',
})

function recordingBindings() {
  const calls: Array<{ action: string; params: unknown }> = []
  const record = (action: string, params: unknown) => calls.push({ action, params })
  const actions: AssistantActionBindings = {
    open_tool: (params) => record('open_tool', params),
    open_vehicle: () => record('open_vehicle', undefined),
    open_goals: () => record('open_goals', undefined),
    open_debts: () => record('open_debts', undefined),
    open_debt_plan: () => record('open_debt_plan', undefined),
    open_receivables: () => record('open_receivables', undefined),
    open_what_if: () => record('open_what_if', undefined),
    open_plan: () => record('open_plan', undefined),
    open_pockets: () => record('open_pockets', undefined),
    open_today: () => record('open_today', undefined),
  }
  return { actions, calls }
}

type FlatLink = AnswerLinkSpec & { row?: string }

function flatLinks(nodes: readonly AnswerLinkNode[]): FlatLink[] {
  const links: FlatLink[] = []
  for (const node of nodes) {
    if (node.kind === 'row') {
      for (const link of node.links) links.push({ ...link, row: node.key })
    } else {
      links.push({ ...node.link })
    }
  }
  return links
}

type LinkCase = {
  name: string
  answer: ChatAnswer
  query: QuerySpec
  actions: readonly AnswerLinkActionId[]
}

const projectionAnswer: ChatAnswer = {
  kind: 'projection',
  title: 'Proyección',
  endBalance: 1,
  endDateISO: '2026-12-31',
  lowest: { dateISO: '2026-12-01', total: 0 },
  points: [],
  breaches: 0,
  caption: 'Caption',
}

const receivableAnswer: ChatAnswer = {
  kind: 'receivables',
  title: 'Por cobrar',
  total: 0,
  rows: [],
  caption: 'Caption',
}

function linkMatrix(): LinkCase[] {
  return [
    {
      name: 'tool',
      answer: metric(),
      query: baseQuery('tool', { topic: 'net_salary' }),
      actions: ['open_tool'],
    },
    {
      name: 'vehicle',
      answer: metric(),
      query: baseQuery('vehicle'),
      actions: ['open_vehicle'],
    },
    {
      name: 'goals',
      answer: metric(),
      query: baseQuery('goals'),
      actions: ['open_goals'],
    },
    {
      name: 'debts',
      answer: debts([100]),
      query: baseQuery('debts'),
      actions: ['open_debts', 'open_debt_plan'],
    },
    {
      name: 'receivables',
      answer: receivableAnswer,
      query: baseQuery('receivables'),
      actions: ['open_receivables'],
    },
    {
      name: 'projection',
      answer: projectionAnswer,
      query: baseQuery('projection'),
      actions: ['open_what_if', 'open_plan'],
    },
    {
      name: 'balance',
      answer: metric({ kind: 'balance', rows: [] }),
      query: baseQuery('balance'),
      actions: ['open_pockets'],
    },
    {
      name: 'available',
      answer: metric({ kind: 'available', rows: [] }),
      query: baseQuery('balance'),
      actions: ['open_today'],
    },
    {
      name: 'briefing',
      answer: metric({
        kind: 'briefing',
        spent: 0,
        expected: 0,
        pendingCount: 0,
        pendingTotal: 0,
        status: 'OK',
      }),
      query: baseQuery('briefing'),
      actions: ['open_today'],
    },
    {
      name: 'simulation',
      answer: metric({ kind: 'simulation', scenario: 'Escenario', explanation: 'Explica' }),
      query: baseQuery('balance'),
      actions: ['open_what_if'],
    },
  ]
}

function onlyBindings(action: AnswerLinkActionId): AssistantActionBindings {
  const { actions } = recordingBindings()
  return { [action]: actions[action] } as AssistantActionBindings
}

describe('assistant session policy', () => {
  test('compound queries inherit triage once and expose no parent actions', () => {
    const query = baseQuery('compound', { queries: [baseQuery('balance'), baseQuery('debts')] })
    expect(queryInvalidationKeys(query)).toEqual([])
    expect(
      queryInvalidationKeys({ ...query, queries: [baseQuery('inbox'), baseQuery('receipts')] }),
    ).toEqual(['triage'])
    expect(
      queryDependsOnTriage({ ...query, queries: [baseQuery('balance'), baseQuery('receipts')] }),
    ).toBe(true)
    expect(canOpenAnswerFilter(query)).toBe(false)
    const { actions } = recordingBindings()
    const bindings: AssistantActionBindings = {
      ...actions,
      mark_paid: () => {},
      pay_debt: () => {},
      apply_suggestion: () => {},
      open_filter: () => {},
    }
    expect(answerCardHandlers(bindings, {}, { query })).toEqual({})
    expect(answerCardHandlers(bindings, { inlinePaidKeys: {} }, { query, stale: true })).toEqual({})
    expect(
      answerLinkNodes({
        query,
        actions,
        answer: { kind: 'compound', title: 'Resumen', answers: [metric(), debts([50])] },
      }),
    ).toEqual([])
  })

  test('presentation can only suggest queries and navigation outside handoffs', () => {
    expect(PRESENTATION_ACTION_IDS).toContain('apply_suggestion')
    expect(PRESENTATION_ACTION_IDS).toContain('open_pockets')
    expect(PRESENTATION_ACTION_IDS).not.toContain('open_handoff_form')
    for (const id of PRESENTATION_ACTION_IDS) {
      expect(['query', 'navigation']).toContain(ACTIONS[id].sideEffect)
    }
  })

  test('triage invalidation keys mark only inbox and receipts queries', () => {
    expect(queryInvalidationKeys({ kind: 'inbox' })).toEqual(['triage'])
    expect(queryInvalidationKeys({ kind: 'receipts' })).toEqual(['triage'])
    for (const kind of [
      'movements',
      'events',
      'breakdown',
      'trend',
      'debts',
      'receivables',
      'balance',
      'tool',
      'goals',
      'vehicle',
    ] as const) {
      expect(queryInvalidationKeys({ kind })).toEqual([])
      expect(queryDependsOnTriage({ kind })).toBe(false)
    }
    expect(queryDependsOnTriage({ kind: 'inbox' })).toBe(true)
    expect(queryDependsOnTriage({ kind: 'receipts' })).toBe(true)
  })

  test('answer filters stay closed to goals, vehicle and tool queries', () => {
    expect(canOpenAnswerFilter({ kind: 'goals' })).toBe(false)
    expect(canOpenAnswerFilter({ kind: 'vehicle' })).toBe(false)
    expect(canOpenAnswerFilter({ kind: 'tool' })).toBe(false)
    expect(canOpenAnswerFilter({ kind: 'events' })).toBe(true)
    expect(canOpenAnswerFilter({ kind: 'breakdown' })).toBe(true)
    expect(canOpenAnswerFilter()).toBe(true)
  })

  test('answer card handlers resolve catalog actions and preserve the read-only gate', () => {
    const calls: Array<{ action: string; params: unknown }> = []
    const record =
      (action: string) =>
      (params: unknown): void => {
        calls.push({ action, params })
      }
    const actions: AssistantActionBindings = {
      apply_suggestion: record('apply_suggestion'),
      open_filter: record('open_filter'),
      mark_paid: record('mark_paid'),
      collect_receivable: record('collect_receivable'),
      undo_receivable: record('undo_receivable'),
      pay_debt: record('pay_debt'),
      undo_debt_payment: record('undo_debt_payment'),
      open_inbox: record('open_inbox'),
      open_receipts: record('open_receipts'),
      open_receipt: record('open_receipt'),
    }
    const event = {
      key: 'event-1',
      dateISO: '2026-12-13',
      title: 'Café',
      category: 'Comida',
      amount: 10_000,
      kind: 'expense' as const,
      source: 'rule' as const,
      recordStatus: 'pending' as const,
      unknownAmount: false,
    }
    const receivable = {
      receivableId: 'receivable-1',
      debtor: 'Laura',
      title: 'Préstamo',
      amount: 50_000,
      expectedDateISO: '2026-12-20',
    }
    const state = {
      inlinePaidKeys: { 'event-1': true },
      inlineCollections: { 'receivable-1': { partial: true } },
      inlineDebtPayment: { summary: 'Cuota de diciembre' },
    }

    const archived = answerCardHandlers(actions, state, {
      query: { kind: 'events' },
      readOnly: true,
    })
    expect(Object.keys(archived)).toEqual(['onOpenFilter'])
    archived.onOpenFilter?.({ kind: 'expense' })

    const blockedFilter = answerCardHandlers(actions, state, {
      query: { kind: 'goals' },
      readOnly: true,
    })
    expect(blockedFilter).toEqual({})

    const active = answerCardHandlers(actions, state, { query: { kind: 'events' } })
    expect(active.inlinePaidKeys).toBe(state.inlinePaidKeys)
    expect(active.inlineCollections).toBe(state.inlineCollections)
    expect(active.inlineDebtPayment).toBe(state.inlineDebtPayment)
    active.onSuggestion?.({ kind: 'movements' })
    active.onOpenFilter?.({ category: 'Comida' })
    active.onMarkPaid?.(event)
    active.onCollectReceivable?.(receivable)
    active.onUndoReceivable?.('receivable-1')
    active.onPayDebt?.('debt-1', '2026-12-15')
    active.onUndoDebtPayment?.()
    active.onOpenInbox?.()
    active.onOpenReceipts?.()
    active.onOpenReceipt?.('receipt-1')
    expect(calls).toEqual([
      { action: 'open_filter', params: { kind: 'expense' } },
      { action: 'apply_suggestion', params: { kind: 'movements' } },
      { action: 'open_filter', params: { category: 'Comida' } },
      { action: 'mark_paid', params: event },
      { action: 'collect_receivable', params: receivable },
      { action: 'undo_receivable', params: 'receivable-1' },
      { action: 'pay_debt', params: { debtId: 'debt-1', dateISO: '2026-12-15' } },
      { action: 'undo_debt_payment', params: undefined },
      { action: 'open_inbox', params: undefined },
      { action: 'open_receipts', params: undefined },
      { action: 'open_receipt', params: 'receipt-1' },
    ])

    const noFilter = answerCardHandlers(
      { apply_suggestion: actions.apply_suggestion },
      {},
      { query: { kind: 'tool' } },
    )
    expect(noFilter.onOpenFilter).toBeUndefined()
    expect(noFilter.onSuggestion).toBeDefined()

    const preview = answerCardHandlers(actions, {}, { preview: true })
    expect(Object.keys(preview).sort()).toEqual(['onOpenFilter', 'onSuggestion'])
    expect(answerCardHandlers(actions, state, { historical: true, stale: true })).toEqual({})
    expect(
      answerCardHandlers(actions, state, { readOnly: true, stale: true }).onUndoEventPaid,
    ).toBeUndefined()
    const stale = answerCardHandlers(actions, state, { stale: true })
    expect(stale.onPayDebt).toBeUndefined()
    expect(stale.onMarkPaid).toBeUndefined()
    expect(stale.onCollectReceivable).toBeUndefined()
    expect(stale.onOpenFilter).toBeDefined()
    const paid = { ...event, recordStatus: 'paid' as const }
    calls.length = 0
    stale.onUndoEventPaid?.(event)
    stale.onUndoEventPaid?.({ ...paid, key: 'other' })
    expect(calls).toEqual([])
    stale.onUndoEventPaid?.(paid)
    stale.onUndoReceivable?.('receivable-1')
    stale.onUndoDebtPayment?.()
    expect(calls).toEqual([
      { action: 'mark_paid', params: paid },
      { action: 'undo_receivable', params: 'receivable-1' },
      { action: 'undo_debt_payment', params: undefined },
    ])
  })

  test('debts links keep order, labels, accessibility and conditional plan link', () => {
    const { actions, calls } = recordingBindings()
    const withBalance = answerLinkNodes({
      answer: debts([120_000, 0]),
      query: baseQuery('debts'),
      stale: false,
      actions,
    })
    expect(withBalance).toHaveLength(1)
    expect(withBalance[0]?.kind).toBe('row')
    const links = flatLinks(withBalance)
    expect(
      links.map((link) => [
        link.action,
        link.title,
        link.accessibilityLabel,
        link.layout,
        link.row,
      ]),
    ).toEqual([
      ['open_debts', 'Ver deudas', 'Ver deudas y tarjetas', undefined, 'debts'],
      ['open_debt_plan', 'Abrir plan de pago', 'Abrir plan de pago de deudas', undefined, 'debts'],
    ])
    links[0]?.onPress()
    links[1]?.onPress()
    expect(calls.map((call) => call.action)).toEqual(['open_debts', 'open_debt_plan'])

    const noBalance = answerLinkNodes({
      answer: debts([0, Number.NaN]),
      query: baseQuery('debts'),
      stale: false,
      actions,
    })
    expect(flatLinks(noBalance).map((link) => link.action)).toEqual(['open_debts'])
  })

  test('projection and metric detail links keep exact copy and order', () => {
    const { actions, calls } = recordingBindings()
    const projection: ChatAnswer = {
      kind: 'projection',
      title: 'Proyección',
      endBalance: 1,
      endDateISO: '2026-12-31',
      lowest: { dateISO: '2026-12-01', total: 0 },
      points: [],
      breaches: 0,
      caption: 'Caption',
    }
    const projectionLinks = flatLinks(
      answerLinkNodes({
        answer: projection,
        query: baseQuery('projection'),
        stale: false,
        actions,
      }),
    )
    expect(
      projectionLinks.map((link) => [link.action, link.title, link.accessibilityLabel, link.row]),
    ).toEqual([
      [
        'open_what_if',
        'Simular un cambio',
        'Simular un cambio en el saldo proyectado',
        'projection',
      ],
      ['open_plan', 'Ver en Plan', 'Ver proyección en Plan', 'projection'],
    ])
    projectionLinks[0]?.onPress()
    projectionLinks[1]?.onPress()

    const metricCases = [
      ['balance', 'open_pockets', 'Ver bolsillos', 'Ver saldos y bolsillos en Plata'],
      ['available', 'open_today', 'Ir a Hoy', 'Ver disponible en Hoy'],
      ['briefing', 'open_today', 'Ir a Hoy', 'Ver resumen del período en Hoy'],
      ['simulation', 'open_what_if', 'Abrir simulador', 'Abrir simulador de escenarios'],
    ] as const
    for (const [detailKind, action, title, accessibilityLabel] of metricCases) {
      const detail =
        detailKind === 'balance' || detailKind === 'available'
          ? { kind: detailKind, rows: [] }
          : detailKind === 'briefing'
            ? {
                kind: 'briefing' as const,
                spent: 0,
                expected: 0,
                pendingCount: 0,
                pendingTotal: 0,
                status: 'OK',
              }
            : { kind: 'simulation' as const, scenario: 'Escenario', explanation: 'Explica' }
      const links = flatLinks(
        answerLinkNodes({
          answer: metric(detail),
          query: baseQuery('balance'),
          stale: false,
          actions,
        }),
      )
      expect(
        links.map((link) => [link.action, link.title, link.accessibilityLabel, link.layout]),
      ).toEqual([[action, title, accessibilityLabel, 'start']])
      links[0]?.onPress()
    }
    expect(calls.map((call) => call.action)).toEqual([
      'open_what_if',
      'open_plan',
      'open_pockets',
      'open_today',
      'open_today',
      'open_what_if',
    ])
  })

  test('tool and savings links honor topic, review, stale and handler presence', () => {
    const { actions, calls } = recordingBindings()
    const review = {
      kind: 'goal' as const,
      goalId: 'goal-1',
      prefill: { title: 'Viaje' },
    }
    const tool = flatLinks(
      answerLinkNodes({
        answer: metric(undefined, review),
        query: baseQuery('tool', { topic: 'net_salary' }),
        stale: false,
        actions,
      }),
    )
    expect(tool.map((link) => [link.action, link.title, link.accessibilityLabel])).toEqual([
      ['open_tool', 'Revisar cambios', undefined],
    ])
    tool[0]?.onPress()
    expect(calls[0]).toEqual({
      action: 'open_tool',
      params: { topic: 'net_salary', review },
    })

    const topicTitle = flatLinks(
      answerLinkNodes({
        answer: metric(),
        query: baseQuery('tool', { topic: 'net_salary' }),
        stale: false,
        actions,
      }),
    )
    expect(topicTitle[0]?.title).toBe('Ver salario neto')

    const unknownWithoutReview = answerLinkNodes({
      answer: metric(),
      query: baseQuery('tool', { topic: 'future_topic' as never }),
      stale: false,
      actions,
    })
    expect(unknownWithoutReview).toEqual([])

    const unknownWithReview = flatLinks(
      answerLinkNodes({
        answer: metric(undefined, review),
        query: baseQuery('tool', { topic: 'future_topic' as never }),
        stale: false,
        actions,
      }),
    )
    expect(unknownWithReview.map((link) => link.title)).toEqual(['Revisar cambios'])

    const staleTool = answerLinkNodes({
      answer: metric(),
      query: baseQuery('tool', { topic: 'net_salary' }),
      stale: true,
      actions,
    })
    expect(staleTool).toEqual([])

    const staleSavings = flatLinks(
      answerLinkNodes({
        answer: metric(),
        query: baseQuery('vehicle'),
        stale: true,
        actions,
      }),
    )
    expect(staleSavings.map((link) => [link.action, link.title])).toEqual([
      ['open_vehicle', 'Ver Mi moto'],
    ])
    expect(
      flatLinks(
        answerLinkNodes({
          answer: metric(),
          query: baseQuery('goals'),
          stale: false,
          actions,
        }),
      ).map((link) => [link.action, link.title]),
    ).toEqual([['open_goals', 'Ver metas']])

    const topicBlocksStandard = answerLinkNodes({
      answer: debts([100]),
      query: baseQuery('debts', { topic: 'debt_plan' }),
      stale: false,
      actions,
    })
    expect(topicBlocksStandard.map((node) => node.kind)).toEqual(['button'])
    expect(flatLinks(topicBlocksStandard).map((link) => link.action)).toEqual(['open_tool'])
  })

  test('lifecycle gates hide links on archived turns or missing handlers', () => {
    const { actions } = recordingBindings()
    for (const gate of [{ readOnly: true }, { historical: true }]) {
      expect(
        answerLinkNodes({
          answer: debts([100]),
          query: baseQuery('debts'),
          stale: false,
          actions,
          ...gate,
        }),
      ).toEqual([])
    }
    const partial: AssistantActionBindings = {
      open_debts: () => {},
    }
    const onlyBound = flatLinks(
      answerLinkNodes({
        answer: debts([100]),
        query: baseQuery('debts'),
        stale: false,
        actions: partial,
      }),
    )
    expect(onlyBound.map((link) => link.action)).toEqual(['open_debts'])

    expect(
      answerLinkNodes({
        answer: metric({ kind: 'balance', rows: [] }),
        query: baseQuery('balance'),
        stale: false,
        actions: {},
      }),
    ).toEqual([])

    const receivables: ChatAnswer = {
      kind: 'receivables',
      title: 'Por cobrar',
      total: 0,
      rows: [],
      caption: 'Caption',
    }
    expect(
      flatLinks(
        answerLinkNodes({
          answer: receivables,
          query: baseQuery('receivables'),
          stale: false,
          actions,
        }),
      ).map((link) => [link.action, link.title, link.accessibilityLabel, link.layout]),
    ).toEqual([['open_receivables', 'Ver por cobrar', 'Ver cuentas por cobrar', 'start']])
  })

  test('lifecycle gates hide every link family across read-only, historical and stale combinations', () => {
    const { actions } = recordingBindings()
    for (const item of linkMatrix()) {
      const base = { answer: item.answer, query: item.query, actions }
      expect(flatLinks(answerLinkNodes({ ...base, stale: false }))).not.toEqual([])
      for (const gate of [{ readOnly: true }, { historical: true }] as const) {
        expect(answerLinkNodes({ ...base, stale: false, ...gate })).toEqual([])
        expect(answerLinkNodes({ ...base, stale: true, ...gate })).toEqual([])
      }
    }
  })

  test('partial bindings expose only links whose action is bound across every answer family', () => {
    const { actions } = recordingBindings()
    for (const item of linkMatrix()) {
      const base = { answer: item.answer, query: item.query, stale: false }
      const full = flatLinks(answerLinkNodes({ ...base, actions }))
      expect(full.map((link) => link.action).sort()).toEqual([...item.actions].sort())
      expect(answerLinkNodes({ ...base, actions: {} })).toEqual([])
      for (const action of item.actions) {
        const partial = flatLinks(answerLinkNodes({ ...base, actions: onlyBindings(action) }))
        expect(partial.map((link) => link.action)).toEqual([action])
      }
    }
  })

  test('navigation bindings forward every post-card action to the adapter', () => {
    const calls: Array<[string, unknown]> = []
    const navigator: AssistantNavigationAdapter = {
      go: ((...args: unknown[]) => {
        calls.push([args[0] as string, args[1]])
      }) as AssistantNavigationAdapter['go'],
      openTool: (topic, review) => {
        calls.push(['open_tool', { topic, review }])
      },
    }
    const bindings = createAssistantNavigationBindings(navigator)
    expect(Object.keys(bindings).sort()).toEqual([
      'open_debt_plan',
      'open_debts',
      'open_filter',
      'open_goals',
      'open_inbox',
      'open_plan',
      'open_pockets',
      'open_receipt',
      'open_receipts',
      'open_receivables',
      'open_today',
      'open_tool',
      'open_vehicle',
      'open_what_if',
    ])
    bindings.open_tool?.({ topic: 'net_salary' })
    bindings.open_vehicle?.(undefined)
    bindings.open_goals?.(undefined)
    bindings.open_debts?.(undefined)
    bindings.open_debt_plan?.(undefined)
    bindings.open_receivables?.(undefined)
    bindings.open_what_if?.(undefined)
    bindings.open_plan?.(undefined)
    bindings.open_pockets?.(undefined)
    bindings.open_today?.(undefined)
    bindings.open_filter?.({ kind: 'expense' })
    bindings.open_inbox?.(undefined)
    bindings.open_receipts?.(undefined)
    bindings.open_receipt?.('receipt-1')
    expect(calls).toEqual([
      ['open_tool', { topic: 'net_salary', review: undefined }],
      ['plan.moto', undefined],
      ['plan.goals', undefined],
      ['plan.debts', undefined],
      ['plan.debt_plan', undefined],
      ['plan.debts', undefined],
      ['plan.what_if', undefined],
      ['plan.home', undefined],
      ['plata.movements', undefined],
      ['hoy.home', undefined],
      ['timeline.filter', { kind: 'expense' }],
      ['inbox.sheet', undefined],
      ['receipts.comprobantes', undefined],
      ['receipt.review', 'receipt-1'],
    ])
  })

  test('every catalog action has a concrete consumer path', () => {
    const navigation = Object.keys(
      createAssistantNavigationBindings({
        go: () => {},
        openTool: () => {},
      }),
    )
    const card = [
      'apply_suggestion',
      'mark_paid',
      'collect_receivable',
      'undo_receivable',
      'pay_debt',
      'undo_debt_payment',
    ]
    const handoff = ['open_handoff_form', 'confirm_transfer']
    const consumed = [...navigation, ...card, ...handoff]
    expect([...ACTION_IDS].sort()).toEqual([...consumed].sort())
  })

  test('tool topic catalog covers all 20 labels and destinations', () => {
    expect(Object.keys(TOOL_TOPICS)).toHaveLength(20)
    expect(TOOL_TOPICS.net_salary.title).toBe('Ver salario neto')
    expect(TOOL_TOPICS.subscriptions.title).toBe('Ver suscripciones')
    expect(TOOL_TOPICS.card.destination).toBe('plan.debts')
    expect(TOOL_TOPICS.scenario.destination).toBe('plan.what_if')
    expect(TOOL_TOPICS.goal_create.destination).toBe('plan.goals')
    expect(TOOL_TOPICS.business_summary.destination).toBe('hoy.home')
    expect(TOOL_TOPICS.business_payroll.destination).toBe('plan.business_payroll')
    for (const topic of Object.values(TOOL_TOPICS)) {
      expect(topic.title.length).toBeGreaterThan(0)
      expect(DESTINATION_IDS).toContain(topic.destination)
    }
  })
})
