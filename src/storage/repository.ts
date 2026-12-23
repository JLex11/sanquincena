import { accruePastPocketYield, assertSafePocketYield } from '../domain/advanceDate'
import {
  createEmptyFinancialState,
  importBackupJson,
  parseStoredFinancialState,
} from '../domain/backup'
import { sanitizeBudgets } from '../domain/budgets'
import { todayISODate } from '../domain/format'
import { normalizePayrollProfile } from '../domain/payroll/normalize'
import { includeAllInProjection } from '../domain/projectionInclusion'
import {
  type AppPreferences,
  type FinancialState,
  SCHEMA_VERSION,
  type ThemeMode,
} from '../domain/types'
import type { SyncKeyValueStore } from './kv'

export const FINANCIAL_STATE_KEY = 'sanquincena:financial_state'
export const PREFERENCES_KEY = 'sanquincena:preferences'
export const PROFILE_NAME_KEY = 'sanquincena:profile_name'
export const RECOVERY_STATE_KEY = 'sanquincena:financial_state_recovery'

export const DEFAULT_PREFERENCES: AppPreferences = {
  themeMode: 'auto',
  defaultHorizonDays: 365,
  quickAddOverlayEnabled: false,
  experience: 'simple',
  experienceChosen: false,
  onboardingDismissed: false,
  remindersEnabled: false,
  hideAmountsInNotifications: false,
  liveActivitiesEnabled: false,
}

function isValidThemeMode(value: unknown): value is ThemeMode {
  return value === 'light' || value === 'dark' || value === 'auto'
}

function isValidHorizonDays(value: unknown): value is 90 | 365 {
  return value === 90 || value === 365
}

function normalizePreferences(raw: unknown): AppPreferences {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ...DEFAULT_PREFERENCES }
  }
  const obj = raw as Record<string, unknown>
  const themeMode = isValidThemeMode(obj.themeMode) ? obj.themeMode : DEFAULT_PREFERENCES.themeMode
  const defaultHorizonDays = isValidHorizonDays(obj.defaultHorizonDays)
    ? obj.defaultHorizonDays
    : DEFAULT_PREFERENCES.defaultHorizonDays
  const quickAddOverlayEnabled =
    typeof obj.quickAddOverlayEnabled === 'boolean'
      ? obj.quickAddOverlayEnabled
      : DEFAULT_PREFERENCES.quickAddOverlayEnabled
  const experience =
    obj.experience === 'simple' || obj.experience === 'advanced'
      ? obj.experience
      : DEFAULT_PREFERENCES.experience
  const experienceChosen =
    typeof obj.experienceChosen === 'boolean'
      ? obj.experienceChosen
      : DEFAULT_PREFERENCES.experienceChosen
  const onboardingDismissed =
    typeof obj.onboardingDismissed === 'boolean'
      ? obj.onboardingDismissed
      : DEFAULT_PREFERENCES.onboardingDismissed
  const budgets = sanitizeBudgets(obj.budgets)
  const remindersEnabled =
    typeof obj.remindersEnabled === 'boolean'
      ? obj.remindersEnabled
      : DEFAULT_PREFERENCES.remindersEnabled
  const hideAmountsInNotifications =
    typeof obj.hideAmountsInNotifications === 'boolean'
      ? obj.hideAmountsInNotifications
      : DEFAULT_PREFERENCES.hideAmountsInNotifications
  const liveActivitiesEnabled =
    typeof obj.liveActivitiesEnabled === 'boolean'
      ? obj.liveActivitiesEnabled
      : DEFAULT_PREFERENCES.liveActivitiesEnabled
  const rawClosingsSeen = obj.closingsSeen
  const closingsSeen =
    Array.isArray(rawClosingsSeen) &&
    rawClosingsSeen.every((key) => typeof key === 'string' && key.trim().length > 0)
      ? Array.from(new Set(rawClosingsSeen as string[])).slice(-12)
      : undefined
  const rawPayCycleDays = obj.payCycleDays
  const payCycleDays =
    Array.isArray(rawPayCycleDays) &&
    rawPayCycleDays.length > 0 &&
    rawPayCycleDays.length <= 4 &&
    rawPayCycleDays.every(
      (day) => typeof day === 'number' && Number.isInteger(day) && day >= 1 && day <= 31,
    )
      ? Array.from(new Set(rawPayCycleDays as number[])).sort((a, b) => a - b)
      : undefined

  return {
    themeMode,
    defaultHorizonDays,
    quickAddOverlayEnabled,
    experience,
    experienceChosen,
    onboardingDismissed,
    ...(payCycleDays !== undefined ? { payCycleDays } : {}),
    ...(closingsSeen !== undefined ? { closingsSeen } : {}),
    ...(budgets !== undefined ? { budgets } : {}),
    remindersEnabled,
    hideAmountsInNotifications,
    liveActivitiesEnabled,
  }
}

/** Structural equality for the plain JSON-shaped payroll profile. */
function jsonValuesEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true
  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) {
    return false
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
    return left.every((item, index) => jsonValuesEqual(item, right[index]))
  }
  const leftRecord = left as Record<string, unknown>
  const rightRecord = right as Record<string, unknown>
  const leftKeys = Object.keys(leftRecord)
  if (leftKeys.length !== Object.keys(rightRecord).length) return false
  return leftKeys.every(
    (key) => Object.hasOwn(rightRecord, key) && jsonValuesEqual(leftRecord[key], rightRecord[key]),
  )
}

function preserveRecoveryDocument(store: SyncKeyValueStore, raw: string): void {
  // Preserve unreadable data before a later write can replace the main key.
  if (store.getString(RECOVERY_STATE_KEY) === undefined) {
    store.set(RECOVERY_STATE_KEY, raw)
  }
}

