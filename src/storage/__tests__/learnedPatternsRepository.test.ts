import { describe, expect, it } from 'bun:test'
import type { LearnedPattern } from '../../domain/cloudAssistant/learnedPatterns'
import { createMemoryStore } from '../kv'
import {
  clearLearnedPatterns,
  LEARNED_PATTERNS_STORAGE_KEY,
  loadLearnedPatterns,
  saveLearnedPatterns,
} from '../learnedPatternsRepository'

const SAMPLE_PATTERN: LearnedPattern = {
  id: 'q:cuanto derroche {PERIOD}',
  template: 'cuanto derroche {PERIOD}',
  kind: 'query',
  payload: { queryKind: 'movements', movementKind: 'expense' },
  slots: ['PERIOD'],
  hits: 2,
  createdAt: 100,
  lastUsedAt: 200,
}

describe('learnedPatternsRepository', () => {
  it('saves and loads valid patterns round-trip', () => {
    const store = createMemoryStore()
    expect(loadLearnedPatterns(store)).toEqual([])
    saveLearnedPatterns(store, [SAMPLE_PATTERN])
    expect(loadLearnedPatterns(store)).toEqual([SAMPLE_PATTERN])
  })

  it('returns empty array on schemaVersion mismatch or corrupt JSON', () => {
    const store = createMemoryStore()
    store.set(
      LEARNED_PATTERNS_STORAGE_KEY,
      JSON.stringify({ schemaVersion: 999, patterns: [SAMPLE_PATTERN] }),
    )
    expect(loadLearnedPatterns(store)).toEqual([])

    store.set(LEARNED_PATTERNS_STORAGE_KEY, '{not-json')
    expect(loadLearnedPatterns(store)).toEqual([])
  })

  it('clears persisted patterns', () => {
    const store = createMemoryStore()
    saveLearnedPatterns(store, [SAMPLE_PATTERN])
    clearLearnedPatterns(store)
    expect(store.getString(LEARNED_PATTERNS_STORAGE_KEY)).toBeUndefined()
    expect(loadLearnedPatterns(store)).toEqual([])
  })
})
