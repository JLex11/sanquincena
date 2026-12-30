import { describe, expect, it } from 'bun:test'
import {
  activateOnlyProfile,
  DEFAULT_PROFILE_REGISTRY,
  enableProfile,
  isProfileId,
  normalizeProfileRegistry,
  otherProfile,
  profileDefaultLabel,
  switchProfile,
} from '../profiles'

describe('profiles domain', () => {
  it('validates profile ids', () => {
    expect(isProfileId('personal')).toBe(true)
    expect(isProfileId('business')).toBe(true)
    expect(isProfileId('other')).toBe(false)
    expect(isProfileId(null)).toBe(false)
    expect(isProfileId(undefined)).toBe(false)
  })

  it('normalizes missing or corrupted registries to default', () => {
    expect(normalizeProfileRegistry(null)).toEqual(DEFAULT_PROFILE_REGISTRY)
    expect(normalizeProfileRegistry(undefined)).toEqual(DEFAULT_PROFILE_REGISTRY)
    expect(normalizeProfileRegistry('bad')).toEqual(DEFAULT_PROFILE_REGISTRY)
    expect(normalizeProfileRegistry([])).toEqual(DEFAULT_PROFILE_REGISTRY)
    expect(normalizeProfileRegistry({ enabledProfiles: ['invalid'] })).toEqual(
      DEFAULT_PROFILE_REGISTRY,
    )
  })

  it('deduplicates enabled profiles and ensures activeProfile is enabled', () => {
    expect(
      normalizeProfileRegistry({
        activeProfile: 'business',
        enabledProfiles: ['personal', 'business', 'personal', 'other'],
      }),
    ).toEqual({
      activeProfile: 'business',
      enabledProfiles: ['personal', 'business'],
    })

    expect(
      normalizeProfileRegistry({
        activeProfile: 'business',
        enabledProfiles: ['personal'],
      }),
    ).toEqual({
      activeProfile: 'personal',
      enabledProfiles: ['personal'],
    })

    expect(
      normalizeProfileRegistry({
        activeProfile: 'business',
        enabledProfiles: [],
      }),
    ).toEqual({
      activeProfile: 'business',
      enabledProfiles: ['business'],
    })
  })

  it('enables, activates only, and switches profiles', () => {
    const withBusiness = enableProfile(DEFAULT_PROFILE_REGISTRY, 'business', false)
    expect(withBusiness).toEqual({
      activeProfile: 'personal',
      enabledProfiles: ['personal', 'business'],
    })

    const switched = switchProfile(DEFAULT_PROFILE_REGISTRY, 'business')
    expect(switched).toEqual({
      activeProfile: 'business',
      enabledProfiles: ['personal', 'business'],
    })

    expect(switchProfile(switched, 'personal')).toEqual({
      activeProfile: 'personal',
      enabledProfiles: ['personal', 'business'],
    })

    expect(activateOnlyProfile('business')).toEqual({
      activeProfile: 'business',
      enabledProfiles: ['business'],
    })
  })

  it('returns opposite profile and default labels', () => {
    expect(otherProfile('personal')).toBe('business')
    expect(otherProfile('business')).toBe('personal')
    expect(profileDefaultLabel('personal')).toBe('Personal')
    expect(profileDefaultLabel('business')).toBe('Mi negocio')
  })
})
