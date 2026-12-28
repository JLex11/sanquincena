import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  type CloudAssistantClient,
  type CloudAssistantModel,
  type CloudInferResult,
  type CloudPromptContext,
  type CloudTestResult,
  createGeminiClient,
  DEFAULT_CLOUD_ASSISTANT_MODEL,
  type LearnedPattern,
  type PersonalAlias,
  removeLearnedPattern,
  removePersonalAlias,
  touchLearnedPattern as touchLearnedPatternRecord,
  upsertLearnedPattern,
  upsertPersonalAlias,
} from '../domain/cloudAssistant'
import {
  CLOUD_ASSISTANT_MMKV_ID,
  type CloudAssistantSettings,
  clearCloudAssistantSettings,
  createDefaultCloudAssistantSettings,
  loadCloudAssistantSettings,
  maskApiKey,
  normalizeCloudAssistantSettings,
  saveCloudAssistantSettings,
} from '../storage/cloudAssistantRepository'
import { createMemoryStore, createMMKVStore, type SyncKeyValueStore } from '../storage/kv'
import {
  clearLearnedPatterns as clearLearnedPatternsStorage,
  clearPersonalAliases as clearPersonalAliasesStorage,
  loadLearnedPatterns,
  loadPersonalAliases,
  saveLearnedPatterns,
  savePersonalAliases,
} from '../storage/learnedPatternsRepository'

export interface CloudAssistantContextValue {
  enabled: boolean
  provider: 'gemini'
  model: CloudAssistantModel
  hasApiKey: boolean
  maskedApiKey: string
  setEnabled: (enabled: boolean) => void
  setModel: (model: CloudAssistantModel) => void
  saveApiKey: (apiKey: string, options?: { enable?: boolean }) => void
  clearApiKey: () => void
  testConnection: (apiKeyOverride?: string) => Promise<CloudTestResult>
  inferChat: (context: CloudPromptContext, signal?: AbortSignal) => Promise<CloudInferResult>
  learnedPatterns: readonly LearnedPattern[]
  learnPattern: (pattern: LearnedPattern) => void
  touchLearnedPattern: (id: string) => void
  forgetLearnedPattern: (id: string) => void
  clearLearnedPatterns: () => void
  personalAliases: readonly PersonalAlias[]
  learnAlias: (alias: PersonalAlias) => void
  forgetPersonalAlias: (id: string) => void
  clearPersonalAliases: () => void
  resetSettings: () => void
}

const DISABLED_RESULT: CloudInferResult = {
  ok: false,
  code: 'invalid_key',
  message: 'El asistente con Gemini no está configurado.',
}

const DISABLED_TEST_RESULT: CloudTestResult = {
  ok: false,
  code: 'invalid_key',
  message: 'Agrega una clave de Gemini antes de probar la conexión.',
}

/**
 * Safe default returned when a component or isolated unit test renders outside
 * `CloudAssistantProvider`, avoiding boilerplate updates in unrelated tests.
 */
const DEFAULT_CONTEXT_VALUE: CloudAssistantContextValue = {
  enabled: false,
  provider: 'gemini',
  model: DEFAULT_CLOUD_ASSISTANT_MODEL,
  hasApiKey: false,
  maskedApiKey: '',
  setEnabled: () => {},
  setModel: () => {},
  saveApiKey: () => {},
  clearApiKey: () => {},
  testConnection: async () => DISABLED_TEST_RESULT,
  inferChat: async () => DISABLED_RESULT,
  learnedPatterns: [],
  learnPattern: () => {},
  touchLearnedPattern: () => {},
  forgetLearnedPattern: () => {},
  clearLearnedPatterns: () => {},
  personalAliases: [],
  learnAlias: () => {},
  forgetPersonalAlias: () => {},
  clearPersonalAliases: () => {},
  resetSettings: () => {},
}

const CloudAssistantContext = createContext<CloudAssistantContextValue | null>(null)

export interface CloudAssistantProviderProps {
  children: ReactNode
  store?: SyncKeyValueStore
  client?: CloudAssistantClient
}

