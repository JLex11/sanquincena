import { describe, expect, test } from 'bun:test'
import { createMemoryStore } from '../kv'
import {
  clearLocalModelMisses,
  createDefaultLocalModelSettings,
  DEFAULT_LOCAL_MODEL_SHA256,
  DEFAULT_LOCAL_MODEL_URL,
  emptyLocalModelDocument,
  formatLocalModelMissesJsonl,
  LOCAL_MODEL_KEY,
  LOCAL_MODEL_SCHEMA_VERSION,
  type LocalModelDocument,
  loadLocalModelDocument,
  loadLocalModelMisses,
  loadLocalModelSettings,
  MAX_LOCAL_MODEL_MISSES,
  normalizeLocalModelSettings,
  normalizeMissKey,
  recordLocalModelMiss,
  saveLocalModelDocument,
  saveLocalModelSettings,
} from '../localModelRepository'

const SHA = 'a'.repeat(64)

function documentWith(settings: LocalModelDocument['settings']): LocalModelDocument {
  return { schemaVersion: LOCAL_MODEL_SCHEMA_VERSION, settings }
}

describe('localModelRepository', () => {
  test('loads defaults when the key is absent', () => {
    const store = createMemoryStore()

    expect(loadLocalModelDocument(store)).toEqual(emptyLocalModelDocument())
    expect(loadLocalModelDocument(store)).toEqual({
      schemaVersion: 1,
      settings: {
        enabled: false,
        modelUrl: DEFAULT_LOCAL_MODEL_URL,
        expectedSha256: DEFAULT_LOCAL_MODEL_SHA256,
      },
    })
    expect(loadLocalModelSettings(store)).toEqual(createDefaultLocalModelSettings())
  })

  test('round-trips enabled, model URL and expected SHA-256', () => {
    const store = createMemoryStore()
    const document = documentWith({
      enabled: true,
      modelUrl: 'https://example.com/model.gguf',
      expectedSha256: SHA,
    })

    saveLocalModelDocument(store, document)

    expect(loadLocalModelDocument(store)).toEqual(document)
    expect(loadLocalModelSettings(store)).toEqual(document.settings)
    expect(JSON.parse(store.getString(LOCAL_MODEL_KEY) ?? '')).toEqual(document)
  })

  test('saveLocalModelSettings round-trips through the settings helpers', () => {
    const store = createMemoryStore()
    const settings = {
      enabled: true,
      modelUrl: 'https://example.com/other.gguf',
      expectedSha256: 'b'.repeat(64),
    }

    saveLocalModelSettings(store, settings)

    expect(loadLocalModelSettings(store)).toEqual(settings)
    expect(loadLocalModelDocument(store)).toEqual(documentWith(settings))
  })

  test('starts empty when the payload is corrupt or uses another schema version', () => {
    const corrupt = createMemoryStore({ [LOCAL_MODEL_KEY]: '{not json' })
    expect(loadLocalModelDocument(corrupt)).toEqual(emptyLocalModelDocument())

    const future = createMemoryStore({
      [LOCAL_MODEL_KEY]: JSON.stringify({
        schemaVersion: 99,
        settings: { enabled: true, modelUrl: 'https://example.com/model.gguf' },
      }),
    })
    expect(loadLocalModelDocument(future)).toEqual(emptyLocalModelDocument())
  })

  test('normalizes malformed settings instead of trusting stored types', () => {
    const store = createMemoryStore({
      [LOCAL_MODEL_KEY]: JSON.stringify({
        schemaVersion: 1,
        settings: {
          enabled: 'yes',
          modelUrl: 42,
          expectedSha256: null,
        },
      }),
    })

    expect(loadLocalModelSettings(store)).toEqual(createDefaultLocalModelSettings())
  })

  test('fills the default source for existing users and preserves their opt-in', () => {
    const store = createMemoryStore({
      [LOCAL_MODEL_KEY]: JSON.stringify({
        schemaVersion: 1,
        settings: { enabled: true, modelUrl: '', expectedSha256: '' },
      }),
    })

    expect(loadLocalModelSettings(store)).toEqual({
      ...createDefaultLocalModelSettings(),
      enabled: true,
    })
    expect(
      normalizeLocalModelSettings({ modelUrl: DEFAULT_LOCAL_MODEL_URL, expectedSha256: SHA })
        .expectedSha256,
    ).toBe(DEFAULT_LOCAL_MODEL_SHA256)
  })

  test('trims the URL and SHA-256 on save and on load', () => {
    const store = createMemoryStore()

    saveLocalModelSettings(store, {
      enabled: true,
      modelUrl: '  https://example.com/model.gguf  ',
      expectedSha256: '  abc123  ',
    })
    expect(loadLocalModelSettings(store)).toEqual({
      enabled: true,
      modelUrl: 'https://example.com/model.gguf',
      expectedSha256: 'abc123',
    })

    const padded = createMemoryStore({
      [LOCAL_MODEL_KEY]: JSON.stringify({
        schemaVersion: 1,
        settings: {
          enabled: true,
          modelUrl: ' https://example.com/padded.gguf ',
          expectedSha256: ' def456 ',
        },
      }),
    })
    expect(loadLocalModelSettings(padded)).toEqual({
      enabled: true,
      modelUrl: 'https://example.com/padded.gguf',
      expectedSha256: 'def456',
    })
  })

  test('only enabled === true survives normalization', () => {
    expect(normalizeLocalModelSettings({ enabled: true }).enabled).toBe(true)
    expect(normalizeLocalModelSettings({ enabled: 1 }).enabled).toBe(false)
    expect(normalizeLocalModelSettings({ enabled: 'true' }).enabled).toBe(false)
    expect(normalizeLocalModelSettings(undefined)).toEqual(createDefaultLocalModelSettings())
    expect(normalizeLocalModelSettings(null)).toEqual(createDefaultLocalModelSettings())
  })

  test('recovers flat settings written outside the nested settings object', () => {
    const store = createMemoryStore({
      [LOCAL_MODEL_KEY]: JSON.stringify({
        schemaVersion: 1,
        enabled: true,
        modelUrl: 'https://example.com/flat.gguf',
        expectedSha256: SHA,
      }),
    })

    expect(loadLocalModelSettings(store)).toEqual({
      enabled: true,
      modelUrl: 'https://example.com/flat.gguf',
      expectedSha256: SHA,
    })
  })

  test('writes only its own key and leaves the rest of the store untouched', () => {
    const store = createMemoryStore({
      'sanquincena:inbox': '{"keep":true}',
      'sanquincena:financial_state': '{"alsoKeep":true}',
    })

    saveLocalModelSettings(store, {
      enabled: false,
      modelUrl: 'https://example.com/model.gguf',
      expectedSha256: '',
    })

    expect(store.getString('sanquincena:inbox')).toBe('{"keep":true}')
    expect(store.getString('sanquincena:financial_state')).toBe('{"alsoKeep":true}')
    expect(LOCAL_MODEL_KEY).toBe('sanquincena:local_model')
    expect(store.getString(LOCAL_MODEL_KEY)).toBeDefined()
    expect(loadLocalModelDocument(store).schemaVersion).toBe(1)
  })
})

