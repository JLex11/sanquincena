import { describe, expect, it } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { interpretChatMessage } from '../../chat/interpret'
import type { ChatAnswer } from '../../chat/query/types'
import type { FinancialState } from '../../types'
import { applyCloudChatFallback } from '../chatFallback'
import type { CloudChatOutput } from '../contract'
import {
  isLearnableQueryAnswer,
  MAX_LEARNED_PATTERNS,
  matchLearnedPattern,
  removeLearnedPattern,
  templatizeCloudSuccess,
  touchLearnedPattern,
  upsertLearnedPattern,
} from '../learnedPatterns'

const TODAY = '2026-12-27'

function makeState(): FinancialState {
  const state = createEmptyFinancialState(TODAY)
  return {
    ...state,
    pockets: [
      { id: 'operating', name: 'Operativa', balance: 500_000, rateEA: 0, createdAtISO: TODAY },
      { id: 'remunerated', name: 'Ahorros', balance: 1_000_000, rateEA: 0.1, createdAtISO: TODAY },
    ],
  }
}

describe('learnedPatterns', () => {
  it('templatizes and re-matches query with {PERIOD}', () => {
    const state = makeState()
    const output: CloudChatOutput = {
      kind: 'query',
      query: { queryKind: 'movements', movementKind: 'expense', periodPreset: 'this_week' },
    }
    const learned = templatizeCloudSuccess({
      rawText: 'cuanto derroche esta semana?',
      output,
      state,
      todayISO: TODAY,
      hadRecentTurns: false,
      now: 1000,
    })
    expect(learned).not.toBeNull()
    expect(learned!.template).toBe('cuanto derroche {PERIOD}')
    expect(learned!.slots).toEqual(['PERIOD'])

    const matchedMonth = matchLearnedPattern('cuanto derroche este mes?', [learned!], state, TODAY)
    expect(matchedMonth).not.toBeNull()
    expect(matchedMonth!.output.kind).toBe('query')
    if (matchedMonth!.output.kind === 'query') {
      expect(matchedMonth!.output.query.periodPreset).toBe('this_month')
      expect(matchedMonth!.output.query.movementKind).toBe('expense')
    }

    const matchedAntier = matchLearnedPattern('cuanto derroche antier?', [learned!], state, TODAY)
    expect(matchedAntier).not.toBeNull()
    if (matchedAntier!.output.kind === 'query') {
      expect(matchedAntier!.output.query.startISO).toBe('2026-12-25')
      expect(matchedAntier!.output.query.endISO).toBe('2026-12-25')
    }

    // Bug 2: preset periods must survive through applyCloudChatFallback without becoming 'custom'
    const matchedQuincena = matchLearnedPattern(
      'cuanto derroche esta quincena?',
      [learned!],
      state,
      TODAY,
    )
    expect(matchedQuincena).not.toBeNull()
    if (matchedQuincena!.output.kind === 'query') {
      expect(matchedQuincena!.output.query.periodPreset).toBe('this_semimonth')
      expect(matchedQuincena!.output.query.startISO).toBeUndefined()
      expect(matchedQuincena!.output.query.endISO).toBeUndefined()
    }
    const baseMonth = interpretChatMessage('cuanto derroche este mes?', { state, todayISO: TODAY })
    const routedMonth = applyCloudChatFallback(matchedMonth!.output, baseMonth, {
      rawText: 'cuanto derroche este mes?',
      state,
      todayISO: TODAY,
    })
    expect(routedMonth?.query?.period?.id).toBe('this_month')
  })

  it('templatizes and re-matches query with {SEARCH} and {PERIOD}', () => {
    const state = makeState()
    const output: CloudChatOutput = {
      kind: 'query',
      query: {
        queryKind: 'movements',
        movementKind: 'expense',
        search: 'rappi',
        periodPreset: 'yesterday',
      },
    }
    const learned = templatizeCloudSuccess({
      rawText: 'cuanto bote en rappi antier?',
      output,
      state,
      todayISO: TODAY,
      hadRecentTurns: false,
      now: 1000,
    })
    expect(learned).not.toBeNull()
    expect(learned!.template).toBe('cuanto bote en {SEARCH} {PERIOD}')

    const matched = matchLearnedPattern('cuanto bote en uber ayer?', [learned!], state, TODAY)
    expect(matched).not.toBeNull()
    if (matched!.output.kind === 'query') {
      expect(matched!.output.query.search).toBe('uber')
      expect(matched!.output.query.startISO).toBeUndefined()
      expect(matched!.output.query.periodPreset).toBe('yesterday')
    }

    // Bug 1: multi-word merchants before multi-word periods stay intact
    for (const [probe, expectedSearch, expectedPreset, expectedStart] of [
      ['cuanto bote en el corral esta semana?', 'corral', 'this_week', undefined],
      ['cuanto bote en uber eats fin de semana pasado?', 'uber eats', 'last_weekend', undefined],
      ['cuanto bote en crepes y waffles antier?', 'crepes y waffles', undefined, '2026-12-25'],
    ] as const) {
      const multi = matchLearnedPattern(probe, [learned!], state, TODAY)
      expect(multi).not.toBeNull()
      if (multi!.output.kind === 'query') {
        expect(multi!.output.query.search).toBe(expectedSearch)
        expect(multi!.output.query.periodPreset).toBe(expectedPreset)
        expect(multi!.output.query.startISO).toBe(expectedStart)
      }
    }

    // Bug 10: training with leading article preserves full merchant slot
    const trainedArticle = templatizeCloudSuccess({
      rawText: 'cuanto bote en el corral antier?',
      output: {
        kind: 'query',
        query: {
          queryKind: 'movements',
          movementKind: 'expense',
          search: 'El Corral',
          startISO: '2026-12-25',
          endISO: '2026-12-25',
        },
      },
      state,
      todayISO: TODAY,
      hadRecentTurns: false,
      now: 1000,
    })
    expect(trainedArticle?.template).toBe('cuanto bote en {SEARCH} {PERIOD}')

    // Rejects noise word in {SEARCH} slot on match
    const noiseMatch = matchLearnedPattern(
      'cuanto bote en derroche ayer?',
      [learned!],
      state,
      TODAY,
    )
    expect(noiseMatch).toBeNull()
  })

  it('templatizes and re-matches query with {POCKET}', () => {
    const state = makeState()
    const output: CloudChatOutput = {
      kind: 'query',
      query: { queryKind: 'balance', pocket: 'Operativa' },
    }
    const learned = templatizeCloudSuccess({
      rawText: 'actualmente cual es mi debito?',
      output,
      state,
      todayISO: TODAY,
      hadRecentTurns: false,
      now: 1000,
    })
    expect(learned).not.toBeNull()
    expect(learned!.template).toBe('actualmente cual es mi {POCKET}')

    const matched = matchLearnedPattern('actualmente cual es mi ahorros?', [learned!], state, TODAY)
    expect(matched).not.toBeNull()
    if (matched!.output.kind === 'query') {
      expect(matched!.output.query.pocket).toBe('Ahorros')
    }
  })

  it('templatizes and re-matches create_movement action with {AMOUNT} and {TITLE}', () => {
    const state = makeState()
    const output: CloudChatOutput = {
      kind: 'action',
      action: {
        intent: 'create_movement',
        movementKind: 'expense',
        amount: 15000,
        title: 'pan',
        category: 'Comida',
      },
    }
    const learned = templatizeCloudSuccess({
      rawText: 'me mecatie 15k en pan',
      output,
      state,
      todayISO: TODAY,
      hadRecentTurns: false,
      now: 1000,
    })
    expect(learned).not.toBeNull()
    expect(learned!.template).toBe('me mecatie {AMOUNT} en {TITLE}')

    const matched = matchLearnedPattern('me mecatie 25k en cafe', [learned!], state, TODAY)
    expect(matched).not.toBeNull()
    if (matched!.output.kind === 'action') {
      expect(matched!.output.action.amount).toBe(25000)
      expect(matched!.output.action.title).toBe('cafe')
      expect(matched!.output.action.category).toBe('Comida')
    }

    // Bug 3: category must not bleed from 'pan' into unrelated titles
    const gas = matchLearnedPattern('me mecatie 50 mil en gasolina', [learned!], state, TODAY)
    expect(gas).not.toBeNull()
    if (gas!.output.kind === 'action') {
      expect(gas!.output.action.amount).toBe(50000)
      expect(gas!.output.action.title).toBe('gasolina')
      expect(gas!.output.action.category).toBe('Transporte')
    }
    const uber = matchLearnedPattern('me mecatie 20 lucas en uber', [learned!], state, TODAY)
    expect(uber).not.toBeNull()
    if (uber!.output.kind === 'action') {
      expect(uber!.output.action.category).toBe('Transporte')
    }

    // Bug 8: action {PERIOD} accepts single-day dates only, never multi-day ranges
    const dated = templatizeCloudSuccess({
      rawText: 'me mecatie 15k en pan ayer',
      output: {
        kind: 'action',
        action: {
          intent: 'create_movement',
          movementKind: 'expense',
          amount: 15000,
          title: 'pan',
          category: 'Comida',
          dateISO: '2026-12-26',
          paid: true,
        },
      },
      state,
      todayISO: TODAY,
      hadRecentTurns: false,
      now: 1000,
    })
    expect(dated).not.toBeNull()
    expect(matchLearnedPattern('me mecatie 30k en cafe hoy', [dated!], state, TODAY)).not.toBeNull()
    expect(
      matchLearnedPattern('me mecatie 40k en almuerzo antier', [dated!], state, TODAY),
    ).not.toBeNull()
    expect(
      matchLearnedPattern('me mecatie 50k en mercado esta semana', [dated!], state, TODAY),
    ).toBeNull()
  })

  it('prefers closed-slot {CATEGORY} templates over newer open-slot {SEARCH} templates (Bug 4)', () => {
    const state = makeState()
    const pCat = templatizeCloudSuccess({
      rawText: 'cuanto bote en comida esta semana?',
      output: {
        kind: 'query',
        query: {
          queryKind: 'movements',
          movementKind: 'expense',
          category: 'Comida',
          periodPreset: 'this_week',
        },
      },
      state,
      todayISO: TODAY,
      hadRecentTurns: false,
      now: 1000,
    })
    const pSearch = templatizeCloudSuccess({
      rawText: 'cuanto bote en rappi esta semana?',
      output: {
        kind: 'query',
        query: {
          queryKind: 'movements',
          movementKind: 'expense',
          search: 'rappi',
          periodPreset: 'this_week',
        },
      },
      state,
      todayISO: TODAY,
      hadRecentTurns: false,
      now: 2000,
    })
    const catMatch = matchLearnedPattern(
      'cuanto bote en salud ayer?',
      [pSearch!, pCat!],
      state,
      TODAY,
    )
    expect(catMatch?.pattern.template).toBe('cuanto bote en {CATEGORY} {PERIOD}')
    if (catMatch?.output.kind === 'query') {
      expect(catMatch.output.query.category).toBe('Salud')
    }
    const merchantMatch = matchLearnedPattern(
      'cuanto bote en rappi ayer?',
      [pSearch!, pCat!],
      state,
      TODAY,
    )
    expect(merchantMatch?.pattern.template).toBe('cuanto bote en {SEARCH} {PERIOD}')
  })

  it('rejects unsafe, ambiguous, follow-up, and too-generic patterns', () => {
    const state = makeState()

    // Clarify and unknown outputs
    expect(
      templatizeCloudSuccess({
        rawText: 'cuanto gaste en algo',
        output: { kind: 'clarify', title: '¿Qué?', body: 'Aclara' },
        state,
        todayISO: TODAY,
        hadRecentTurns: false,
      }),
    ).toBeNull()
    expect(
      templatizeCloudSuccess({
        rawText: 'hola como estas',
        output: { kind: 'unknown' },
        state,
        todayISO: TODAY,
        hadRecentTurns: false,
      }),
    ).toBeNull()

    // Non-create_movement actions
    expect(
      templatizeCloudSuccess({
        rawText: 'pasa 50k de operativa a ahorros',
        output: {
          kind: 'action',
          action: { intent: 'transfer_pockets', amount: 50000, from: 'Operativa', to: 'Ahorros' },
        },
        state,
        todayISO: TODAY,
        hadRecentTurns: false,
      }),
    ).toBeNull()

    // Follow-up fragments
    expect(
      templatizeCloudSuccess({
        rawText: 'y ayer?',
        output: { kind: 'query', query: { queryKind: 'movements', periodPreset: 'yesterday' } },
        state,
        todayISO: TODAY,
        hadRecentTurns: true,
      }),
    ).toBeNull()

    // Absolute ISO dates without a matched period token
    expect(
      templatizeCloudSuccess({
        rawText: 'cuanto derroche ultimamente',
        output: {
          kind: 'query',
          query: { queryKind: 'movements', startISO: '2026-12-01', endISO: '2026-12-27' },
        },
        state,
        todayISO: TODAY,
        hadRecentTurns: false,
      }),
    ).toBeNull()

    // Fewer than 2 fixed tokens
    expect(
      templatizeCloudSuccess({
        rawText: 'rappi ayer',
        output: {
          kind: 'query',
          query: { queryKind: 'movements', search: 'rappi', periodPreset: 'yesterday' },
        },
        state,
        todayISO: TODAY,
        hadRecentTurns: false,
      }),
    ).toBeNull()

    // Bug 9: non-generalizable literal query fields
    expect(
      templatizeCloudSuccess({
        rawText: 'que pasa si suelto 500k hoy?',
        output: {
          kind: 'query',
          query: { queryKind: 'what_if', whatIfAmount: 500000, whatIfMode: 'expense' },
        },
        state,
        todayISO: TODAY,
        hadRecentTurns: false,
      }),
    ).toBeNull()
    expect(
      templatizeCloudSuccess({
        rawText: 'como voy a estar en 15 dias?',
        output: { kind: 'query', query: { queryKind: 'projection', horizonDays: 15 } },
        state,
        todayISO: TODAY,
        hadRecentTurns: false,
      }),
    ).toBeNull()
    expect(
      templatizeCloudSuccess({
        rawText: 'cuanto me falta de la tarjeta bancolombia?',
        output: { kind: 'query', query: { queryKind: 'debts', debtName: 'Bancolombia' } },
        state,
        todayISO: TODAY,
        hadRecentTurns: false,
      }),
    ).toBeNull()
  })

  it('guards learnable query answers against empty or clarify results', () => {
    const clarify: ChatAnswer = { kind: 'clarify', title: '¿Qué?', body: '...', suggestions: [] }
    expect(isLearnableQueryAnswer(clarify)).toBe(false)

    const emptyEvents: ChatAnswer = {
      kind: 'events',
      title: 'Movimientos',
      events: [],
      hasMore: false,
      filter: {},
    }
    expect(isLearnableQueryAnswer(emptyEvents)).toBe(false)

    const emptyBreakdown: ChatAnswer = {
      kind: 'breakdown',
      title: 'Por categoría',
      total: 0,
      scope: 'paid',
      rows: [],
      caption: '',
    }
    expect(isLearnableQueryAnswer(emptyBreakdown)).toBe(false)

    const zeroSearchMetric: ChatAnswer = {
      kind: 'metric',
      title: 'Sin movimientos',
      overline: 'Gastos',
      amount: 0,
      caption: '',
      filter: {},
    }
    expect(
      isLearnableQueryAnswer(zeroSearchMetric, { queryKind: 'movements', search: 'derroche' }),
    ).toBe(false)
    expect(
      isLearnableQueryAnswer(
        { ...zeroSearchMetric, amount: 45000 },
        { queryKind: 'movements', search: 'rappi' },
      ),
    ).toBe(true)
  })

  it('supports upsert LRU cap, touch, and removal', () => {
    const base = {
      kind: 'query' as const,
      payload: { queryKind: 'movements' as const },
      slots: ['PERIOD'] as const,
      hits: 1,
    }
    let list = upsertLearnedPattern([], {
      ...base,
      id: 'q:a',
      template: 'a b {PERIOD}',
      createdAt: 1,
      lastUsedAt: 1,
    })
    list = upsertLearnedPattern(list, {
      ...base,
      id: 'q:a',
      template: 'a b {PERIOD}',
      createdAt: 5,
      lastUsedAt: 10,
    })
    expect(list.length).toBe(1)
    expect(list[0]!.hits).toBe(2)
    expect(list[0]!.createdAt).toBe(1)
    expect(list[0]!.lastUsedAt).toBe(10)

    list = touchLearnedPattern(list, 'q:a', 20)
    expect(list[0]!.hits).toBe(3)
    expect(list[0]!.lastUsedAt).toBe(20)

    for (let i = 0; i < MAX_LEARNED_PATTERNS + 10; i += 1) {
      list = upsertLearnedPattern(list, {
        ...base,
        id: `q:p${i}`,
        template: `uno dos p${i} {PERIOD}`,
        createdAt: 100 + i,
        lastUsedAt: 100 + i,
      })
    }
    expect(list.length).toBe(MAX_LEARNED_PATTERNS)

    const removed = removeLearnedPattern(list, list[0]!.id)
    expect(removed.length).toBe(MAX_LEARNED_PATTERNS - 1)
  })
})
