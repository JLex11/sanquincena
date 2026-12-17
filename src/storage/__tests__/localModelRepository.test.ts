import { describe, expect, test } from 'bun:test'
import { createMemoryStore } from '../kv'
import {
  clearLocalModelMisses,
  createDefaultLocalModelSettings,
  DEFAULT_LOCAL_MODEL_SHA256,
  DEFAULT_LOCAL_MODEL_URL,
  emptyLocalModelDocument,
  finishModelReview,
  formatLocalModelMissesJsonl,
  LOCAL_MODEL_KEY,
  LOCAL_MODEL_MISSES_KEY,
  LOCAL_MODEL_SCHEMA_VERSION,
  type LocalModelDocument,
  loadLocalModelDocument,
  loadLocalModelMisses,
  loadLocalModelSettings,
  MAX_LOCAL_MODEL_MISSES,
  normalizeLocalModelSettings,
  normalizeMissKey,
  type RecordLocalModelMissInput,
  recordLocalModelMiss,
  rememberModelReview,
  saveLocalModelDocument,
  saveLocalModelSettings,
} from '../localModelRepository'

const SHA = 'a'.repeat(64)

function documentWith(settings: LocalModelDocument['settings']): LocalModelDocument {
  return { schemaVersion: LOCAL_MODEL_SCHEMA_VERSION, settings }
}

describe('localModelRepository', () => {
  test('upgrades legacy Gemma v2 and v3.1 URLs without changing consent or custom URLs', () => {
    const legacyUrls = [
      'https://github.com/JLex11/sanquincena/releases/download/local-model-v2/sanquincena-gemma3-270m-v2-q8_0.gguf',
      'https://github.com/JLex11/sanquincena/releases/download/local-model-v3.1/sanquincena-gemma3-270m-v31-q8_0.gguf',
    ]
    const expectedSha256 = 'a041484d33352c5c751e4ea597d6ba2e0192a1ceec6e15fb2f15e1000cb4ba11'
    for (const modelUrl of legacyUrls) {
      for (const enabled of [false, true]) {
        const store = createMemoryStore({
          [LOCAL_MODEL_KEY]: JSON.stringify(documentWith({ enabled, modelUrl, expectedSha256 })),
        })
        expect(loadLocalModelSettings(store)).toEqual({
          ...createDefaultLocalModelSettings(),
          enabled,
        })
      }
    }
    const custom = {
      modelUrl: 'https://example.org/custom-embed.gguf',
      expectedSha256,
      enabled: true,
    }
    expect(normalizeLocalModelSettings(custom)).toEqual(custom)
    expect(DEFAULT_LOCAL_MODEL_URL).toBe(
      'https://huggingface.co/keisuke-miyako/multilingual-e5-small-gguf-q8_0/resolve/main/multilingual-e5-small-Q8_0.gguf',
    )
  })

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
  test('distinguishes valid lexical rejections from unknown and invalid predictions, including v2 history', () => {
    const store = createMemoryStore()
    const todayISO = '2026-12-11'
    const offer = {
      task: 'INBOX',
      text: 'Uber: Genera hasta $90,000',
      lexicalIntent: 'low_confidence',
      modelOutput: '{"status":"reject","reason":"marketing"}',
    } as const
    store.set(
      LOCAL_MODEL_MISSES_KEY,
      JSON.stringify([
        {
          ...offer,
          key: normalizeMissKey(offer.task, offer.text),
          count: 2,
          firstSeenISO: todayISO,
          lastSeenISO: todayISO,
        },
      ]),
    )
    expect(loadLocalModelMisses(store)[0]).toMatchObject({
      ...offer,
      count: 2,
      outcome: 'lexical_miss',
    })
    expect(recordLocalModelMiss(store, { ...offer, todayISO })[0]?.count).toBe(3)
    recordLocalModelMiss(store, {
      ...offer,
      todayISO,
      modelOutput: '{"status":"reject","reason":"invented"}',
    })
    recordLocalModelMiss(store, {
      ...offer,
      todayISO,
      task: 'RECEIPT',
      modelOutput: '{"status":"reject","reason":"not_receipt"}',
    })
    const entries = recordLocalModelMiss(store, {
      ...offer,
      todayISO,
      task: 'CHAT',
      text: 'llegó a finde?',
      modelOutput: '{"intent":"unknown"}',
    })
    expect(entries.map((entry) => entry.outcome).sort()).toEqual([
      'lexical_miss',
      'lexical_miss',
      'model_invalid',
      'model_unknown',
    ])
  })

  test('only records explicit feedback on current proposals, once, omitting unchanged fields', () => {
    const store = createMemoryStore()
    const model = {
      enabled: true,
      status: { installed: true },
      recordMiss: (input: RecordLocalModelMissInput) => {
        recordLocalModelMiss(store, input)
      },
    }
    const source = {
      task: 'RECEIPT',
      lexicalIntent: 'merchant_missing',
      modelOutput: '{"merchant":"Palestina"}',
    } as const
    const suggested = {
      kind: 'expense',
      frequency: 'once',
      title: 'Palestina',
      amount: 45000,
      pocketId: 'operating',
      provenance: {},
      ambiguousAmount: false,
    } as const
    const text = 'El Fogón Paisa $45.000'
    const date = '2026-12-11'
    const proposal = {}
    finishModelReview(proposal, text, date, model, 'ignored')
    rememberModelReview(proposal, source)
    finishModelReview(proposal, text, date, model, {
      suggested,
      confirmed: { ...suggested, pocketId: 'another' },
    })
    finishModelReview(proposal, text, date, model, 'ignored')
    rememberModelReview(proposal, source)
    finishModelReview(proposal, text, date, { ...model, enabled: false }, 'ignored')
    expect(loadLocalModelMisses(store)).toHaveLength(0)
    rememberModelReview(proposal, source)
    finishModelReview(proposal, text, date, model, {
      suggested,
      confirmed: { ...suggested, title: 'El Fogón Paisa' },
    })
    const corrected = JSON.parse(formatLocalModelMissesJsonl(loadLocalModelMisses(store)))
    expect(corrected.outcome).toBe('model_corrected')
    expect(corrected.correction).toEqual({ title: 'El Fogón Paisa' })
    rememberModelReview(proposal, source)
    finishModelReview(proposal, text, date, model, 'ignored')
    expect(
      loadLocalModelMisses(store)
        .map((entry) => entry.outcome)
        .sort(),
    ).toEqual(['model_corrected', 'model_rejected'])
  })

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