describe('localModelMisses', () => {
  test('dedupes misses ignoring accents, case and extra whitespace', () => {
    const store = createMemoryStore()
    expect(normalizeMissKey('CHAT', '  ¿Voy a llegar a FIN de mes? ')).toBe(
      normalizeMissKey('CHAT', '¿voy a llegar a fin de mes?'),
    )

    recordLocalModelMiss(store, {
      task: 'CHAT',
      text: 'voy a llegar a fin de mes?',
      lexicalIntent: 'query_projection',
      modelOutput: '{"intent":"unknown"}',
      todayISO: '2026-12-11',
    })
    const updated = recordLocalModelMiss(store, {
      task: 'CHAT',
      text: '  VOY a llegar   a fin de mes? ',
      lexicalIntent: 'query_projection',
      modelOutput: '{"intent":"unknown"}',
      todayISO: '2026-12-12',
    })

    expect(updated).toHaveLength(1)
    expect(updated[0]?.count).toBe(2)
    expect(updated[0]?.firstSeenISO).toBe('2026-12-11')
    expect(updated[0]?.lastSeenISO).toBe('2026-12-12')
  })

  test('exports valid JSONL and clears cleanly', () => {
    const store = createMemoryStore()
    const list = recordLocalModelMiss(store, {
      task: 'CHAT',
      text: 'me alcanza pal arriendo?',
      lexicalIntent: 'unknown',
      modelOutput: '{"intent":"unknown"}',
      todayISO: '2026-12-11',
    })
    const jsonl = formatLocalModelMissesJsonl(list)
    const parsed = JSON.parse(jsonl) as { task: string; text: string; count: number }
    expect(parsed.task).toBe('CHAT')
    expect(parsed.text).toBe('me alcanza pal arriendo?')
    expect(parsed.count).toBe(1)

    clearLocalModelMisses(store)
    expect(loadLocalModelMisses(store)).toEqual([])
  })

  test('enforces MAX_LOCAL_MODEL_MISSES cap', () => {
    const store = createMemoryStore()
    for (let i = 0; i < MAX_LOCAL_MODEL_MISSES + 15; i += 1) {
      recordLocalModelMiss(store, {
        task: 'CHAT',
        text: `frase desconocida ${i}`,
        lexicalIntent: 'unknown',
        modelOutput: '{"intent":"unknown"}',
        todayISO: '2026-12-11',
      })
    }
    expect(loadLocalModelMisses(store)).toHaveLength(MAX_LOCAL_MODEL_MISSES)
  })
})
