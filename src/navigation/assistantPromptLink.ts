import type { RootStackParamList, StackNavigationProp } from './types'

export type AssistantPromptTarget = {
  screen: 'AsistenteTab'
  params: {
    screen: 'Asistente'
    params: { prompt: string; linkId: string }
  }
}

export function assistantPromptTarget(prompt: string, linkId: string): AssistantPromptTarget {
  return {
    screen: 'AsistenteTab',
    params: { screen: 'Asistente', params: { prompt, linkId } },
  }
}

/** Opens Asistente with an editable starter prompt and a fresh link id. */
export function navigateToAssistantPrompt(
  navigation: StackNavigationProp<RootStackParamList>,
  prompt: string,
  linkId: string = String(Date.now()),
): void {
  navigation.navigate('MainTabs', assistantPromptTarget(prompt, linkId))
}
