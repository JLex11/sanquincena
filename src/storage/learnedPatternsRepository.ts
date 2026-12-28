/**
 * Local persistence for learned assistant template patterns.
 *
 * Stored alongside cloud assistant settings inside the isolated
 * `sanquincena:cloud_assistant` MMKV instance so it stays excluded from JSON
 * backups and is cleared cleanly on `resetAllData()`.
 */

import {
  LEARNED_PATTERNS_SCHEMA_VERSION,
  type LearnedPattern,
  MAX_LEARNED_PATTERNS,
} from '../domain/cloudAssistant/learnedPatterns'
import {
  MAX_PERSONAL_ALIASES,
  PERSONAL_ALIASES_SCHEMA_VERSION,
  type PersonalAlias,
} from '../domain/cloudAssistant/personalAliases'
import type { SyncKeyValueStore } from './kv'

export const LEARNED_PATTERNS_STORAGE_KEY = 'sanquincena.cloud_assistant.learned_patterns.v1'
export const PERSONAL_ALIASES_STORAGE_KEY = 'sanquincena.cloud_assistant.personal_aliases.v1'

interface LearnedPatternsDocument {
  schemaVersion: typeof LEARNED_PATTERNS_SCHEMA_VERSION
  patterns: LearnedPattern[]
}

function isValidPattern(raw: unknown): raw is LearnedPattern {
  if (!raw || typeof raw !== 'object') return false
  const item = raw as Partial<LearnedPattern>
  if (typeof item.id !== 'string' || item.id === '') return false
  if (typeof item.template !== 'string' || item.template === '') return false
  if (item.kind !== 'query' && item.kind !== 'action') return false
  if (!item.payload || typeof item.payload !== 'object') return false
  if (!Array.isArray(item.slots) || !item.slots.every((s) => typeof s === 'string')) return false
  if (typeof item.hits !== 'number' || !Number.isFinite(item.hits) || item.hits < 1) return false
  if (typeof item.createdAt !== 'number' || !Number.isFinite(item.createdAt)) return false
  if (typeof item.lastUsedAt !== 'number' || !Number.isFinite(item.lastUsedAt)) return false
  return true
}

export function loadLearnedPatterns(store: SyncKeyValueStore): LearnedPattern[] {
  const raw = store.getString(LEARNED_PATTERNS_STORAGE_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as Partial<LearnedPatternsDocument> | null
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.schemaVersion !== LEARNED_PATTERNS_SCHEMA_VERSION ||
      !Array.isArray(parsed.patterns)
    ) {
      return []
    }
    return parsed.patterns.filter(isValidPattern).slice(0, MAX_LEARNED_PATTERNS)
  } catch {
    return []
  }
}

export function saveLearnedPatterns(
  store: SyncKeyValueStore,
  patterns: readonly LearnedPattern[],
): LearnedPattern[] {
  const trimmed = patterns.slice(0, MAX_LEARNED_PATTERNS)
  const doc: LearnedPatternsDocument = {
    schemaVersion: LEARNED_PATTERNS_SCHEMA_VERSION,
    patterns: trimmed,
  }
  store.set(LEARNED_PATTERNS_STORAGE_KEY, JSON.stringify(doc))
  return trimmed
}

export function clearLearnedPatterns(store: SyncKeyValueStore): void {
  store.remove(LEARNED_PATTERNS_STORAGE_KEY)
}

interface PersonalAliasesDocument {
  schemaVersion: typeof PERSONAL_ALIASES_SCHEMA_VERSION
  aliases: PersonalAlias[]
}

function isValidAlias(raw: unknown): raw is PersonalAlias {
  if (!raw || typeof raw !== 'object') return false
  const item = raw as Partial<PersonalAlias>
  if (typeof item.id !== 'string' || item.id === '') return false
  if (typeof item.alias !== 'string' || item.alias === '') return false
  if (item.kind !== 'category' && item.kind !== 'pocket' && item.kind !== 'entity') return false
  if (typeof item.target !== 'string' || item.target === '') return false
  if (typeof item.hits !== 'number' || !Number.isFinite(item.hits) || item.hits < 1) return false
  if (typeof item.createdAt !== 'number' || !Number.isFinite(item.createdAt)) return false
  if (typeof item.lastUsedAt !== 'number' || !Number.isFinite(item.lastUsedAt)) return false
  return true
}

export function loadPersonalAliases(store: SyncKeyValueStore): PersonalAlias[] {
  const raw = store.getString(PERSONAL_ALIASES_STORAGE_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as Partial<PersonalAliasesDocument> | null
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.schemaVersion !== PERSONAL_ALIASES_SCHEMA_VERSION ||
      !Array.isArray(parsed.aliases)
    ) {
      return []
    }
    return parsed.aliases.filter(isValidAlias).slice(0, MAX_PERSONAL_ALIASES)
  } catch {
    return []
  }
}

export function savePersonalAliases(
  store: SyncKeyValueStore,
  aliases: readonly PersonalAlias[],
): PersonalAlias[] {
  const trimmed = aliases.slice(0, MAX_PERSONAL_ALIASES)
  const doc: PersonalAliasesDocument = {
    schemaVersion: PERSONAL_ALIASES_SCHEMA_VERSION,
    aliases: trimmed,
  }
  store.set(PERSONAL_ALIASES_STORAGE_KEY, JSON.stringify(doc))
  return trimmed
}

export function clearPersonalAliases(store: SyncKeyValueStore): void {
  store.remove(PERSONAL_ALIASES_STORAGE_KEY)
}