/**
 * Schema version declared by a stored document, either as a bare state or
 * inside a `{ state }` envelope. The wrapped state wins when both declare one,
 * because it is the document the app actually reads. Undefined when the JSON
 * cannot be read or declares no numeric version.
 */
function storedSchemaVersion(raw: string): number | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return undefined
  }
  const doc = parsed as Record<string, unknown>
  const inner = doc.state
  if (typeof inner === 'object' && inner !== null && !Array.isArray(inner)) {
    const innerVersion = (inner as Record<string, unknown>).schemaVersion
    if (typeof innerVersion === 'number') return innerVersion
  }
  if (typeof doc.schemaVersion === 'number') return doc.schemaVersion
  return undefined
}

export function loadFinancialState(
  store: SyncKeyValueStore,
  fallbackTodayISO: string = todayISODate(),
): FinancialState {
  const raw = store.getString(FINANCIAL_STATE_KEY)
  if (raw === undefined || raw.trim() === '') {
    return createEmptyFinancialState(fallbackTodayISO)
  }

  // Local documents written by this app take the cheap path: JSON.parse plus
  // a shape check, without rebuilding every entity. Envelopes and documents
  // that fail the shape check use the strict import.
  const fast = parseStoredFinancialState(raw)
  if (fast !== undefined) {
    try {
      assertSafePocketYield(fast, fallbackTodayISO)
      return fast
    } catch {
      preserveRecoveryDocument(store, raw)
      return createEmptyFinancialState(fallbackTodayISO)
    }
  }

  // v3 documents migrate losslessly (goals start empty). Older versions (< 3)
  // are dropped without recovery. Future versions (> SCHEMA_VERSION) stay
  // untouched and are backed up to recovery so a downgrade never wipes data.
  const declaredVersion = storedSchemaVersion(raw)
  if (declaredVersion !== undefined && declaredVersion < 3) {
    store.remove(FINANCIAL_STATE_KEY)
    store.remove(RECOVERY_STATE_KEY)
    return createEmptyFinancialState(fallbackTodayISO)
  }
  if (declaredVersion !== undefined && declaredVersion > SCHEMA_VERSION) {
    preserveRecoveryDocument(store, raw)
    return createEmptyFinancialState(fallbackTodayISO)
  }

  const parsed = importBackupJson(raw)
  if (parsed.ok) {
    try {
      assertSafePocketYield(parsed.state, fallbackTodayISO)
      // Persist the migrated v4 document so the next launch takes the fast path.
      if (declaredVersion !== undefined && declaredVersion !== SCHEMA_VERSION) {
        saveFinancialState(store, parsed.state)
        store.remove(RECOVERY_STATE_KEY)
      }
      return parsed.state
    } catch {
      // Keep the original document available for recovery rather than save
      // an overflowed balance or abort app startup.
    }
  }
  preserveRecoveryDocument(store, raw)
  return createEmptyFinancialState(fallbackTodayISO)
}

/**
 * Applies the only two normalizations the store performs on load. Returns the
 * same object when nothing changed so callers can skip the write.
 */
export function normalizeLoadedFinancialState(
  state: FinancialState,
  todayISO: string,
): { state: FinancialState; changed: boolean } {
  const accrued = accruePastPocketYield(state, todayISO)
  const included = includeAllInProjection(accrued)
  if (included.payroll === undefined) {
    return { state: included, changed: included !== state }
  }
  const normalizedPayroll = normalizePayrollProfile(included.payroll, todayISO)
  if (normalizedPayroll === undefined) {
    const { payroll: _discarded, ...rest } = included
    return { state: rest, changed: true }
  }
  const payrollChanged = !jsonValuesEqual(normalizedPayroll, included.payroll)
  if (!payrollChanged) {
    return { state: included, changed: included !== state }
  }
  return { state: { ...included, payroll: normalizedPayroll }, changed: true }
}

export function saveFinancialState(store: SyncKeyValueStore, state: FinancialState): void {
  const raw = JSON.stringify(state, (_key, value: unknown) => {
    if (
      typeof value === 'number' &&
      (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)
    ) {
      throw new RangeError('El estado contiene un valor numérico fuera del rango seguro.')
    }
    return value
  })
  store.set(FINANCIAL_STATE_KEY, raw)
}

export function loadPreferences(store: SyncKeyValueStore): AppPreferences {
  const raw = store.getString(PREFERENCES_KEY)
  if (raw === undefined || raw.trim() === '') {
    return { ...DEFAULT_PREFERENCES }
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    return normalizePreferences(parsed)
  } catch {
    return { ...DEFAULT_PREFERENCES }
  }
}

export function savePreferences(store: SyncKeyValueStore, prefs: AppPreferences): void {
  const normalized = normalizePreferences(prefs)
  store.set(PREFERENCES_KEY, JSON.stringify(normalized))
}

export function loadProfileName(store: SyncKeyValueStore): string {
  const raw = store.getString(PROFILE_NAME_KEY)
  return typeof raw === 'string' ? raw.trim().slice(0, 48) : ''
}

export function saveProfileName(store: SyncKeyValueStore, name: string): string {
  const normalized = name.trim().slice(0, 48)
  if (normalized === '') {
    store.remove(PROFILE_NAME_KEY)
  } else {
    store.set(PROFILE_NAME_KEY, normalized)
  }
  return normalized
}

export function resetRepository(
  store: SyncKeyValueStore,
  todayISO: string = todayISODate(),
): FinancialState {
  store.clearAll()
  return createEmptyFinancialState(todayISO)
}
