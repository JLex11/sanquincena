export type ProfileId = 'personal' | 'business'

export interface ProfileRegistry {
  activeProfile: ProfileId
  enabledProfiles: ProfileId[]
}

export const DEFAULT_PROFILE_REGISTRY: ProfileRegistry = {
  activeProfile: 'personal',
  enabledProfiles: ['personal'],
}

export function isProfileId(value: unknown): value is ProfileId {
  return value === 'personal' || value === 'business'
}

export function normalizeProfileRegistry(raw: unknown): ProfileRegistry {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {
      activeProfile: DEFAULT_PROFILE_REGISTRY.activeProfile,
      enabledProfiles: [...DEFAULT_PROFILE_REGISTRY.enabledProfiles],
    }
  }
  const obj = raw as Record<string, unknown>
  const enabled: ProfileId[] = []
  if (Array.isArray(obj.enabledProfiles)) {
    for (const item of obj.enabledProfiles) {
      if (isProfileId(item) && !enabled.includes(item)) {
        enabled.push(item)
      }
    }
  }
  const active = isProfileId(obj.activeProfile) ? obj.activeProfile : undefined
  if (enabled.length === 0) {
    if (active) {
      return { activeProfile: active, enabledProfiles: [active] }
    }
    return {
      activeProfile: DEFAULT_PROFILE_REGISTRY.activeProfile,
      enabledProfiles: [...DEFAULT_PROFILE_REGISTRY.enabledProfiles],
    }
  }
  const activeProfile = active && enabled.includes(active) ? active : enabled[0]!
  return { activeProfile, enabledProfiles: enabled }
}

export function enableProfile(
  registry: ProfileRegistry,
  id: ProfileId,
  activate = true,
): ProfileRegistry {
  const enabledProfiles = registry.enabledProfiles.includes(id)
    ? [...registry.enabledProfiles]
    : [...registry.enabledProfiles, id]
  return {
    activeProfile: activate ? id : registry.activeProfile,
    enabledProfiles,
  }
}

/** Used during initial onboarding when the user switches before finishing setup. */
export function activateOnlyProfile(id: ProfileId): ProfileRegistry {
  return {
    activeProfile: id,
    enabledProfiles: [id],
  }
}

export function switchProfile(registry: ProfileRegistry, id: ProfileId): ProfileRegistry {
  return enableProfile(registry, id, true)
}

export function otherProfile(id: ProfileId): ProfileId {
  return id === 'personal' ? 'business' : 'personal'
}

export function profileDefaultLabel(id: ProfileId): string {
  return id === 'business' ? 'Mi negocio' : 'Personal'
}
