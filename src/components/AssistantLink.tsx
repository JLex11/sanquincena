import { useNavigation } from 'nitro-ui-navigation'
import { Icon } from '../assets/icons'
import { type AssistantStarterKey, assistantStarters } from '../navigation/assistantStarters'
import type { RootStackParamList, StackNavigationProp } from '../navigation/types'
import { createAssistantNavigationAdapter } from '../screens/assistant/catalog/navigationAdapter'
import { useTheme } from '../theme/tokens'
import { Button } from './ui'

export function AssistantLink({ query }: { query: AssistantStarterKey }) {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { colors } = useTheme()
  const prompt = assistantStarters[query].prompt
  const navigator = createAssistantNavigationAdapter(navigation)
  return (
    <Button
      title={prompt}
      accessibilityLabel={`Preguntar al asistente. ${prompt}`}
      variant="ghost"
      size="sm"
      layout={{ minHeight: 44, alignSelf: 'flex-start', paddingHorizontal: 0 }}
      leftIcon={
        <Icon
          name="sparkle"
          layout={{ width: 16, height: 16 }}
          style={{ tintColor: colors.primary }}
        />
      }
      onPress={() => navigator.go('assistant.prompt', { prompt })}
    />
  )
}
