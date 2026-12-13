import { useNavigation } from 'nitro-ui-navigation'
import { Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { Icon } from '../../assets/icons'
import { AssistantLink } from '../../components/AssistantLink'
import {
  Button,
  EmptyStateCard,
  FloatingHeader,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  ProgressBar,
  SheetBackButton,
  useScrollingHeader,
} from '../../components/ui'
import { AdaptiveScrollColumns, useAdaptiveLayout } from '../../components/ui/Adaptive'
import { PlanAmount, PlanLine } from '../../components/ui/PlanSummary'
import { ConnectedSurface, IconTile } from '../../components/ui/TabSurface'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { type GoalProgress, goalContributionPlan } from '../../domain/goals'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import {
  useFinancialState,
  useGoalProgress,
  usePayCycle,
  useTodayISO,
} from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'

function GoalRow({ item, onPress }: { item: GoalProgress; onPress: () => void }) {
  const { colors, spacing, typography, fonts } = useTheme()
  const { goal, saved, target, progress, remaining, requiredPerPayday, paydaysRemaining } = item
  const urgent = remaining > 0 && paydaysRemaining === 0
  const amount = urgent ? remaining : requiredPerPayday
  const date = goal.targetDateISO ? formatSpanishDate(goal.targetDateISO) : 'Sin fecha objetivo'
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress })
  const percent = `${Math.round(progress * 100)} % ahorrado`
  const advice = urgent
    ? 'Completar hoy'
    : item.vehicleAdvice && !amount
      ? item.vehicleAdvice
      : date
  useAccessibility(
    viewRef,
    [
      goal.title,
      date === advice ? '' : date,
      advice,
      percent,
      `${formatCOP(saved)} de ${formatCOP(target)}`,
      amount ? `Aporte ${formatCOP(Math.ceil(amount))}` : '',
    ]
      .filter(Boolean)
      .join(', '),
    'button',
    true,
    false,
    onPress,
  )
  return (
    <View>
      <View
        ref={viewRef}
        gestureRecognizers={gestureRecognizers}
        isUserInteractionEnabled
        layout={{ gap: spacing.md, paddingVertical: spacing.lg }}
      >
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <IconTile
            icon={
              goal.vehicleRuleId ? 'moto' : /emergencia/i.test(goal.title) ? 'shield' : 'target'
            }
            warning={urgent}
          />
          <View layout={{ flex: 1, gap: spacing.xxs }}>
            <Text {...typography.titleMd} color={colors.onSurface}>
              {goal.title}
            </Text>
            <Text {...typography.bodySm} color={urgent ? colors.error : colors.onSurfaceVariant}>
              {advice}
            </Text>
          </View>
          <Text
            {...typography.titleMd}
            layout={{ maxWidth: '48%' }}
            font={fonts.tabularBold}
            textAlign="end"
            color={urgent ? colors.error : colors.primary}
          >
            {remaining === 0
              ? 'Lista'
              : amount === null
                ? formatCOP(saved)
                : formatCOP(Math.ceil(amount))}
          </Text>
        </View>
        <ProgressBar value={progress} tone={urgent ? 'warning' : 'primary'} />
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Text {...typography.bodySm} layout={{ flex: 1 }} color={colors.onSurfaceVariant}>
            {percent}
            {!item.onTrack && goal.targetDateISO ? ' · Ajustar' : ''}
          </Text>
          <Text {...typography.labelMd} color={colors.primary}>
            Ver detalle
          </Text>
        </View>
      </View>
      <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
    </View>
  )
}

