import { describe, expect, it } from 'bun:test'
import type { LearnedPattern } from '../../domain/cloudAssistant/learnedPatterns'
import type { PersonalAlias } from '../../domain/cloudAssistant/personalAliases'
import { createMemoryStore } from '../kv'
import {
  clearLearnedPatterns,
  clearPersonalAliases,
  LEARNED_PATTERNS_STORAGE_KEY,
  loadLearnedPatterns,
  loadPersonalAliases,
  PERSONAL_ALIASES_STORAGE_KEY,
  saveLearnedPatterns,
  savePersonalAliases,
} from '../learnedPatternsRepository'

const SAMPLE_ALIAS: PersonalAlias = {
  id: 'cat:corrientazo',
  alias: 'corrientazo',
  kind: 'category',
  target: 'Comida',
  hits: 3,
  createdAt: 100,
  lastUsedAt: 300,
}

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

  it('saves, validates, and clears personal aliases', () => {
    const store = createMemoryStore()
    expect(loadPersonalAliases(store)).toEqual([])
    savePersonalAliases(store, [SAMPLE_ALIAS])
    expect(loadPersonalAliases(store)).toEqual([SAMPLE_ALIAS])

    const entityAlias: PersonalAlias = {
      id: 'entity:mono',
      alias: 'mono',
      kind: 'entity',
      target: 'Juan Pablo',
      hits: 1,
      createdAt: 100,
      lastUsedAt: 100,
    }
    savePersonalAliases(store, [SAMPLE_ALIAS, entityAlias])
    expect(loadPersonalAliases(store)).toEqual([SAMPLE_ALIAS, entityAlias])

    store.set(PERSONAL_ALIASES_STORAGE_KEY, '{corrupt')
    expect(loadPersonalAliases(store)).toEqual([])

    store.set(
      PERSONAL_ALIASES_STORAGE_KEY,
      JSON.stringify({ schemaVersion: 99, aliases: [SAMPLE_ALIAS] }),
    )
    expect(loadPersonalAliases(store)).toEqual([])

    savePersonalAliases(store, [SAMPLE_ALIAS])
    clearPersonalAliases(store)
    expect(loadPersonalAliases(store)).toEqual([])
  })
})
