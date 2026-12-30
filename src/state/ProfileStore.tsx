import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  activateOnlyProfile as activateOnlyProfileModel,
  DEFAULT_PROFILE_REGISTRY,
  enableProfile,
  type ProfileId,
  type ProfileRegistry,
  profileDefaultLabel,
  switchProfile as switchProfileModel,
} from '../domain/profiles'
import { createMMKVStore, type SyncKeyValueStore } from '../storage/kv'
import {
  copyThemePreferenceIfMissing,
  createProfileScopedStore,
  loadProfileRegistry,
  saveProfileRegistry,
} from '../storage/profileRepository'
import { loadProfileName } from '../storage/repository'
import { setActiveChatProfile } from './chatHistory'
import { clearSheetDrafts } from './sheetDrafts'

const DEFAULT_MMKV_STORE_ID = 'sanquincena.main'

export interface ProfileRegistryView {
  activeProfile: ProfileId
  enabledProfiles: ProfileId[]
  isBusiness: boolean
  hasBothProfiles: boolean
}

export interface ProfileActions {
  switchProfile: (id: ProfileId) => void
  enableAndSwitchProfile: (id: ProfileId) => void
  activateOnlyProfile: (id: ProfileId) => void
  reloadProfileRegistry: () => void
}

interface ProfileStoreContextValue extends ProfileRegistryView, ProfileActions {
  baseStore: SyncKeyValueStore
}

const ProfileStoreContext = createContext<ProfileStoreContextValue | null>(null)

function registriesEqual(a: ProfileRegistry, b: ProfileRegistry): boolean {
  if (a.activeProfile !== b.activeProfile) return false
  if (a.enabledProfiles.length !== b.enabledProfiles.length) return false
  return a.enabledProfiles.every((id, idx) => id === b.enabledProfiles[idx])
}

export interface ProfileStoreProviderProps {
  children: ReactNode
  store?: SyncKeyValueStore
}

export function ProfileStoreProvider({ children, store: propStore }: ProfileStoreProviderProps) {
  const storeRef = useRef<SyncKeyValueStore | null>(null)
  if (storeRef.current === null) {
    storeRef.current = propStore ?? createMMKVStore(DEFAULT_MMKV_STORE_ID)
  }
  const baseStore = storeRef.current

  const [registry, setRegistry] = useState<ProfileRegistry>(() => {
    const initial = loadProfileRegistry(baseStore)
    setActiveChatProfile(initial.activeProfile)
    return initial
  })
  const registryRef = useRef(registry)
  registryRef.current = registry

  const commit = useCallback(
    (next: ProfileRegistry, copyThemeFrom?: ProfileId) => {
      if (copyThemeFrom && copyThemeFrom !== next.activeProfile) {
        copyThemePreferenceIfMissing(baseStore, copyThemeFrom, next.activeProfile)
      }
      if (registryRef.current.activeProfile !== next.activeProfile) {
        clearSheetDrafts()
      }
      saveProfileRegistry(baseStore, next)
      setActiveChatProfile(next.activeProfile)
      if (!registriesEqual(registryRef.current, next)) {
        registryRef.current = next
        setRegistry(next)
      }
    },
    [baseStore],
  )

  const switchProfile = useCallback(
    (id: ProfileId) => {
      const prev = registryRef.current
      commit(switchProfileModel(prev, id), prev.activeProfile)
    },
    [commit],
  )

  const enableAndSwitchProfile = useCallback(
    (id: ProfileId) => {
      const prev = registryRef.current
      commit(enableProfile(prev, id, true), prev.activeProfile)
    },
    [commit],
  )

  const activateOnlyProfile = useCallback(
    (id: ProfileId) => {
      const prev = registryRef.current
      commit(activateOnlyProfileModel(id), prev.activeProfile)
    },
    [commit],
  )

  const reloadProfileRegistry = useCallback(() => {
    const next = loadProfileRegistry(baseStore)
    setActiveChatProfile(next.activeProfile)
    if (!registriesEqual(registryRef.current, next)) {
      registryRef.current = next
      setRegistry(next)
    }
  }, [baseStore])

  const value = useMemo<ProfileStoreContextValue>(
    () => ({
      activeProfile: registry.activeProfile,
      enabledProfiles: registry.enabledProfiles,
      isBusiness: registry.activeProfile === 'business',
      hasBothProfiles:
        registry.enabledProfiles.includes('personal') &&
        registry.enabledProfiles.includes('business'),
      switchProfile,
      enableAndSwitchProfile,
      activateOnlyProfile,
      reloadProfileRegistry,
      baseStore,
    }),
    [
      registry,
      switchProfile,
      enableAndSwitchProfile,
      activateOnlyProfile,
      reloadProfileRegistry,
      baseStore,
    ],
  )

  return <ProfileStoreContext.Provider value={value}>{children}</ProfileStoreContext.Provider>
}

