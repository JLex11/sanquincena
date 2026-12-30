import { describe, expect, it } from 'bun:test'
import { createMemoryStore } from '../kv'
import {
  copyThemePreferenceIfMissing,
  createProfileScopedStore,
  loadProfileRegistry,
  PROFILES_REGISTRY_KEY,
  saveProfileRegistry,
  scopeProfileKey,
} from '../profileRepository'
import {
  FINANCIAL_STATE_KEY,
  loadPreferences,
  PREFERENCES_KEY,
  PROFILE_NAME_KEY,
  RECOVERY_STATE_KEY,
  savePreferences,
} from '../repository'
import { SCENARIOS_KEY } from '../scenarioRepository'

describe('profileRepository', () => {
  it('keeps legacy unprefixed keys for personal and namespaces business keys', () => {
    expect(scopeProfileKey('personal', FINANCIAL_STATE_KEY)).toBe(FINANCIAL_STATE_KEY)
    expect(scopeProfileKey('business', FINANCIAL_STATE_KEY)).toBe(
      'sanquincena:business:financial_state',
    )
    expect(scopeProfileKey('business', 'custom_key')).toBe('sanquincena:business:custom_key')
  })

  it('loads default registry and round-trips saved registry', () => {
    const base = createMemoryStore()
    expect(loadProfileRegistry(base)).toEqual({
      activeProfile: 'personal',
      enabledProfiles: ['personal'],
    })

    saveProfileRegistry(base, {
      activeProfile: 'business',
      enabledProfiles: ['personal', 'business'],
    })
    expect(loadProfileRegistry(base)).toEqual({
      activeProfile: 'business',
      enabledProfiles: ['personal', 'business'],
    })
  })

  it('falls back to default registry on invalid JSON', () => {
    const base = createMemoryStore({ [PROFILES_REGISTRY_KEY]: '{broken' })
    expect(loadProfileRegistry(base)).toEqual({
      activeProfile: 'personal',
      enabledProfiles: ['personal'],
    })
  })

  it('isolates reads, writes, removes, and clearAll between profiles', () => {
    const base = createMemoryStore()
    saveProfileRegistry(base, {
      activeProfile: 'personal',
      enabledProfiles: ['personal', 'business'],
    })

    const personal = createProfileScopedStore(base, 'personal')
    const business = createProfileScopedStore(base, 'business')

    personal.set(FINANCIAL_STATE_KEY, '{"owner":"personal"}')
    personal.set(PROFILE_NAME_KEY, 'Ana')
    personal.set(SCENARIOS_KEY, '{"s":"p"}')

    business.set(FINANCIAL_STATE_KEY, '{"owner":"business"}')
    business.set(PROFILE_NAME_KEY, 'Panadería')
    business.set(RECOVERY_STATE_KEY, '{"r":"b"}')

    expect(personal.getString(FINANCIAL_STATE_KEY)).toBe('{"owner":"personal"}')
    expect(business.getString(FINANCIAL_STATE_KEY)).toBe('{"owner":"business"}')
    expect(base.getString(FINANCIAL_STATE_KEY)).toBe('{"owner":"personal"}')
    expect(base.getString('sanquincena:business:financial_state')).toBe('{"owner":"business"}')

    // Clearing business must not touch personal or registry.
    business.clearAll()
    expect(business.getString(FINANCIAL_STATE_KEY)).toBeUndefined()
    expect(business.getString(PROFILE_NAME_KEY)).toBeUndefined()
    expect(business.getString(RECOVERY_STATE_KEY)).toBeUndefined()
    expect(personal.getString(FINANCIAL_STATE_KEY)).toBe('{"owner":"personal"}')
    expect(personal.getString(PROFILE_NAME_KEY)).toBe('Ana')
    expect(personal.getString(SCENARIOS_KEY)).toBe('{"s":"p"}')
    expect(loadProfileRegistry(base)).toEqual({
      activeProfile: 'personal',
      enabledProfiles: ['personal', 'business'],
    })

    // Clearing personal must not touch business or registry.
    business.set(FINANCIAL_STATE_KEY, '{"owner":"business2"}')
    personal.clearAll()
    expect(personal.getString(FINANCIAL_STATE_KEY)).toBeUndefined()
    expect(personal.getString(PROFILE_NAME_KEY)).toBeUndefined()
    expect(personal.getString(SCENARIOS_KEY)).toBeUndefined()
    expect(business.getString(FINANCIAL_STATE_KEY)).toBe('{"owner":"business2"}')
    expect(loadProfileRegistry(base)).toEqual({
      activeProfile: 'personal',
      enabledProfiles: ['personal', 'business'],
    })
  })

  it('respects custom knownKeys on clearAll', () => {
    const base = createMemoryStore()
    const customKey = 'sanquincena:chat_history'
    const personal = createProfileScopedStore(base, 'personal', [customKey])
    const business = createProfileScopedStore(base, 'business', [customKey])

    personal.set(customKey, 'p-chat')
    business.set(customKey, 'b-chat')
    personal.set(FINANCIAL_STATE_KEY, 'keep-me')

    personal.clearAll()
    expect(personal.getString(customKey)).toBeUndefined()
    expect(personal.getString(FINANCIAL_STATE_KEY)).toBe('keep-me')
    expect(business.getString(customKey)).toBe('b-chat')
  })

  it('copies theme preference when missing without overwriting existing target preferences', () => {
    const base = createMemoryStore()
    const personal = createProfileScopedStore(base, 'personal')
    const business = createProfileScopedStore(base, 'business')

    savePreferences(personal, { ...loadPreferences(personal), themeMode: 'dark' })
    copyThemePreferenceIfMissing(base, 'personal', 'business')

    expect(loadPreferences(business).themeMode).toBe('dark')
    expect(business.getString(PREFERENCES_KEY)).toBeDefined()

    // Does not overwrite if already set.
    savePreferences(business, { ...loadPreferences(business), themeMode: 'light' })
    copyThemePreferenceIfMissing(base, 'personal', 'business')
    expect(loadPreferences(business).themeMode).toBe('light')
  })
})
