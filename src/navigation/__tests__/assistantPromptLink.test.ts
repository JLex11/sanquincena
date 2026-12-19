import { describe, expect, test } from 'bun:test'
import {
  type AssistantPromptTarget,
  assistantPromptTarget,
  navigateToAssistantPrompt,
} from '../assistantPromptLink'
import { assistantStarters } from '../assistantStarters'
import type { RootStackParamList, StackNavigationProp } from '../types'

function setup() {
  const calls: Array<{ name: string; params: unknown }> = []
  const navigation = {
    navigate: (name: string, params?: unknown) => {
      calls.push({ name, params })
    },
  } as unknown as StackNavigationProp<RootStackParamList>
  return { navigation, calls }
}

describe('assistant prompt navigation', () => {
  test('navigates every starter to Asistente with its editable prompt and link id', () => {
    const { navigation, calls } = setup()
    for (const [key, starter] of Object.entries(assistantStarters)) {
      navigateToAssistantPrompt(navigation, starter.prompt, `link-${key}`)
    }
    expect(calls).toEqual(
      Object.entries(assistantStarters).map(([key, starter]) => ({
        name: 'MainTabs',
        params: {
          screen: 'AsistenteTab',
          params: {
            screen: 'Asistente',
            params: { prompt: starter.prompt, linkId: `link-${key}` },
          },
        },
      })),
    )
  })

  test('generates a fresh link id when none is supplied', () => {
    const { navigation, calls } = setup()
    navigateToAssistantPrompt(navigation, '¿Cuánto debo?')
    expect(calls).toHaveLength(1)
    expect(calls[0]?.name).toBe('MainTabs')
    const target = calls[0]?.params as AssistantPromptTarget
    expect(target.screen).toBe('AsistenteTab')
    expect(target.params.screen).toBe('Asistente')
    expect(target.params.params.prompt).toBe('¿Cuánto debo?')
    expect(typeof target.params.params.linkId).toBe('string')
    expect(target.params.params.linkId.length).toBeGreaterThan(0)
    expect(assistantPromptTarget('¿Cuánto debo?', 'fixed')).toEqual({
      screen: 'AsistenteTab',
      params: {
        screen: 'Asistente',
        params: { prompt: '¿Cuánto debo?', linkId: 'fixed' },
      },
    })
  })
})
