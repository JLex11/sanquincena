import {
  DEFAULT_PROFILE_REGISTRY,
  normalizeProfileRegistry,
  type ProfileId,
  type ProfileRegistry,
} from '../domain/profiles'
import type { SyncKeyValueStore } from './kv'
import {
  FINANCIAL_STATE_KEY,
  loadPreferences,
  PREFERENCES_KEY,
  PROFILE_NAME_KEY,
  RECOVERY_STATE_KEY,
  savePreferences,
} from './repository'
import { SCENARIOS_KEY } from './scenarioRepository'

export const PROFILES_REGISTRY_KEY = 'sanquincena:profiles'

export const DEFAULT_PROFILE_KNOWN_KEYS = [
  FINANCIAL_STATE_KEY,
  PREFERENCES_KEY,
  PROFILE_NAME_KEY,
  RECOVERY_STATE_KEY,
  SCENARIOS_KEY,
] as const

const KEY_PREFIX = 'sanquincena:'

export function loadProfileRegistry(store: SyncKeyValueStore): ProfileRegistry {
  const raw = store.getString(PROFILES_REGISTRY_KEY)
  if (raw === undefined || raw.trim() === '') {
    return {
      activeProfile: DEFAULT_PROFILE_REGISTRY.activeProfile,
      enabledProfiles: [...DEFAULT_PROFILE_REGISTRY.enabledProfiles],
    }
  }
  try {
    return normalizeProfileRegistry(JSON.parse(raw))
  } catch {
    return {
      activeProfile: DEFAULT_PROFILE_REGISTRY.activeProfile,
      enabledProfiles: [...DEFAULT_PROFILE_REGISTRY.enabledProfiles],
    }
  }
}

export function saveProfileRegistry(store: SyncKeyValueStore, registry: ProfileRegistry): void {
  store.set(PROFILES_REGISTRY_KEY, JSON.stringify(normalizeProfileRegistry(registry)))
}

export function scopeProfileKey(profileId: ProfileId, key: string): string {
  if (profileId === 'personal') return key
  if (key.startsWith(KEY_PREFIX)) {
    return `${KEY_PREFIX}${profileId}:${key.slice(KEY_PREFIX.length)}`
  }
  return `${KEY_PREFIX}${profileId}:${key}`
}

/**
 * Wraps a KV store so reads, writes, removes, and clearAll only affect keys
 * belonging to the given profile. Personal keeps legacy unprefixed keys so
 * existing installations require zero migration.
 */
export function createProfileScopedStore(
  base: SyncKeyValueStore,
  profileId: ProfileId,
  knownKeys: readonly string[] = DEFAULT_PROFILE_KNOWN_KEYS,
): SyncKeyValueStore {
  return {
    getString(key: string): string | undefined {
      return base.getString(scopeProfileKey(profileId, key))
    },
    set(key: string, value: string): void {
      base.set(scopeProfileKey(profileId, key), value)
    },
    remove(key: string): void {
      base.remove(scopeProfileKey(profileId, key))
    },
    clearAll(): void {
      for (const key of knownKeys) {
        base.remove(scopeProfileKey(profileId, key))
      }
    },
  }
}

/**
 * Copies the user's theme preference into a newly enabled profile if it has
 * no stored preferences yet, preventing a theme flash on first switch.
 */
export function copyThemePreferenceIfMissing(
  base: SyncKeyValueStore,
  from: ProfileId,
  to: ProfileId,
): void {
  if (from === to) return
  const targetStore = createProfileScopedStore(base, to)
  if (targetStore.getString(PREFERENCES_KEY) !== undefined) return
  const sourceStore = createProfileScopedStore(base, from)
  const sourcePrefs = loadPreferences(sourceStore)
  const targetPrefs = loadPreferences(targetStore)
  savePreferences(targetStore, { ...targetPrefs, themeMode: sourcePrefs.themeMode })
}
