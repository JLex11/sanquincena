import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { interpretChatMessage } from '../interpret'
import { parseChatMessage } from '../parse'

const TODAY = '2026-12-04'
const TOKENS = [
  'gaste',
  'pague',
  'compre',
  'recibi',
  'cobre',
  'movi',
  'pase',
  '45',
  '50k',
  '1,2m',
  'mil',
  'millones',
  'quince',
  'en',
  'de',
  'el',
  'la',
  'mi',
  'me',
  'almuerso',
  'almuerzo',
  'uber',
  'arriendo',
  'internet',
  'mercado',
  'casa',
  'tarjeta',
  'ayer',
  'manana',
  'lunes',
  '15',
  '30',
  'noviembre',
  'cada',
  'quincena',
  'cuanto',
  'debo',
  'deben',
  'prestamo',
  'ahorro',
  'transferencia',
  'gastos',
  'ingresos',
  '$',
  '.',
  ',',
  '-',
  '/',
  '?',
  'asdf',
  'zzz',
  '123456789012345',
  'mil millones',
  '😀',
]

function seeded(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

const VALID_SLOTS = new Set([
  'kind',
  'title',
  'amount',
  'frequency',
  'startDate',
  'category',
  'pocket',
])

describe('adversarial: fuzz', () => {
  test('never throws and keeps every candidate well formed', () => {
    const random = seeded(0x5a17c0de)
    const state = createEmptyFinancialState(TODAY)
    state.initialized = true

    for (let iteration = 0; iteration < 400; iteration += 1) {
      const tokenCount = Math.floor(random() * 8)
      const text = Array.from({ length: tokenCount }, () => {
        return TOKENS[Math.floor(random() * TOKENS.length)] ?? ''
      }).join(' ')

      const parsed = parseChatMessage(text, { todayISO: TODAY })
      expect(typeof parsed.normalized).toBe('string')
      expect(parsed.confidence).toBeGreaterThanOrEqual(0)
      expect(parsed.confidence).toBeLessThanOrEqual(1)

      for (const candidate of parsed.candidates) {
        expect(candidate.label.length).toBeGreaterThan(0)
        expect(candidate.score).toBeGreaterThanOrEqual(0)
        expect(candidate.score).toBeLessThanOrEqual(1)
        if (candidate.draft.amount !== undefined) {
          expect(Number.isFinite(candidate.draft.amount)).toBe(true)
          expect(candidate.draft.amount).toBeGreaterThanOrEqual(0)
        }
        if (candidate.draft.startDateISO !== undefined) {
          expect(candidate.draft.startDateISO).toMatch(/^\d{4}-\d{2}-\d{2}$/)
        }
        for (const slot of candidate.missing) {
          expect(VALID_SLOTS.has(slot)).toBe(true)
        }
      }

      const result = interpretChatMessage(text, { state, todayISO: TODAY })
      for (const candidate of result.candidates) {
        expect(candidate.score).toBeGreaterThanOrEqual(0)
        expect(candidate.score).toBeLessThanOrEqual(1)
        if (candidate.intent === 'mark_paid') {
          expect(candidate.occurrenceKey.length).toBeGreaterThan(0)
          expect(candidate.occurrenceDateISO).toMatch(/^\d{4}-\d{2}-\d{2}$/)
          expect(candidate.ruleId.length).toBeGreaterThan(0)
        }
      }
    }
  })
})
