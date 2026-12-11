import type { SyncKeyValueStore } from './kv'

export const LOCAL_MODEL_KEY = 'sanquincena:local_model'
export const LOCAL_MODEL_MMKV_ID = 'sanquincena.localmodel'
export const LOCAL_MODEL_SCHEMA_VERSION = 1 as const
export const DEFAULT_LOCAL_MODEL_URL =
  'https://github.com/JLex11/sanquincena/releases/download/local-model-v2/sanquincena-gemma3-270m-v2-q8_0.gguf'
export const DEFAULT_LOCAL_MODEL_SHA256 =
  'a041484d33352c5c751e4ea597d6ba2e0192a1ceec6e15fb2f15e1000cb4ba11'

export interface LocalModelSettings {
  enabled: boolean
  modelUrl: string
  expectedSha256: string
}

export type LocalModelConfig = LocalModelSettings

export interface LocalModelDocument {
  schemaVersion: 1
  settings: LocalModelSettings
}

export function createDefaultLocalModelSettings(): LocalModelSettings {
  return {
    enabled: false,
    modelUrl: DEFAULT_LOCAL_MODEL_URL,
    expectedSha256: DEFAULT_LOCAL_MODEL_SHA256,
  }
}

export function emptyLocalModelDocument(): LocalModelDocument {
  return {
    schemaVersion: LOCAL_MODEL_SCHEMA_VERSION,
    settings: createDefaultLocalModelSettings(),
  }
}

function normalizeString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function normalizeLocalModelSettings(value: unknown): LocalModelSettings {
  if (value === null || typeof value !== 'object') return createDefaultLocalModelSettings()
  const settings = value as Record<string, unknown>
  const modelUrl = normalizeString(settings.modelUrl)
  const expectedSha256 = normalizeString(settings.expectedSha256)
  if (modelUrl === '' && expectedSha256 === '') {
    return { ...createDefaultLocalModelSettings(), enabled: settings.enabled === true }
  }
  return {
    enabled: settings.enabled === true,
    modelUrl,
    expectedSha256:
      modelUrl === DEFAULT_LOCAL_MODEL_URL ? DEFAULT_LOCAL_MODEL_SHA256 : expectedSha256,
  }
}

export function loadLocalModelDocument(store: SyncKeyValueStore): LocalModelDocument {
  const raw = store.getString(LOCAL_MODEL_KEY)
  if (raw === undefined) return emptyLocalModelDocument()
  try {
    const parsed = JSON.parse(raw) as Partial<LocalModelDocument> & Record<string, unknown>
    if (parsed.schemaVersion !== LOCAL_MODEL_SCHEMA_VERSION) {
      return emptyLocalModelDocument()
    }
    // Canonical documents nest the settings; flat fields are accepted on
    // load so a hand-written or older payload still recovers its config.
    const source =
      parsed.settings !== null && typeof parsed.settings === 'object' ? parsed.settings : parsed
    return {
      schemaVersion: LOCAL_MODEL_SCHEMA_VERSION,
      settings: normalizeLocalModelSettings(source),
    }
  } catch {
    return emptyLocalModelDocument()
  }
}

export function saveLocalModelDocument(store: SyncKeyValueStore, doc: LocalModelDocument): void {
  store.set(
    LOCAL_MODEL_KEY,
    JSON.stringify({
      schemaVersion: LOCAL_MODEL_SCHEMA_VERSION,
      settings: normalizeLocalModelSettings(doc.settings),
    }),
  )
}

export function loadLocalModelSettings(store: SyncKeyValueStore): LocalModelSettings {
  return loadLocalModelDocument(store).settings
}

export function saveLocalModelSettings(
  store: SyncKeyValueStore,
  settings: LocalModelSettings,
): void {
  saveLocalModelDocument(store, {
    schemaVersion: LOCAL_MODEL_SCHEMA_VERSION,
    settings,
  })
}

// ── Local deduped miss collector (for offline v3 dataset curation) ──

export const LOCAL_MODEL_MISSES_KEY = 'sanquincena:local_model_misses'
export const MAX_LOCAL_MODEL_MISSES = 200
const MAX_MISS_TEXT_LENGTH = 280
const MAX_MISS_OUTPUT_LENGTH = 400

export type LocalModelMissTask = 'CHAT' | 'INBOX' | 'RECEIPT'

export interface LocalModelMissEntry {
  key: string
  task: LocalModelMissTask
  text: string
  lexicalIntent: string
  modelOutput: string
  count: number
  firstSeenISO: string
  lastSeenISO: string
}

export interface RecordLocalModelMissInput {
  task: LocalModelMissTask
  text: string
  lexicalIntent: string
  modelOutput: string
  todayISO: string
}

