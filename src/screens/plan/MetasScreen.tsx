import { useNavigation } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import {
  Badge,
  Button,
  Card,
  EmptyStateCard,
  FloatingHeader,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
} from '../../components/ui'
import { ProgressBar } from '../../components/ui/ProgressBar'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { useGoalProgress } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'

export function MetasScreen() {
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const goals = useGoalProgress()
  const insets = useSafeAreaInsets()
  const { colors, spacing, typography } = useTheme()

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      <ScrollView showsVerticalScrollIndicator={false}>
        <ScrollViewContent
          layout={{
            paddingHorizontal: spacing.pageMargin,
            paddingTop: getFloatingHeaderContentOffset(insets.top),
            paddingBottom: getFloatingBottomContentOffset(insets.bottom),
            gap: spacing.lg,
          }}
        >
          {goals.length === 0 ? (
            <EmptyStateCard
              title="Tu primera meta"
              description="Define cuánto quieres ahorrar y para cuándo. Te diremos cuánto apartar en cada pago."
              primaryAction={{
                label: 'Crear meta',
                onPress: () => rootNavigation.navigate('MetaFormSheet'),
              }}
            />
          ) : (
            <>
              {goals.map((progress) => (
                <Card
                  key={progress.goal.id}
                  variant="surface"
                  padding={spacing.lg}
                  layout={{ gap: spacing.sm }}
                  onPress={() =>
                    rootNavigation.navigate('MetaFormSheet', { goalId: progress.goal.id })
                  }
                >
                  <View
                    layout={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: spacing.sm,
                    }}
                  >
                    <Text
                      color={colors.onSurface}
                      fontSize={typography.titleLg.fontSize}
                      lineHeight={typography.titleLg.lineHeight}
                      fontWeight={typography.titleLg.fontWeight}
                      numberOfLines={1}
                      layout={{ flex: 1 }}
                    >
                      {progress.goal.title}
                    </Text>
                    <Badge
                      label={progress.onTrack ? 'En camino' : 'Ajustar'}
                      tone={progress.onTrack ? 'primary' : 'warning'}
                      size="sm"
                    />
                  </View>

                  <ProgressBar
                    value={progress.progress}
                    tone={progress.onTrack ? 'primary' : 'warning'}
                  />

                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                  >
                    {`${formatCOP(progress.saved)} de ${formatCOP(progress.target)} · ${Math.round(progress.progress * 100)}%`}
                  </Text>

                  {progress.goal.targetDateISO !== undefined ? (
                    <Text
                      color={colors.onSurfaceVariant}
                      fontSize={typography.bodySm.fontSize}
                      lineHeight={typography.bodySm.lineHeight}
                    >
                      {progress.vehicleAdvice
                        ? progress.vehicleAdvice
                        : progress.paydaysRemaining !== null && progress.paydaysRemaining > 0
                          ? `Te faltan ${progress.paydaysRemaining} pagos. Aparta ${formatCOP(progress.requiredPerPayday ?? 0)} por pago.`
                          : `Fecha objetivo: ${formatSpanishDate(progress.goal.targetDateISO, 'medium')}`}
                    </Text>
                  ) : (
                    <Text
                      color={colors.onSurfaceVariant}
                      fontSize={typography.bodySm.fontSize}
                      lineHeight={typography.bodySm.lineHeight}
                    >
                      Sin fecha límite. Ponle una para calcular tu aporte por pago.
                    </Text>
                  )}
                </Card>
              ))}
              <Button
                title="Nueva meta"
                variant="primary"
                onPress={() => rootNavigation.navigate('MetaFormSheet')}
              />
            </>
          )}
        </ScrollViewContent>
      </ScrollView>
      <FloatingHeader title="Metas" />
    </View>
  )
}
