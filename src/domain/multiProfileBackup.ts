import { exportBackupJson, importBackupJson } from './backup'
import { isProfileId, type ProfileId, profileDefaultLabel } from './profiles'
import type { AppPreferences, BackupExtras, FinancialState, ImportBackupResult } from './types'

export const MULTI_PROFILE_BACKUP_KIND = 'sanquincena_multi_profile_backup' as const
export const MULTI_PROFILE_BACKUP_VERSION = 1 as const

export interface MultiProfileExportEntry {
  state: FinancialState
  preferences?: AppPreferences
  extras?: BackupExtras
}

export interface ExportMultiProfileBackupInput {
  activeProfile: ProfileId
  profiles: Partial<Record<ProfileId, MultiProfileExportEntry>>
}

export interface ParsedMultiProfileEntry {
  rawJson: string
  parsed: Extract<ImportBackupResult, { ok: true }>
}

export type ImportMultiProfileBackupResult =
  | {
      ok: true
      activeProfile: ProfileId
      profileIds: ProfileId[]
      profiles: Partial<Record<ProfileId, ParsedMultiProfileEntry>>
    }
  | { ok: false; error: string }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isMultiProfileBackupJson(rawJson: string): boolean {
  if (typeof rawJson !== 'string' || rawJson.trim() === '') return false
  try {
    const parsed: unknown = JSON.parse(rawJson)
    return isPlainObject(parsed) && parsed.kind === MULTI_PROFILE_BACKUP_KIND
  } catch {
    return false
  }
}

export function exportMultiProfileBackupJson(input: ExportMultiProfileBackupInput): string {
  const exportedProfiles: Partial<Record<ProfileId, unknown>> = {}
  const order: ProfileId[] = ['personal', 'business']
  for (const id of order) {
    const entry = input.profiles[id]
    if (!entry) continue
    exportedProfiles[id] = JSON.parse(
      exportBackupJson(entry.state, entry.preferences, entry.extras),
    )
  }
  return JSON.stringify({
    kind: MULTI_PROFILE_BACKUP_KIND,
    bundleVersion: MULTI_PROFILE_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    activeProfile: input.activeProfile,
    profiles: exportedProfiles,
  })
}

export function importMultiProfileBackupJson(rawJson: string): ImportMultiProfileBackupResult {
  if (typeof rawJson !== 'string' || rawJson.trim() === '') {
    return {
      ok: false,
      error: 'El archivo de respaldo está vacío o no contiene texto JSON válido.',
    }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  } catch {
    return {
      ok: false,
      error:
        'El respaldo no tiene formato JSON válido. Verifica el contenido e inténtalo de nuevo.',
    }
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: 'El respaldo debe ser un objeto JSON válido.' }
  }
  if (parsed.kind !== MULTI_PROFILE_BACKUP_KIND) {
    return { ok: false, error: 'El archivo no es un respaldo multi-perfil válido.' }
  }
  if (parsed.bundleVersion !== MULTI_PROFILE_BACKUP_VERSION) {
    return {
      ok: false,
      error: 'La versión de este respaldo multi-perfil no es compatible.',
    }
  }
  if (!isProfileId(parsed.activeProfile)) {
    return { ok: false, error: 'El perfil activo del respaldo no es válido.' }
  }
  if (!isPlainObject(parsed.profiles)) {
    return { ok: false, error: 'El respaldo no contiene perfiles válidos.' }
  }

  const keys = Object.keys(parsed.profiles)
  if (keys.length === 0) {
    return { ok: false, error: 'El respaldo multi-perfil no contiene ningún perfil.' }
  }

  const profiles: Partial<Record<ProfileId, ParsedMultiProfileEntry>> = {}
  const profileIds: ProfileId[] = []
  for (const key of keys) {
    if (!isProfileId(key)) {
      return { ok: false, error: `El respaldo contiene un perfil desconocido: "${key}".` }
    }
    const entryRaw = JSON.stringify(parsed.profiles[key])
    const result = importBackupJson(entryRaw)
    if (!result.ok) {
      return {
        ok: false,
        error: `Perfil ${profileDefaultLabel(key)}: ${result.error}`,
      }
    }
    profiles[key] = { rawJson: entryRaw, parsed: result }
    profileIds.push(key)
  }

  return {
    ok: true,
    activeProfile: profiles[parsed.activeProfile] ? parsed.activeProfile : profileIds[0]!,
    profileIds,
    profiles,
  }
}