export function MetasScreen() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const goals = useGoalProgress()
  const finished = useFinancialState().goals?.filter((goal) => goal.status === 'done') ?? []
  const cycle = usePayCycle()
  const today = useTodayISO()
  const header = useScrollingHeader()
  const insets = useSafeAreaInsets()
  const layout = useAdaptiveLayout()
  const top = getFloatingHeaderContentOffset(insets.top, false, layout.headerMode === 'compact')
  const { colors, spacing, typography } = useTheme()
  const [completed, setCompleted] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const { pending, done, urgent, undatedOnly, selected, total, date } = goalContributionPlan(
    goals,
    cycle,
    today,
  )
  const completedCount = done.length + finished.length
  const create = () => navigation.navigate('MetaFormSheet')
  const open = (item: GoalProgress) => {
    setChoosing(false)
    navigation.navigate('MetaFormSheet', { goalId: item.goal.id })
  }
  const choices = selected.length ? selected : pending
  const empty = !goals.length && !finished.length
  const split = layout.supportsColumns && !empty
  const assistant = !choosing && pending.length ? <AssistantLink query="goals" /> : null
  return (
    <View layout={{ flex: 1 }} style={{ background: colors.surface }}>
      <AdaptiveScrollColumns
        split={split}
        top={top}
        bottom={getFloatingBottomContentOffset(insets.bottom, layout.adaptive)}
        onScroll={header.onScroll}
        first={
          layout.adaptive && empty ? (
            <View layout={{ paddingTop: top, paddingHorizontal: spacing.pageMargin }}>
              <EmptyStateCard
                layout={{ alignSelf: 'center', width: '100%', maxWidth: 560 }}
                title="Tu primera meta"
                description="Define cuánto quieres ahorrar y para cuándo. Aquí verás el progreso y cuánto apartar en cada cobro."
                icon={
                  <Icon
                    name="target"
                    layout={{ width: 24, height: 24 }}
                    style={{ tintColor: colors.onPrimaryContainer }}
                  />
                }
                primaryAction={{ label: 'Crear meta', onPress: create }}
              />
            </View>
          ) : (
            <>
              <View
                style={{
                  background: colors.primaryContainer,
                  ...(split ? { cornerRadius: spacing.lg } : {}),
                }}
                layout={{
                  paddingHorizontal: spacing.lg + spacing.xs,
                  paddingTop: split ? spacing.lg : top,
                  paddingBottom: spacing.lg + spacing.xs,
                  gap: spacing.md,
                }}
              >
                <PlanAmount
                  hero
                  icon="target"
                  label={
                    urgent.length
                      ? 'Completa hoy'
                      : !pending.length && completedCount
                        ? 'Metas completadas'
                        : undatedOnly
                          ? 'Falta por ahorrar'
                          : 'Próximo aporte'
                  }
                  value={
                    empty
                      ? 'Tu primera meta'
                      : !pending.length
                        ? String(completedCount)
                        : formatCOP(
                            undatedOnly
                              ? pending.reduce((sum, item) => sum + item.remaining, 0)
                              : total,
                          )
                  }
                  hint={
                    empty
                      ? 'Define cuánto quieres ahorrar y para cuándo.'
                      : selected.length
                        ? [
                            urgent.length ? 'Hoy' : formatSpanishDate(date),
                            selected.length === 1 ? '1 meta' : `${selected.length} metas`,
                          ].join(' · ')
                        : pending.length
                          ? undatedOnly
                            ? 'Elige una fecha para calcular tu aporte por cobro.'
                            : 'Consulta el avance de tus metas.'
                          : 'Ya alcanzaste tus objetivos.'
                  }
                />
                <Button
                  fullWidth
                  title={!pending.length ? 'Crear meta' : choosing ? 'Cancelar' : 'Apartar dinero'}
                  leftIcon={
                    !choosing ? (
                      <Icon
                        name="plus"
                        layout={{ width: 20, height: 20 }}
                        style={{ tintColor: colors.onPrimary }}
                      />
                    ) : undefined
                  }
                  onPress={() => {
                    if (!choices.length) create()
                    else if (choices.length === 1) open(choices[0]!)
                    else setChoosing(!choosing)
                  }}
                />
              </View>
              {split ? assistant : null}
            </>
          )
        }
        second={
          layout.adaptive && empty ? null : (
            <ConnectedSurface detached={split} backdropColor={colors.primaryContainer}>
              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <Text {...typography.titleLg} color={colors.onSurface}>
                  {choosing ? 'Elige una meta' : 'Tus metas'}
                </Text>
                {!choosing && goals.length ? (
                  <Button
                    title="+ Nueva"
                    variant="ghost"
                    accessibilityLabel="Nueva meta"
                    onPress={create}
                  />
                ) : null}
              </View>
              {empty ? (
                <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
                  Aquí verás el progreso de cada meta y cuánto apartar en cada cobro.
                </Text>
              ) : null}
              {(choosing
                ? choices
                : [...urgent, ...pending.filter((g) => g.paydaysRemaining !== 0)]
              ).map((item) => (
                <GoalRow key={item.goal.id} item={item} onPress={() => open(item)} />
              ))}
              {split ? null : assistant}
              {!choosing && completedCount ? (
                <PlanLine
                  title="Metas completadas"
                  icon="checkCircle"
                  value={String(completedCount)}
                  onPress={() => setCompleted(!completed)}
                  expanded={completed}
                />
              ) : null}
              {!choosing && completed
                ? done.map((item) => (
                    <GoalRow key={item.goal.id} item={item} onPress={() => open(item)} />
                  ))
                : null}
              {!choosing && completed
                ? finished.map((goal) => (
                    <PlanLine
                      key={goal.id}
                      title={goal.title}
                      icon="checkCircle"
                      subtitle="Finalizada"
                      value={formatCOP(goal.targetAmount)}
                    />
                  ))
                : null}
            </ConnectedSurface>
          )
        }
      />
      <FloatingHeader
        title="Metas"
        scroll={header}
        showSidebarButton={false}
        leftContent={<SheetBackButton label="Volver" onPress={() => navigation.goBack()} />}
      />
    </View>
  )
}
