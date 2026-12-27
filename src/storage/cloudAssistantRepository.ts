/**
 * Isolated persistence for BYOK cloud assistant settings and API key.
 *
 * Lives in its own MMKV instance (`sanquincena:cloud_assistant`) so it is
 * never read by `exportBackup()` or `formatLocalModelMissesJsonl()`.
 */

import {
  CLOUD_ASSISTANT_MODELS,
  type CloudAssistantModel,
  DEFAULT_CLOUD_ASSISTANT_MODEL,
} from '../domain/cloudAssistant/contract'
import type { SyncKeyValueStore } from './kv'

export const CLOUD_ASSISTANT_MMKV_ID = 'sanquincena:cloud_assistant'
export const CLOUD_ASSISTANT_KEY = 'sanquincena:cloud_assistant_settings'
export const CLOUD_ASSISTANT_SCHEMA_VERSION = 1 as const

export interface CloudAssistantSettings {
  enabled: boolean
  provider: 'gemini'
  model: CloudAssistantModel
  apiKey: string
}

export interface CloudAssistantDocument {
  schemaVersion: typeof CLOUD_ASSISTANT_SCHEMA_VERSION
  settings: CloudAssistantSettings
}

const VALID_MODELS = new Set<string>(CLOUD_ASSISTANT_MODELS)

export function createDefaultCloudAssistantSettings(): CloudAssistantSettings {
  return {
    enabled: false,
    provider: 'gemini',
    model: DEFAULT_CLOUD_ASSISTANT_MODEL,
    apiKey: '',
  }
}

export function normalizeCloudAssistantSettings(
  raw: Partial<CloudAssistantSettings> | null | undefined,
): CloudAssistantSettings {
  const defaults = createDefaultCloudAssistantSettings()
  if (!raw || typeof raw !== 'object') return defaults
  const apiKey = typeof raw.apiKey === 'string' ? raw.apiKey.trim() : defaults.apiKey
  const rawModel: string = typeof raw.model === 'string' ? raw.model : ''
  const model: CloudAssistantModel =
    rawModel === 'gemini-2.5-flash'
      ? 'gemini-3.5-flash'
      : rawModel === 'gemini-2.5-flash-lite'
        ? 'gemini-3.5-flash-lite'
        : VALID_MODELS.has(rawModel)
          ? (rawModel as CloudAssistantModel)
          : defaults.model
  const enabled = apiKey.length > 0 && raw.enabled === true
  return {
    enabled,
    provider: 'gemini',
    model,
    apiKey,
  }
}

export function loadCloudAssistantSettings(store: SyncKeyValueStore): CloudAssistantSettings {
  const raw = store.getString(CLOUD_ASSISTANT_KEY)
  if (!raw) return createDefaultCloudAssistantSettings()
  try {
    const parsed = JSON.parse(raw) as Partial<CloudAssistantDocument> | null
    if (!parsed || typeof parsed !== 'object') return createDefaultCloudAssistantSettings()
    return normalizeCloudAssistantSettings(parsed.settings)
  } catch {
    return createDefaultCloudAssistantSettings()
  }
}

export function saveCloudAssistantSettings(
  store: SyncKeyValueStore,
  settings: CloudAssistantSettings,
): CloudAssistantSettings {
  const normalized = normalizeCloudAssistantSettings(settings)
  const doc: CloudAssistantDocument = {
    schemaVersion: CLOUD_ASSISTANT_SCHEMA_VERSION,
    settings: normalized,
  }
  store.set(CLOUD_ASSISTANT_KEY, JSON.stringify(doc))
  return normalized
}

export function clearCloudAssistantSettings(store: SyncKeyValueStore): void {
  store.remove(CLOUD_ASSISTANT_KEY)
}

/**
 * Returns a display-safe masked form of an API key, showing only its last 4 chars.
 */
export function maskApiKey(apiKey: string): string {
  const trimmed = apiKey.trim()
  if (trimmed === '') return ''
  if (trimmed.length <= 4) return '••••'
  return `••••${trimmed.slice(-4)}`
}
