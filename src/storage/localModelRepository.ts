import type { MovementDraft } from '../domain/chat/types'
import { parseAndValidateLocalOutput } from '../domain/localModel/contract'
import type { SyncKeyValueStore } from './kv'

export const LOCAL_MODEL_KEY = 'sanquincena:local_model'
export const LOCAL_MODEL_MMKV_ID = 'sanquincena.localmodel'
export const LOCAL_MODEL_SCHEMA_VERSION = 1 as const
const LEGACY_LOCAL_MODEL_URLS = new Set([
  'https://github.com/JLex11/sanquincena/releases/download/local-model-v2/sanquincena-gemma3-270m-v2-q8_0.gguf',
  'https://github.com/JLex11/sanquincena/releases/download/local-model-v3.1/sanquincena-gemma3-270m-v31-q8_0.gguf',
  'https://huggingface.co/cstr/multilingual-e5-small-GGUF/resolve/main/multilingual-e5-small-q8_0.gguf',
])
export const DEFAULT_LOCAL_MODEL_FILENAME = 'multilingual-e5-small-q8_0.gguf'
export const DEFAULT_LOCAL_MODEL_URL =
  'https://huggingface.co/keisuke-miyako/multilingual-e5-small-gguf-q8_0/resolve/main/multilingual-e5-small-Q8_0.gguf'
export const DEFAULT_LOCAL_MODEL_SHA256 =
  '0d5a5a0b0ad84faad6357a6145e769b0661f0efbf53acf74598afc34dab454f4'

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
  if (LEGACY_LOCAL_MODEL_URLS.has(modelUrl) || (modelUrl === '' && expectedSha256 === '')) {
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
const OUTCOMES = [
  'lexical_miss',
  'model_unknown',
  'model_invalid',
  'model_corrected',
  'model_rejected',
] as const
type MissOutcome = (typeof OUTCOMES)[number]
const REVIEW_FIELDS = ['amount', 'kind', 'title', 'category', 'startDateISO'] as const
type ReviewChanges = Partial<Pick<MovementDraft, (typeof REVIEW_FIELDS)[number]>>

export interface LocalModelMissEntry {
  key: string
  task: LocalModelMissTask
  text: string
  lexicalIntent: string
  modelOutput: string
  outcome: MissOutcome
  correction?: ReviewChanges
  count: number
  firstSeenISO: string
  lastSeenISO: string
}

export interface RecordLocalModelMissInput {
  task: LocalModelMissTask
  text: string
  lexicalIntent: string
  modelOutput: string
  outcome?: 'model_corrected' | 'model_rejected'
  correction?: ReviewChanges
  todayISO: string
}

const VALID_TASKS = new Set<string>(['CHAT', 'INBOX', 'RECEIPT'])

function classifyMiss(task: LocalModelMissTask, output: string): MissOutcome {
  const result = parseAndValidateLocalOutput(task, output)
  if (result.ok) {
    const data = result.data
    if ('status' in data && data.status === 'reject') return 'lexical_miss'
    if ('intent' in data && data.intent === 'unknown') return 'model_unknown'
  }
  // Includes well-formed outputs refused by the app's safety checks.
  return 'model_invalid'
}

function readCorrection(value: unknown): ReviewChanges | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  const correction: ReviewChanges = {}
  for (const field of REVIEW_FIELDS) {
    const next = raw[field]
    if (field === 'amount') {
      if (typeof next === 'number' && Number.isFinite(next) && next > 0) correction.amount = next
    } else if (field === 'kind') {
      if (next === 'income' || next === 'expense') correction.kind = next
    } else if (typeof next === 'string' && next.trim()) {
      correction[field] = next.trim().slice(0, MAX_MISS_TEXT_LENGTH)
    }
  }
  return Object.keys(correction).length ? correction : undefined
}

// Only a proposal reviewed in this session can produce feedback. Never persist
// an extra copy of each notification or OCR result just to track its origin.
type ReviewSource = Pick<RecordLocalModelMissInput, 'task' | 'modelOutput' | 'lexicalIntent'>
const pendingReviews = new WeakMap<object, ReviewSource>()

export function rememberModelReview(proposal: object, source: ReviewSource) {
  pendingReviews.set(proposal, source)
}

export function finishModelReview(
  proposal: object | undefined,
  text: string | undefined,
  todayISO: string,
  model: {
    enabled: boolean
    status: { installed: boolean }
    recordMiss: (input: RecordLocalModelMissInput) => void
  },
  action: 'ignored' | { suggested: MovementDraft; confirmed: MovementDraft },
) {
  if (!proposal) return
  const source = pendingReviews.get(proposal)
  if (!source) return
  pendingReviews.delete(proposal)
  if (!text || !model.enabled || !model.status.installed) return
  let correction: ReviewChanges | undefined
  if (action !== 'ignored') {
    const changes = REVIEW_FIELDS.filter((key) => action.confirmed[key] !== action.suggested[key])
    correction = readCorrection(
      Object.fromEntries(changes.map((key) => [key, action.confirmed[key]])),
    )
    if (!correction) return
  }
  try {
    model.recordMiss({
      ...source,
      text,
      todayISO,
      outcome: correction ? 'model_corrected' : 'model_rejected',
      correction,
    })
  } catch {
    // Feedback is optional. The original action has already been committed.
  }
}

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
  const modelOutput = normalizeString(raw.modelOutput).slice(0, MAX_MISS_OUTPUT_LENGTH)
  const outcome = OUTCOMES.find((label) => label === raw.outcome) ?? classifyMiss(task, modelOutput)
  const key = `${normalizeMissKey(task, text)}:${outcome}`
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
    modelOutput,
    outcome,
    correction: outcome === 'model_corrected' ? readCorrection(raw.correction) : undefined,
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
            entry.lastSeenISO.localeCompare(existing.lastSeenISO) >= 0
              ? entry.lastSeenISO
              : existing.lastSeenISO,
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

  const outcome = input.outcome ?? classifyMiss(input.task, input.modelOutput)
  const key = `${normalizeMissKey(input.task, trimmed)}:${outcome}`
  const current = loadLocalModelMisses(store)
  const index = current.findIndex((entry) => entry.key === key)

  const next = [...current]
  if (index >= 0) {
    const prev = next[index]!
    next[index] = {
      ...prev,
      correction: input.correction,
      text: trimmed,
      lexicalIntent: input.lexicalIntent.trim() || prev.lexicalIntent,
      modelOutput: input.modelOutput.trim().slice(0, MAX_MISS_OUTPUT_LENGTH),
      count: prev.count + 1,
      lastSeenISO: input.todayISO,
    }
  } else {
    next.push({
      key,
      outcome,
      correction: input.correction,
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
        outcome: m.outcome,
        correction: m.correction,
        count: m.count,
        firstSeenISO: m.firstSeenISO,
        lastSeenISO: m.lastSeenISO,
      }),
    )
    .join('\n')
}