export function useProfileRegistry(): ProfileRegistryView {
  const ctx = useContext(ProfileStoreContext)
  if (!ctx) {
    return {
      activeProfile: DEFAULT_PROFILE_REGISTRY.activeProfile,
      enabledProfiles: [...DEFAULT_PROFILE_REGISTRY.enabledProfiles],
      isBusiness: false,
      hasBothProfiles: false,
    }
  }
  return {
    activeProfile: ctx.activeProfile,
    enabledProfiles: ctx.enabledProfiles,
    isBusiness: ctx.isBusiness,
    hasBothProfiles: ctx.hasBothProfiles,
  }
}

export function useActiveProfileId(): ProfileId {
  const ctx = useContext(ProfileStoreContext)
  return ctx?.activeProfile ?? 'personal'
}

export function useProfileBaseStore(): SyncKeyValueStore | undefined {
  return useContext(ProfileStoreContext)?.baseStore
}

export function useProfileActions(): ProfileActions {
  const ctx = useContext(ProfileStoreContext)
  if (!ctx) {
    const noop = () => {}
    return {
      switchProfile: noop,
      enableAndSwitchProfile: noop,
      activateOnlyProfile: noop,
      reloadProfileRegistry: noop,
    }
  }
  return {
    switchProfile: ctx.switchProfile,
    enableAndSwitchProfile: ctx.enableAndSwitchProfile,
    activateOnlyProfile: ctx.activateOnlyProfile,
    reloadProfileRegistry: ctx.reloadProfileRegistry,
  }
}

let profileLabelVersion = 0
const profileLabelListeners = new Set<() => void>()

function subscribeProfileLabels(listener: () => void) {
  profileLabelListeners.add(listener)
  return () => profileLabelListeners.delete(listener)
}

export function notifyProfileNameChanged(): void {
  profileLabelVersion += 1
  for (const listener of profileLabelListeners) listener()
}

export function useProfileLabel(id: ProfileId): string {
  const ctx = useContext(ProfileStoreContext)
  const version = useSyncExternalStore(subscribeProfileLabels, () => profileLabelVersion)
  return useMemo(() => {
    if (!ctx || version < 0) return profileDefaultLabel(id)
    const stored = loadProfileName(createProfileScopedStore(ctx.baseStore, id)).trim()
    return stored.length > 0 ? stored : profileDefaultLabel(id)
  }, [ctx, id, version])
}

let pendingPostSwitchRoute: 'BandejaSheet' | undefined

export function setPendingPostSwitchRoute(route: 'BandejaSheet'): void {
  pendingPostSwitchRoute = route
}

export function consumePendingPostSwitchRoute(): 'BandejaSheet' | undefined {
  const next = pendingPostSwitchRoute
  pendingPostSwitchRoute = undefined
  return next
}

export type PendingProfileReminder =
  | { targetProfile: ProfileId; kind: 'link'; link: string }
  | { targetProfile: ProfileId; kind: 'action'; raw: string }

let pendingProfileReminder: PendingProfileReminder | undefined

export function setPendingProfileReminder(item: PendingProfileReminder): void {
  pendingProfileReminder = item
}

export function consumePendingProfileReminder(
  activeProfile: ProfileId,
): PendingProfileReminder | undefined {
  if (!pendingProfileReminder || pendingProfileReminder.targetProfile !== activeProfile) {
    return undefined
  }
  const next = pendingProfileReminder
  pendingProfileReminder = undefined
  return next
}