const VALID_TASKS = new Set<string>(['CHAT', 'INBOX', 'RECEIPT'])

export function normalizeMissKey(task: LocalModelMissTask, text: string): string {
  const folded = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
  return `${task}:${folded}`
}

function normalizeMissEntry(value: unknown): LocalModelMissEntry | null {
  if (value === null || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const task =
    typeof raw.task === 'string' && VALID_TASKS.has(raw.task)
      ? (raw.task as LocalModelMissTask)
      : null
  const text = normalizeString(raw.text).slice(0, MAX_MISS_TEXT_LENGTH)
  if (!task || text === '') return null
  const key = normalizeString(raw.key) || normalizeMissKey(task, text)
  const count =
    typeof raw.count === 'number' && Number.isFinite(raw.count) && raw.count >= 1
      ? Math.floor(raw.count)
      : 1
  const firstSeenISO = normalizeString(raw.firstSeenISO)
  const lastSeenISO = normalizeString(raw.lastSeenISO) || firstSeenISO
  return {
    key,
    task,
    text,
    lexicalIntent: normalizeString(raw.lexicalIntent) || 'unknown',
    modelOutput: normalizeString(raw.modelOutput).slice(0, MAX_MISS_OUTPUT_LENGTH),
    count,
    firstSeenISO,
    lastSeenISO,
  }
}

export function loadLocalModelMisses(store: SyncKeyValueStore): LocalModelMissEntry[] {
  const raw = store.getString(LOCAL_MODEL_MISSES_KEY)
  if (raw === undefined) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const deduped = new Map<string, LocalModelMissEntry>()
    for (const item of parsed) {
      const entry = normalizeMissEntry(item)
      if (!entry) continue
      const existing = deduped.get(entry.key)
      if (!existing) {
        deduped.set(entry.key, entry)
      } else {
        deduped.set(entry.key, {
          ...existing,
          count: existing.count + entry.count,
          lastSeenISO:
            entry.lastSeenISO >= existing.lastSeenISO ? entry.lastSeenISO : existing.lastSeenISO,
        })
      }
    }
    return [...deduped.values()].sort((a, b) => b.lastSeenISO.localeCompare(a.lastSeenISO))
  } catch {
    return []
  }
}

export function recordLocalModelMiss(
  store: SyncKeyValueStore,
  input: RecordLocalModelMissInput,
): LocalModelMissEntry[] {
  const trimmed = input.text.trim().slice(0, MAX_MISS_TEXT_LENGTH)
  if (trimmed === '') return loadLocalModelMisses(store)

  const key = normalizeMissKey(input.task, trimmed)
  const current = loadLocalModelMisses(store)
  const index = current.findIndex((entry) => entry.key === key)

  const next = [...current]
  if (index >= 0) {
    const prev = next[index]!
    next[index] = {
      ...prev,
      text: trimmed,
      lexicalIntent: input.lexicalIntent.trim() || prev.lexicalIntent,
      modelOutput: input.modelOutput.trim().slice(0, MAX_MISS_OUTPUT_LENGTH),
      count: prev.count + 1,
      lastSeenISO: input.todayISO,
    }
  } else {
    next.push({
      key,
      task: input.task,
      text: trimmed,
      lexicalIntent: input.lexicalIntent.trim() || 'unknown',
      modelOutput: input.modelOutput.trim().slice(0, MAX_MISS_OUTPUT_LENGTH),
      count: 1,
      firstSeenISO: input.todayISO,
      lastSeenISO: input.todayISO,
    })
  }

  // Keep newest / most frequent entries within the hard cap.
  next.sort((a, b) => {
    const byDate = b.lastSeenISO.localeCompare(a.lastSeenISO)
    if (byDate !== 0) return byDate
    return b.count - a.count
  })
  const capped = next.slice(0, MAX_LOCAL_MODEL_MISSES)
  store.set(LOCAL_MODEL_MISSES_KEY, JSON.stringify(capped))
  return capped
}

export function clearLocalModelMisses(store: SyncKeyValueStore): void {
  store.set(LOCAL_MODEL_MISSES_KEY, '[]')
}

export function formatLocalModelMissesJsonl(misses: readonly LocalModelMissEntry[]): string {
  return misses
    .map((m) =>
      JSON.stringify({
        task: m.task,
        text: m.text,
        lexicalIntent: m.lexicalIntent,
        modelOutput: m.modelOutput,
        count: m.count,
        firstSeenISO: m.firstSeenISO,
        lastSeenISO: m.lastSeenISO,
      }),
    )
    .join('\n')
}
