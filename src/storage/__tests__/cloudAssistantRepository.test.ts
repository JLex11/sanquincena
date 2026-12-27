import { describe, expect, test } from 'bun:test'
import {
  clearCloudAssistantSettings,
  createDefaultCloudAssistantSettings,
  loadCloudAssistantSettings,
  maskApiKey,
  normalizeCloudAssistantSettings,
  saveCloudAssistantSettings,
} from '../cloudAssistantRepository'
import { createMemoryStore } from '../kv'

describe('cloudAssistantRepository', () => {
  test('returns disabled defaults when empty', () => {
    const store = createMemoryStore()
    expect(loadCloudAssistantSettings(store)).toEqual(createDefaultCloudAssistantSettings())
  })

  test('saves, loads, normalizes, and clears settings in isolated store', () => {
    const store = createMemoryStore()
    const saved = saveCloudAssistantSettings(store, {
      enabled: true,
      provider: 'gemini',
      model: 'gemini-3.5-flash',
      apiKey: '  AIza1234567890ABCD  ',
    })

    expect(saved.apiKey).toBe('AIza1234567890ABCD')
    expect(saved.enabled).toBe(true)
    expect(loadCloudAssistantSettings(store)).toEqual(saved)

    clearCloudAssistantSettings(store)
    expect(loadCloudAssistantSettings(store)).toEqual(createDefaultCloudAssistantSettings())
  })

  test('never enables cloud assistant without an API key', () => {
    const normalized = normalizeCloudAssistantSettings({
      enabled: true,
      apiKey: '   ',
      model: 'gemini-3.5-flash',
    })
    expect(normalized.enabled).toBe(false)
    expect(normalized.apiKey).toBe('')
  })

  test('migrates legacy gemini-2.5 model ids to 3.5', () => {
    expect(
      normalizeCloudAssistantSettings({
        enabled: true,
        apiKey: 'AIza1234',
        model: 'gemini-2.5-flash' as unknown as 'gemini-3.5-flash',
      }).model,
    ).toBe('gemini-3.5-flash')
    expect(
      normalizeCloudAssistantSettings({
        enabled: true,
        apiKey: 'AIza1234',
        model: 'gemini-2.5-flash-lite' as unknown as 'gemini-3.5-flash-lite',
      }).model,
    ).toBe('gemini-3.5-flash-lite')
  })

  test('masks API keys showing only last 4 characters', () => {
    expect(maskApiKey('')).toBe('')
    expect(maskApiKey('1234')).toBe('••••')
    expect(maskApiKey('AIzaSyABC12345XYZ9')).toBe('••••XYZ9')
  })
})
