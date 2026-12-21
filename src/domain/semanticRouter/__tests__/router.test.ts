import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { interpretChatMessage } from '../../chat/interpret'
import { appendLedgerEntry } from '../../ledger'
import type { FinancialState } from '../../types'
import {
  applySemanticCategoryRoute,
  applySemanticQueryRoute,
  buildSemanticIndex,
  classifySemanticCategory,
  classifySemanticQuery,
  cosineSimilarity,
  semanticNeedFor,
  stripTemporalPhrasesForRouting,
} from '../router'

const TODAY = '2026-12-17'

function makeState(): FinancialState {
  let state = createEmptyFinancialState('2026-01-01')
  state.initialized = true
  state.pockets.push({
    id: 'nequi',
    name: 'Nequi',
    balance: 400_000,
    rateEA: 0,
    createdAtISO: '2026-01-01',
  })
  state = appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: '2026-12-10',
    recordedDateISO: '2026-12-10',
    amount: -35_000,
    pocketDeltas: { operating: -35_000 },
    title: 'Almuerzo',
    category: 'Comida',
  })
  state = appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: '2026-12-09',
    recordedDateISO: '2026-12-09',
    amount: -50_000,
    pocketDeltas: { nequi: -50_000 },
    title: 'Gasolina',
    category: 'Transporte',
  })
  return state
}

describe('semanticRouter (Fase 2)', () => {
  test('cosineSimilarity computes unit dot product and handles invalid inputs', () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1)
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0)
    expect(cosineSimilarity([1, 0], [1, 0, 0])).toBe(0)
    expect(cosineSimilarity([], [])).toBe(0)
  })

  test('classifySemanticQuery respects minScore and minMargin thresholds', () => {
    const index = {
      queryPrototypes: [
        { kind: 'breakdown' as const, vector: [1, 0, 0] },
        { kind: 'events' as const, vector: [0, 1, 0] },
      ],
      categoryPrototypes: [],
    }
    const clear = classifySemanticQuery([0.99, 0.1, 0], index)
    expect(clear?.kind).toBe('breakdown')

    // Tied vector must be rejected by margin guard.
    const ambiguous = classifySemanticQuery([Math.SQRT1_2, Math.SQRT1_2, 0], index)
    expect(ambiguous).toBeNull()

    // Orthogonal vector must be rejected by minScore.
    const unrelated = classifySemanticQuery([0, 0, 1], index)
    expect(unrelated).toBeNull()
  })

  test('classifySemanticCategory matches clear prototype and rejects ambiguous ones', () => {
    const index = {
      queryPrototypes: [],
      categoryPrototypes: [
        { category: 'Transporte', vector: [1, 0] },
        { category: 'Comida', vector: [0, 1] },
      ],
    }
    expect(classifySemanticCategory([0.98, 0.15], index)?.category).toBe('Transporte')
    expect(classifySemanticCategory([0.71, 0.7], index)).toBeNull()
  })

  test('semanticNeedFor identifies weak paraphrases and uncategorized drafts', () => {
    const state = makeState()
    const clearQuery = interpretChatMessage('cuánto gasté la semana pasada', {
      state,
      todayISO: TODAY,
    })
    expect(semanticNeedFor(clearQuery)).toBeNull()

    const paraphrase = interpretChatMessage('dónde estoy botando plata últimamente', {
      state,
      todayISO: TODAY,
    })
    expect(semanticNeedFor(paraphrase)).toBe('query')

    const uncategorizedDraft = interpretChatMessage('pague 180 mil en don pedro', {
      state,
      todayISO: TODAY,
    })
    expect(semanticNeedFor(uncategorizedDraft)).toBe('category')

    const kindWordParaphrase = interpretChatMessage('donde gasto mas en comida', {
      state,
      todayISO: TODAY,
    })
    expect(semanticNeedFor(kindWordParaphrase)).toBe('query')

    const explicitPayment = interpretChatMessage('pagué el arriendo', {
      state,
      todayISO: TODAY,
    })
    expect(semanticNeedFor(explicitPayment)).toBeNull()

    const bareNoun = interpretChatMessage('arriendo', {
      state,
      todayISO: TODAY,
    })
    expect(semanticNeedFor(bareNoun)).toBeNull()
  })

  test('applySemanticQueryRoute keeps periods and pockets 100% deterministic', () => {
    const state = makeState()
    const rawText = 'dónde estoy botando plata la semana pasada en Nequi'
    const base = interpretChatMessage(rawText, { state, todayISO: TODAY })
    const routed = applySemanticQueryRoute(
      base,
      { kind: 'breakdown', score: 0.88, margin: 0.2 },
      { rawText, state, todayISO: TODAY },
    )
    expect(routed).not.toBeNull()
    expect(routed?.query?.kind).toBe('breakdown')
    expect(routed?.query?.period?.id).toBe('last_week')
    expect(routed?.query?.pocketId).toBe('nequi')
    expect(routed?.answer?.kind).toBe('breakdown')
    if (routed?.answer?.kind === 'breakdown') {
      expect(routed.answer.total).toBe(50_000)
    }
  })

  test('applySemanticCategoryRoute fills missing category without altering amount or date', () => {
    const state = makeState()
    const rawText = 'pague 180 mil en don pedro ayer'
    const base = interpretChatMessage(rawText, { state, todayISO: TODAY })
    const routed = applySemanticCategoryRoute(
      base,
      { category: 'Transporte', score: 0.85, margin: 0.18 },
      { state, todayISO: TODAY },
    )
    expect(routed).not.toBeNull()
    const draft = routed?.candidates[0]?.draft
    expect(draft?.amount).toBe(180_000)
    expect(draft?.startDateISO).toBe('2026-12-16')
    expect(draft?.category).toBe('Transporte')
    expect(draft?.provenance.category).toBe('default')
  })

  test('stripTemporalPhrasesForRouting removes period noise while keeping intent words', () => {
    expect(stripTemporalPhrasesForRouting('dónde estoy botando plata este mes')).toBe(
      'donde estoy botando plata',
    )
    expect(stripTemporalPhrasesForRouting('en qué se me fue el dinero la semana pasada')).toBe(
      'en que se me fue el dinero',
    )
    expect(stripTemporalPhrasesForRouting('este mes')).toBe('este mes')
  })

  test('buildSemanticIndex caches embeddings and fails closed if embed returns null', async () => {
    const okIndex = await buildSemanticIndex(async () => [1, 0, 0])
    expect(okIndex).not.toBeNull()
    expect(okIndex?.queryPrototypes.length).toBeGreaterThan(0)
    expect(okIndex?.categoryPrototypes.length).toBeGreaterThan(0)

    const failedIndex = await buildSemanticIndex(async () => null)
    expect(failedIndex).toBeNull()
  })
})