export function CloudAssistantProvider({
  children,
  store: propStore,
  client: propClient,
}: CloudAssistantProviderProps) {
  const storeRef = useRef<SyncKeyValueStore | null>(null)
  if (storeRef.current === null) {
    if (propStore !== undefined) {
      storeRef.current = propStore
    } else {
      try {
        storeRef.current = createMMKVStore(CLOUD_ASSISTANT_MMKV_ID)
      } catch {
        storeRef.current = createMemoryStore()
      }
    }
  }

  const clientRef = useRef<CloudAssistantClient | null>(null)
  if (clientRef.current === null) {
    clientRef.current = propClient ?? createGeminiClient()
  }

  const [settings, setSettings] = useState<CloudAssistantSettings>(() =>
    loadCloudAssistantSettings(storeRef.current!),
  )
  const settingsRef = useRef<CloudAssistantSettings>(settings)
  settingsRef.current = settings

  const [learnedPatterns, setLearnedPatterns] = useState<LearnedPattern[]>(() =>
    loadLearnedPatterns(storeRef.current!),
  )
  const learnedPatternsRef = useRef<LearnedPattern[]>(learnedPatterns)
  learnedPatternsRef.current = learnedPatterns

  const persistPatterns = useCallback((next: LearnedPattern[]) => {
    const saved = saveLearnedPatterns(storeRef.current!, next)
    learnedPatternsRef.current = saved
    setLearnedPatterns(saved)
  }, [])

  const learnPattern = useCallback(
    (pattern: LearnedPattern) => {
      persistPatterns(upsertLearnedPattern(learnedPatternsRef.current, pattern))
    },
    [persistPatterns],
  )

  const touchLearnedPattern = useCallback(
    (id: string) => {
      const next = touchLearnedPatternRecord(learnedPatternsRef.current, id)
      persistPatterns(next)
    },
    [persistPatterns],
  )

  const forgetLearnedPattern = useCallback(
    (id: string) => {
      const next = removeLearnedPattern(learnedPatternsRef.current, id)
      if (next.length !== learnedPatternsRef.current.length) persistPatterns(next)
    },
    [persistPatterns],
  )

  const clearLearnedPatterns = useCallback(() => {
    clearLearnedPatternsStorage(storeRef.current!)
    learnedPatternsRef.current = []
    setLearnedPatterns([])
  }, [])

  const [personalAliases, setPersonalAliases] = useState<PersonalAlias[]>(() =>
    loadPersonalAliases(storeRef.current!),
  )
  const personalAliasesRef = useRef<PersonalAlias[]>(personalAliases)
  personalAliasesRef.current = personalAliases

  const persistAliases = useCallback((next: PersonalAlias[]) => {
    const saved = savePersonalAliases(storeRef.current!, next)
    personalAliasesRef.current = saved
    setPersonalAliases(saved)
  }, [])

  const learnAlias = useCallback(
    (alias: PersonalAlias) => {
      persistAliases(upsertPersonalAlias(personalAliasesRef.current, alias))
    },
    [persistAliases],
  )

  const forgetPersonalAlias = useCallback(
    (id: string) => {
      const next = removePersonalAlias(personalAliasesRef.current, id)
      if (next.length !== personalAliasesRef.current.length) persistAliases(next)
    },
    [persistAliases],
  )

  const clearPersonalAliases = useCallback(() => {
    clearPersonalAliasesStorage(storeRef.current!)
    personalAliasesRef.current = []
    setPersonalAliases([])
  }, [])

  const persist = useCallback((next: CloudAssistantSettings) => {
    const saved = saveCloudAssistantSettings(storeRef.current!, next)
    settingsRef.current = saved
    setSettings(saved)
  }, [])

  const setEnabled = useCallback(
    (enabled: boolean) => {
      const normalized = normalizeCloudAssistantSettings({ ...settingsRef.current, enabled })
      persist(normalized)
    },
    [persist],
  )

  const setModel = useCallback(
    (model: CloudAssistantModel) => {
      persist({ ...settingsRef.current, model })
    },
    [persist],
  )

  const saveApiKey = useCallback(
    (apiKey: string, options?: { enable?: boolean }) => {
      const trimmed = apiKey.trim()
      const current = settingsRef.current
      persist({
        ...current,
        apiKey: trimmed,
        enabled: trimmed === '' ? false : (options?.enable ?? current.enabled),
      })
    },
    [persist],
  )

  const clearApiKey = useCallback(() => {
    persist({
      ...settingsRef.current,
      apiKey: '',
      enabled: false,
    })
  }, [persist])

  const resetSettings = useCallback(() => {
    clearCloudAssistantSettings(storeRef.current!)
    clearLearnedPatternsStorage(storeRef.current!)
    clearPersonalAliasesStorage(storeRef.current!)
    const defaults = createDefaultCloudAssistantSettings()
    settingsRef.current = defaults
    setSettings(defaults)
    learnedPatternsRef.current = []
    setLearnedPatterns([])
    personalAliasesRef.current = []
    setPersonalAliases([])
  }, [])

  const testConnection = useCallback(async (apiKeyOverride?: string): Promise<CloudTestResult> => {
    const current = settingsRef.current
    const apiKey = (apiKeyOverride ?? current.apiKey).trim()
    if (apiKey === '') return DISABLED_TEST_RESULT
    return clientRef.current!.testConnection({
      apiKey,
      model: current.model,
    })
  }, [])

  const inferChat = useCallback(
    async (context: CloudPromptContext, signal?: AbortSignal): Promise<CloudInferResult> => {
      const current = settingsRef.current
      if (!current.enabled || current.apiKey.trim() === '') return DISABLED_RESULT
      return clientRef.current!.inferChat({
        apiKey: current.apiKey,
        model: current.model,
        context,
        signal,
      })
    },
    [],
  )

  const value = useMemo<CloudAssistantContextValue>(
    () => ({
      enabled: settings.enabled && settings.apiKey.trim().length > 0,
      provider: settings.provider,
      model: settings.model,
      hasApiKey: settings.apiKey.trim().length > 0,
      maskedApiKey: maskApiKey(settings.apiKey),
      setEnabled,
      setModel,
      saveApiKey,
      clearApiKey,
      testConnection,
      inferChat,
      learnedPatterns,
      learnPattern,
      touchLearnedPattern,
      forgetLearnedPattern,
      clearLearnedPatterns,
      personalAliases,
      learnAlias,
      forgetPersonalAlias,
      clearPersonalAliases,
      resetSettings,
    }),
    [
      settings.enabled,
      settings.provider,
      settings.model,
      settings.apiKey,
      setEnabled,
      setModel,
      saveApiKey,
      clearApiKey,
      testConnection,
      inferChat,
      learnedPatterns,
      learnPattern,
      touchLearnedPattern,
      forgetLearnedPattern,
      clearLearnedPatterns,
      personalAliases,
      learnAlias,
      forgetPersonalAlias,
      clearPersonalAliases,
      resetSettings,
    ],
  )

  return <CloudAssistantContext.Provider value={value}>{children}</CloudAssistantContext.Provider>
}

export function useCloudAssistant(): CloudAssistantContextValue {
  return useContext(CloudAssistantContext) ?? DEFAULT_CONTEXT_VALUE
}
