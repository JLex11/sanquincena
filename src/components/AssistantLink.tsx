import { useNavigation } from 'nitro-ui-navigation'
import { Icon } from '../assets/icons'
import { assistantQueries } from '../navigation/assistantQueries'
import type { RootStackParamList, StackNavigationProp } from '../navigation/types'
import { useTheme } from '../theme/tokens'
import { Button } from './ui'

export function AssistantLink({ query }: { query: keyof typeof assistantQueries }) {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { colors } = useTheme()
  const prompt = assistantQueries[query]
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
      onPress={() =>
        navigation.navigate('MainTabs', {
          screen: 'AsistenteTab',
          params: { screen: 'Asistente', params: { prompt, linkId: String(Date.now()) } },
        })
      }
    />
  )
}
