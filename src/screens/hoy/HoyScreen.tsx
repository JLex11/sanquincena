import { SharedElement, useNavigation } from 'nitro-ui-navigation'
import { Text, useSafeAreaInsets, View, type ViewRef } from 'nitro-ui-renderer'
import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { AssistantLink } from '../../components/AssistantLink'
import { HeroChartBackground } from '../../components/HeroChartBackground'
import {
  AnimatedHeight,
  Badge,
  Button,
  Card,
  EmptyStateCard,
  EnteringView,
  FloatingHeader,
  FloatingPill,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  useDisclosureChevron,
  useScrollingHeader,
} from '../../components/ui'
import { AdaptiveScrollColumns, useAdaptiveLayout } from '../../components/ui/Adaptive'
import { ProgressBar } from '../../components/ui/ProgressBar'
import { ConnectedSurface, IconTile, movementIcon } from '../../components/ui/TabSurface'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import type { ClosingSummary } from '../../domain/closing'
import type { Commitment } from '../../domain/commitments'
import { addDaysISO, formatCOP, formatSpanishDate } from '../../domain/format'
import type { GoalProgress } from '../../domain/goals'
import { projectedChartSeries } from '../../domain/homeWidget'
import { payCycleCopy } from '../../domain/payCycle'
import type { Reminder } from '../../domain/reminders'
import { markExplicitSubPageNavigation } from '../../navigation/tabReset'
import type {
  HoyStackParamList,
  PlanStackParamList,
  RootStackParamList,
  StackNavigationProp,
  TimelineFilterParams,
} from '../../navigation/types'
import { useScreenFocused } from '../../navigation/useScreenFocused'
import {
  ActiveScenarioNameContext,
  AnchorDateISOContext,
  FinancialStateContext,
  FlagsContext,
  HorizonDaysContext,
  LedgerContext,
  PreferencesContext,
  ProfileNameContext,
  ProjectionContext,
  ProjectionHorizonDaysContext,
  SavedScenariosContext,
  SimulatedProjectionContext,
  SimulationContext,
  StateRevisionContext,
  TodayISOContext,
  useActiveScenarioName,
  useAnchorDateISO,
  useClosingSummary,
  useCommitments,
  useFinancialActions,
  useFinancialFlags,
  useFinancialPreferences,
  useFinancialSimulation,
  useFinancialState,
  useGoalProgress,
  useHorizonDays,
  useLedger,
  usePayCycle,
  useProfileName,
  useProjection,
  useProjectionHorizonDays,
  useReminderPlan,
  useSafeToSpend,
  useSavedScenarios,
  useSimulatedProjection,
  useStateRevision,
  useTodayISO,
  YearProjectionContext,
} from '../../state/financialSelectors'
import { useInbox } from '../../state/InboxStore'
import { useTheme } from '../../theme/tokens'

function paydayCopy(daysUntil: number, nextPaydayISO: string): string {
  if (daysUntil === 0) return 'Hoy te pagan'
  if (daysUntil === 1) return 'Te pagan mañana'
  return `Te pagan en ${daysUntil} días · ${formatSpanishDate(nextPaydayISO, 'short')}`
}

function commitmentDateLabel(dateISO: string, todayISO: string): string {
  if (dateISO === todayISO) return 'Hoy'
  return formatSpanishDate(dateISO, 'short')
}

function signedCommitmentAmount(commitment: Commitment): string {
  return formatCOP(commitment.direction === 'out' ? -commitment.amount : commitment.amount, {
    signed: true,
  })
}

function HeroBreakdown({
  totalBalance,
  goalReserved,
  floor,
  committed,
  available,
}: {
  totalBalance: number
  goalReserved: number
  floor: number
  committed: number
  available: number
}) {
  const { colors, spacing, typography } = useTheme()
  const rows = [
    { label: 'Saldo en tus cuentas', value: totalBalance },
    { label: 'Reservado para metas', value: -goalReserved },
    { label: 'Reservado para tu colchón', value: -floor },
    { label: 'Pagos pendientes', value: -committed },
    { label: 'Disponible para gastar', value: available },
  ] as const

  return (
    <View layout={{ gap: spacing.sm, paddingTop: spacing.md }}>
      <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
      {rows.map((row, index) => (
        <View
          key={row.label}
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.sm,
          }}
        >
          <Text
            color={index === rows.length - 1 ? colors.onSurface : colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={index === rows.length - 1 ? 'semibold' : 'regular'}
            layout={{ flex: 1 }}
          >
            {row.label}
          </Text>
          <Text
            color={row.value < 0 ? colors.onSurfaceVariant : colors.onSurface}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            numberOfLines={1}
          >
            {formatCOP(row.value, { signed: row.value < 0 })}
          </Text>
        </View>
      ))}
    </View>
  )
}

function SafeToSpendHero({ safe }: { safe: ReturnType<typeof useSafeToSpend> }) {
  const projection = useProjection()
  const todayISO = useTodayISO()
  const { colors, fonts, spacing, typography, fontScale } = useTheme()
  const [showBreakdown, setShowBreakdown] = useState(false)
  const [breakdownMounted, setBreakdownMounted] = useState(false)
  const chevronRef = useRef<ViewRef | null>(null)
  useDisclosureChevron(chevronRef, showBreakdown)
  // Five fixed-height rows, five gaps, a divider and the inner padding.
  const breakdownHeight = 2 * spacing.md + 1 + 5 * (spacing.sm + typography.bodySm.lineHeight)
  const toggleBreakdown = () => {
    const next = !showBreakdown
    setShowBreakdown(next)
    if (next) setBreakdownMounted(true)
  }
  const isShort = safe.status === 'short'
  const payday =
    safe.source === 'estimated'
      ? `Próximo pago estimado · ${formatSpanishDate(safe.nextPaydayISO, 'short')}`
      : paydayCopy(safe.daysUntilNextPayday, safe.nextPaydayISO)
  // The upper bound is exclusive. Show the projected jump on payday as well.
  const chartValues = useMemo(
    () => projectedChartSeries(projection.points, todayISO, addDaysISO(safe.nextPaydayISO, 1)),
    [projection.points, todayISO, safe.nextPaydayISO],
  )
  const tone = isShort ? colors.onWarningContainer : colors.primary
  const value = formatCOP(Math.max(0, safe.perDay))
  const { supportsColumns, contentWidth, adaptive, usableHeight } = useAdaptiveLayout()
  // Reserve the full breakdown button above gesture navigation on short phones.
  const short = adaptive && usableHeight < 320
  const heroWidth =
    (supportsColumns ? (contentWidth - spacing.pageMargin * 2 - spacing.lg) / 2 : contentWidth) -
    2 * (spacing.lg + spacing.xs)
  const length =
    value.length * fontScale * (adaptive ? Math.max(1, 360 / Math.max(1, heroWidth)) : 1)
  const scale =
    length > 14
      ? typography.headlineLg
      : length > 11
        ? typography.displayLgMobile
        : length > 9
          ? typography.displayLg
          : typography.displayXl

  return (
    <View layout={{ paddingVertical: short ? spacing.xs : spacing.lg }}>
      <Text
        {...typography.labelLg}
        textAlign="center"
        color={isShort ? tone : colors.onSurfaceVariant}
      >
        Puedes gastar hasta
      </Text>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.sm,
          paddingVertical: spacing.xs,
          flexWrap: 'wrap',
        }}
      >
        <Text
          {...scale}
          layout={
            adaptive
              ? {
                  width: Math.min(
                    heroWidth,
                    Math.ceil(scale.fontSize * value.length * 0.64) + spacing.xs,
                  ),
                }
              : undefined
          }
          color={colors.onSurface}
          font={fonts.tabularBold}
          textAlign="center"
        >
          {value}
        </Text>
        <Text {...typography.titleLg} color={colors.onSurfaceVariant}>
          / día
        </Text>
      </View>
      <View
        layout={{
          flexDirection: 'row',
          justifyContent: 'center',
          alignItems: 'center',
          gap: spacing.sm,
          paddingVertical: spacing.sm,
        }}
      >
        <Icon name="calendar" layout={{ width: 16, height: 16 }} style={{ tintColor: tone }} />
        <Text {...typography.labelLg} color={tone} layout={{ flexShrink: 1 }} textAlign="center">
          {payday}
        </Text>
      </View>
      {safe.status !== 'ok' ? (
        <Text {...typography.bodyMd} textAlign="center" color={isShort ? tone : colors.warning}>
          {isShort
            ? `Te faltan ${formatCOP(Math.abs(safe.available))} para cubrir tus pagos y tu colchón.`
            : 'Te queda poco margen hasta tu próximo pago.'}
        </Text>
      ) : null}
      {chartValues.length >= 3 ? (
        <View layout={{ height: short ? 48 : 68, marginTop: short ? spacing.xs : spacing.md }}>
          <HeroChartBackground
            key={short ? 'short' : adaptive ? 'panel' : 'portrait'}
            width={adaptive && heroWidth > 0 ? heroWidth : undefined}
            values={chartValues}
            tone={isShort ? colors.error : safe.status === 'tight' ? colors.warning : tone}
            plotTop={spacing.sm}
            plotHeight={short ? 32 : 48}
          />
        </View>
      ) : null}
      <Button
        title={showBreakdown ? 'Ocultar desglose' : 'Ver desglose'}
        variant="ghost"
        size="sm"
        layout={{ minHeight: 44 }}
        rightIcon={
          <View ref={chevronRef} layout={{ width: 18, height: 18 }}>
            <Icon
              name="arrow"
              resizeMode="contain"
              layout={{ width: 18, height: 18 }}
              style={{ tintColor: colors.primary }}
            />
          </View>
        }
        onPress={toggleBreakdown}
      />
      {breakdownMounted ? (
        <AnimatedHeight
          targetHeight={showBreakdown ? breakdownHeight : 0}
          closing={!showBreakdown}
          onSettled={() => {
            if (!showBreakdown) setBreakdownMounted(false)
          }}
        >
          <EnteringView>
            <View layout={{ paddingBottom: spacing.md }}>
              <HeroBreakdown
                totalBalance={safe.totalBalance}
                goalReserved={safe.goalReserved}
                floor={safe.floor}
                committed={safe.committed}
                available={safe.available}
              />
            </View>
          </EnteringView>
        </AnimatedHeight>
      ) : null}
      {showBreakdown ? <AssistantLink query="spend" /> : null}
    </View>
  )
}

function UpcomingRow({
  commitment,
  todayISO,
  onOpen,
}: {
  commitment: Commitment
  todayISO: string
  onOpen: (occurrenceKey: string) => void
}) {
  const { colors, spacing, typography } = useTheme()
  const handleOpen = useCallback(() => onOpen(commitment.key), [commitment.key, onOpen])
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: handleOpen,
    pressedScale: 0.985,
  })
  useAccessibility(
    viewRef,
    [
      commitment.title,
      commitmentDateLabel(commitment.dateISO, todayISO),
      commitment.category,
      signedCommitmentAmount(commitment),
      commitment.status === 'overdue' ? 'Atrasado' : undefined,
    ]
      .filter((part): part is string => Boolean(part))
      .join('. '),
    'button',
    true,
    false,
    handleOpen,
  )

  return (
    <SharedElement id={`event-${commitment.key}`}>
      <View
        ref={viewRef}
        gestureRecognizers={gestureRecognizers}
        isUserInteractionEnabled
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          minHeight: 68,
          paddingVertical: spacing.sm,
        }}
      >
        <IconTile
          icon={movementIcon(
            commitment.title,
            commitment.category,
            commitment.direction === 'in' ? 'in' : 'out',
          )}
        />
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text {...typography.titleLg} color={colors.onSurface} numberOfLines={2}>
            {commitment.title}
          </Text>
          <Text
            {...typography.bodySm}
            color={commitment.status === 'overdue' ? colors.error : colors.onSurfaceVariant}
          >
            {commitment.status === 'overdue' ? 'Atrasado · ' : ''}
            {commitmentDateLabel(commitment.dateISO, todayISO)}
          </Text>
        </View>
        <Text
          {...typography.titleMd}
          color={commitment.direction === 'in' ? colors.primary : colors.onSurface}
        >
          {signedCommitmentAmount(commitment)}
        </Text>
      </View>
    </SharedElement>
  )
}

function Agenda({
  onOpenPlan,
  onOpenCommitment,
}: {
  onOpenPlan: () => void
  onOpenCommitment: (occurrenceKey: string) => void
}) {
  const commitments = useCommitments()
  const todayISO = useTodayISO()
  const { colors, spacing, typography } = useTheme()
  const upcoming = commitments
    .filter(
      (commitment) =>
        commitment.direction !== 'move' &&
        commitment.source !== 'yield' &&
        commitment.source !== 'scenario' &&
        commitment.status !== 'paid' &&
        commitment.status !== 'skipped' &&
        commitment.dateISO >= todayISO,
    )
    .slice(0, 3)

  return (
    <View layout={{ paddingBottom: spacing.md }}>
      <View
        layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
      >
        <Text {...typography.headlineMd} color={colors.onSurface}>
          Lo que viene
        </Text>
        <Button
          title="Ver plan"
          variant="ghost"
          size="sm"
          layout={{ minHeight: 44, paddingHorizontal: 0 }}
          onPress={onOpenPlan}
        />
      </View>
      {upcoming.length === 0 ? (
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          Nada pendiente por ahora. Buen momento para adelantar una meta.
        </Text>
      ) : (
        upcoming.map((commitment) => (
          <UpcomingRow
            key={commitment.key}
            commitment={commitment}
            todayISO={todayISO}
            onOpen={onOpenCommitment}
          />
        ))
      )}
    </View>
  )
}

function GoalRow({ progress, onPress }: { progress: GoalProgress; onPress: () => void }) {
  const { colors, spacing, typography } = useTheme()
  const { goal, remaining, requiredPerPayday, paydaysRemaining } = progress
  const urgent = remaining > 0 && paydaysRemaining === 0
  const contribution = urgent ? remaining : requiredPerPayday
  const hint =
    remaining === 0
      ? 'Dinero listo'
      : urgent
        ? 'Faltante inmediato'
        : contribution === 0
          ? 'Aporte de hoy completo'
          : contribution === null
            ? 'Ahorrado'
            : goal.vehicleRuleId
              ? 'Próximo aporte'
              : 'Por cobro'
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress, pressedScale: 0.985 })
  useAccessibility(
    viewRef,
    `${goal.title}. ${hint}. ${formatCOP(progress.saved)} de ${formatCOP(progress.target)}. Ver meta`,
    'button',
    true,
    false,
    onPress,
  )
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        paddingVertical: spacing.md,
      }}
    >
      <IconTile icon={goal.vehicleRuleId ? 'moto' : 'target'} />
      <View layout={{ flex: 1, gap: spacing.xs }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Text
            {...typography.titleLg}
            color={colors.onSurface}
            layout={{ flex: 1 }}
            numberOfLines={2}
          >
            {goal.title}
          </Text>
          <Text {...typography.titleMd} color={urgent ? colors.warning : colors.primary}>
            {formatCOP(remaining === 0 ? progress.saved : (contribution ?? progress.saved))}
          </Text>
        </View>
        <ProgressBar value={progress.progress} tone={progress.onTrack ? 'primary' : 'warning'} />
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          {hint} · {formatCOP(progress.saved, { compact: true })} de{' '}
          {formatCOP(progress.target, { compact: true })}
        </Text>
      </View>
    </View>
  )
}

function GoalsSection({
  onOpenGoals,
  onOpenGoal,
  onCreateGoal,
}: {
  onOpenGoals: () => void
  onOpenGoal: (goalId: string) => void
  onCreateGoal: () => void
}) {
  const goals = useGoalProgress()
  const { colors, spacing, typography } = useTheme()
  return (
    <View layout={{ paddingVertical: spacing.md }}>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          minHeight: 44,
        }}
      >
        <Text {...typography.headlineMd} color={colors.onSurface}>
          Tus metas
        </Text>
        {goals.length > 0 ? (
          <Button
            title="Ver todas"
            variant="ghost"
            size="sm"
            layout={{ minHeight: 44, paddingHorizontal: 0 }}
            onPress={onOpenGoals}
          />
        ) : null}
      </View>
      {goals.length === 0 ? (
        <View layout={{ gap: spacing.md }}>
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            Una meta convierte tu ahorro en un plan con fecha.
          </Text>
          <Button title="Crear mi primera meta" variant="tonal" onPress={onCreateGoal} />
        </View>
      ) : (
        <>
          {goals.slice(0, 2).map((progress) => (
            <GoalRow
              key={progress.goal.id}
              progress={progress}
              onPress={() => onOpenGoal(progress.goal.id)}
            />
          ))}
          <Button
            title="Nueva meta"
            variant="ghost"
            size="sm"
            layout={{ minHeight: 44 }}
            onPress={onCreateGoal}
          />
        </>
      )}
    </View>
  )
}

function ClosingCard({
  summary,
  title,
  onOpen,
}: {
  summary: ClosingSummary
  title: string
  onOpen: () => void
}) {
  const { colors, spacing, typography } = useTheme()
  return (
    <Card variant="low" padding={spacing.lg} layout={{ gap: spacing.sm, marginBottom: spacing.lg }}>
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
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
        >
          {title}
        </Text>
        <Badge label="Pendiente" tone="warning" size="sm" />
      </View>
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
      >
        {formatSpanishDate(summary.startISO, 'short')} —{' '}
        {formatSpanishDate(summary.endISO, 'short')}
      </Text>
      <View layout={{ flexDirection: 'row', gap: spacing.md }}>
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
          >
            Entró
          </Text>
          <Text
            color={colors.primary}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            numberOfLines={1}
          >
            {formatCOP(summary.income, { compact: true })}
          </Text>
        </View>
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
          >
            Salió
          </Text>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            numberOfLines={1}
          >
            {formatCOP(summary.expenses, { compact: true })}
          </Text>
        </View>
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
          >
            Quedó
          </Text>
          <Text
            color={summary.net < 0 ? colors.error : colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            numberOfLines={1}
          >
            {formatCOP(summary.net, { compact: true, signed: true })}
          </Text>
        </View>
      </View>
      <Button title="Ver cierre" variant="tonal" size="sm" onPress={onOpen} />
    </Card>
  )
}

function AlertRow({
  onOpenCommitment,
  onOpenTimeline,
}: {
  onOpenCommitment: (occurrenceKey: string) => void
  onOpenTimeline: (params: TimelineFilterParams) => void
}) {
  const projection = useProjection()
  const todayISO = useTodayISO()
  const commitments = useCommitments()
  const { colors, spacing, typography } = useTheme()
  const overdue = commitments.filter(
    (commitment) => commitment.status === 'overdue' && commitment.direction === 'out',
  )
  const breach = projection.floorBreaches[0]

  if (overdue.length === 0 && breach === undefined) return null

  const title = overdue.length
    ? `Tienes ${overdue.length} pago${overdue.length === 1 ? '' : 's'} atrasado${overdue.length === 1 ? '' : 's'}`
    : 'Tu saldo cae bajo el colchón'
  const detail =
    !overdue.length && breach
      ? `El ${formatSpanishDate(breach.dateISO, 'short')} te faltarían ${formatCOP(breach.deficit)}.`
      : overdue.length === 1
        ? overdue[0]!.title
        : 'Revisa tus pagos atrasados.'
  const openAlert = () => {
    if (overdue.length === 1) {
      onOpenCommitment(overdue[0]!.key)
    } else if (overdue.length > 1) {
      onOpenTimeline({
        initialFilter: 'expense',
        initialRecordStatus: 'pending',
        initialOverdueBeforeISO: todayISO,
      })
    } else if (breach) {
      onOpenTimeline({ initialRange: { startISO: todayISO, endISO: breach.dateISO } })
    }
  }
  return (
    <FloatingPill
      surface={false}
      onPress={openAlert}
      accessibilityLabel={`${title}. ${detail}. Ver detalle`}
      layout={{ height: undefined, minHeight: 56, gap: spacing.md, paddingVertical: spacing.sm }}
    >
      <IconTile icon="alert" warning />
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text {...typography.titleLg} color={colors.onWarningContainer}>
          {title}
        </Text>
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          {detail}
        </Text>
      </View>
      <Icon
        name="arrow"
        layout={{ width: 18, height: 18 }}
        style={{ tintColor: colors.onSurfaceVariant }}
      />
    </FloatingPill>
  )
}

function ActionRow({
  title,
  icon,
  onPress,
  detail,
}: {
  title: string
  icon: IconName
  onPress: () => void
  detail?: string
}) {
  const { colors, spacing, typography } = useTheme()
  return (
    <FloatingPill
      surface={false}
      onPress={onPress}
      layout={{ height: 56, gap: spacing.md }}
      accessibilityLabel={detail ? `${title}. ${detail}` : title}
    >
      <IconTile icon={icon} />
      <Text {...typography.titleLg} color={colors.onSurface} layout={{ flex: 1 }} numberOfLines={2}>
        {title}
      </Text>
      {detail ? (
        <Text {...typography.labelLg} color={colors.primary}>
          {detail}
        </Text>
      ) : null}
      <Icon
        name="arrow"
        layout={{ width: 18, height: 18 }}
        style={{ tintColor: colors.onSurfaceVariant }}
      />
    </FloatingPill>
  )
}

function InboxRow({ onOpen }: { onOpen: () => void }) {
  const { pendingCount } = useInbox()
  const { colors, spacing } = useTheme()
  if (pendingCount <= 0) return null
  return (
    <View layout={{ gap: spacing.md, marginBottom: spacing.md }}>
      <ActionRow
        title="Bandeja"
        icon="mail"
        detail={`${pendingCount} por revisar`}
        onPress={onOpen}
      />
      <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
    </View>
  )
}

function ReminderCard({ onOpen }: { onOpen: (reminder: Reminder) => void }) {
  const todayISO = useTodayISO()
  const { reminders, enabled } = useReminderPlan()
  const { colors, spacing, typography } = useTheme()
  if (!enabled) return null
  const next = reminders.find(
    (reminder) => reminder.kind !== 'floor_breach' && reminder.dateISO <= addDaysISO(todayISO, 1),
  )
  if (next === undefined) return null

  return (
    <Card
      variant="low"
      padding={spacing.lg}
      layout={{ gap: spacing.xxs }}
      onPress={() => onOpen(next)}
    >
      <Text
        color={colors.onSurface}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        fontWeight={typography.titleMd.fontWeight}
        numberOfLines={1}
      >
        {next.title}
      </Text>
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
      >
        {next.body}
      </Text>
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.labelSm.fontSize}
        lineHeight={typography.labelSm.lineHeight}
      >
        {formatSpanishDate(next.dateISO, 'short')}
      </Text>
    </Card>
  )
}

interface FinancialSnapshot {
  state: ReturnType<typeof useFinancialState>
  stateRevision: ReturnType<typeof useStateRevision>
  todayISO: ReturnType<typeof useTodayISO>
  preferences: ReturnType<typeof useFinancialPreferences>
  profileName: ReturnType<typeof useProfileName>
  horizonDays: ReturnType<typeof useHorizonDays>
  projectionHorizonDays: ReturnType<typeof useProjectionHorizonDays>
  projection: ReturnType<typeof useProjection>
  fullYearProjection: ReturnType<typeof useProjection>
  simulation: ReturnType<typeof useFinancialSimulation>
  savedScenarios: ReturnType<typeof useSavedScenarios>
  activeScenarioName: ReturnType<typeof useActiveScenarioName>
  simulatedProjection: ReturnType<typeof useSimulatedProjection>
  flags: ReturnType<typeof useFinancialFlags>
  anchorDateISO: ReturnType<typeof useAnchorDateISO>
  ledger: ReturnType<typeof useLedger>
}

/**
 * Tabs stay mounted after their first visit, so a hidden Hoy would otherwise
 * recompute every card on each store commit. While blurred this boundary
 * re-provides the last focused snapshot, so the mounted subtree keeps its
 * views, scroll and local state but stops re-rendering; on focus the live
 * providers above apply again in the same commit, with no stale flash.
 */
function FocusedFinancialFreeze({ children }: { children: ReactNode }) {
  const focused = useScreenFocused()
  const state = useFinancialState()
  const stateRevision = useStateRevision()
  const todayISO = useTodayISO()
  const preferences = useFinancialPreferences()
  const profileName = useProfileName()
  const horizonDays = useHorizonDays()
  const projectionHorizonDays = useProjectionHorizonDays()
  const projection = useProjection()
  const fullYearProjection = useProjection('year')
  const simulation = useFinancialSimulation()
  const savedScenarios = useSavedScenarios()
  const activeScenarioName = useActiveScenarioName()
  const simulatedProjection = useSimulatedProjection()
  const flags = useFinancialFlags()
  const anchorDateISO = useAnchorDateISO()
  const ledger = useLedger()

  const live: FinancialSnapshot = {
    state,
    stateRevision,
    todayISO,
    preferences,
    profileName,
    horizonDays,
    projectionHorizonDays,
    projection,
    fullYearProjection,
    simulation,
    savedScenarios,
    activeScenarioName,
    simulatedProjection,
    flags,
    anchorDateISO,
    ledger,
  }
  const frozenRef = useRef<FinancialSnapshot>(live)
  if (focused) {
    frozenRef.current = live
  }
  // Always keep the same provider tree shape so React never unmounts and
  // remounts the tab subtree when focus changes.
  const active = focused ? live : frozenRef.current
  return (
    <FinancialStateContext.Provider value={active.state}>
      <StateRevisionContext.Provider value={active.stateRevision}>
        <TodayISOContext.Provider value={active.todayISO}>
          <PreferencesContext.Provider value={active.preferences}>
            <ProfileNameContext.Provider value={active.profileName}>
              <HorizonDaysContext.Provider value={active.horizonDays}>
                <ProjectionHorizonDaysContext.Provider value={active.projectionHorizonDays}>
                  <ProjectionContext.Provider value={active.projection}>
                    <YearProjectionContext.Provider value={active.fullYearProjection}>
                      <SimulationContext.Provider value={active.simulation}>
                        <SavedScenariosContext.Provider value={active.savedScenarios}>
                          <ActiveScenarioNameContext.Provider value={active.activeScenarioName}>
                            <SimulatedProjectionContext.Provider value={active.simulatedProjection}>
                              <FlagsContext.Provider value={active.flags}>
                                <AnchorDateISOContext.Provider value={active.anchorDateISO}>
                                  <LedgerContext.Provider value={active.ledger}>
                                    {children}
                                  </LedgerContext.Provider>
                                </AnchorDateISOContext.Provider>
                              </FlagsContext.Provider>
                            </SimulatedProjectionContext.Provider>
                          </ActiveScenarioNameContext.Provider>
                        </SavedScenariosContext.Provider>
                      </SimulationContext.Provider>
                    </YearProjectionContext.Provider>
                  </ProjectionContext.Provider>
                </ProjectionHorizonDaysContext.Provider>
              </HorizonDaysContext.Provider>
            </ProfileNameContext.Provider>
          </PreferencesContext.Provider>
        </TodayISOContext.Provider>
      </StateRevisionContext.Provider>
    </FinancialStateContext.Provider>
  )
}
function HoyScreenContent() {
  const navigation = useNavigation<StackNavigationProp<HoyStackParamList, 'HoyHome'>>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const state = useFinancialState()
  const closing = useClosingSummary()
  const cycle = usePayCycle()
  const cycleCopy = payCycleCopy(cycle)
  const safe = useSafeToSpend()
  const { loadSampleData } = useFinancialActions()
  const insets = useSafeAreaInsets()
  const header = useScrollingHeader()
  const { colors, spacing, typography } = useTheme()

  const openPlanScreen = (
    screen: keyof Pick<
      PlanStackParamList,
      'PlanHome' | 'MetasHome' | 'DeudasHome' | 'MiMotoHome' | 'LineaTemporalHome'
    >,
    params?: TimelineFilterParams,
  ) => {
    if (screen !== 'PlanHome') markExplicitSubPageNavigation()
    const target = {
      screen: 'PlanTab' as const,
      params: { screen, params, initial: false, pop: true },
    }
    rootNavigation.navigate('MainTabs', target)
  }

  const openPlan = () => openPlanScreen('PlanHome')
  const openCommitment = (occurrenceKey: string) =>
    navigation.navigate('MovimientoDetalle', { occurrenceKey })
  const openTimeline = (params: TimelineFilterParams) =>
    openPlanScreen('LineaTemporalHome', { ...params, linkId: `hoy-${Date.now()}` })
  const openReminder = (reminder: Reminder) => {
    if (reminder.action) return openCommitment(reminder.action.occurrenceKey)
    if (reminder.kind === 'card_cutoff') return openPlanScreen('DeudasHome')
    if (reminder.kind === 'closing' && closing.summary) {
      return navigation.navigate('CierreQuincenaSheet', { periodKey: closing.summary.periodKey })
    }
    if (reminder.id.startsWith('vehicle_due:')) return openPlanScreen('MiMotoHome')
    if (reminder.id.startsWith('payment_due:')) {
      // Grouped reminders can be sent a day before the due date stored in their id.
      const dueISO = reminder.id.slice('payment_due:'.length)
      return openTimeline({
        initialFilter: 'expense',
        initialRecordStatus: 'pending',
        initialRange: { startISO: dueISO, endISO: dueISO, scheduled: true },
      })
    }
    openPlan()
  }
  const backdropColor = safe.status === 'short' ? colors.warningContainer : colors.primaryContainer
  const layout = useAdaptiveLayout()
  const split = state.initialized && layout.supportsColumns
  const goals = (
    <GoalsSection
      onOpenGoals={() => openPlanScreen('MetasHome')}
      onOpenGoal={(goalId) => rootNavigation.navigate('MetaFormSheet', { goalId })}
      onCreateGoal={() => rootNavigation.navigate('MetaFormSheet')}
    />
  )
  const paddingTop = getFloatingHeaderContentOffset(
    insets.top,
    false,
    layout.headerMode === 'compact',
  )
  return (
    <View layout={{ flex: 1 }} style={{ background: colors.surface }}>
      <AdaptiveScrollColumns
        split={split}
        top={paddingTop}
        bottom={getFloatingBottomContentOffset(insets.bottom, layout.adaptive)}
        onScroll={header.onScroll}
        first={
          !state.initialized ? (
            <View
              layout={{
                paddingTop: layout.supportsColumns ? paddingTop + spacing.lg : paddingTop,
                paddingHorizontal: spacing.pageMargin,
                ...(layout.adaptive ? { alignSelf: 'center', width: '100%', maxWidth: 560 } : {}),
              }}
            >
              <EmptyStateCard
                title="Empieza con tus pagos"
                description="Dinos cuándo te pagan y cuánto tienes hoy. En menos de un minuto verás cuánto puedes gastar."
                icon={
                  <Icon
                    name="resumen"
                    layout={{ width: 22, height: 22 }}
                    style={{ tintColor: colors.primary }}
                  />
                }
                primaryAction={{
                  label: 'Configurar mis pagos',
                  onPress: () => rootNavigation.navigate('Onboarding'),
                }}
                secondaryAction={{
                  label: 'Explorar con datos de ejemplo',
                  onPress: () => loadSampleData(),
                }}
              />
            </View>
          ) : (
            <>
              <View
                style={{
                  background: backdropColor,
                  ...(split ? { cornerRadius: spacing.lg } : {}),
                }}
                layout={{
                  paddingTop: split ? 0 : paddingTop,
                  paddingHorizontal: spacing.lg + spacing.xs,
                }}
              >
                <SafeToSpendHero safe={safe} />
              </View>
              {split ? goals : null}
            </>
          )
        }
        second={
          state.initialized ? (
            <ConnectedSurface detached={split} backdropColor={backdropColor}>
              <AlertRow onOpenCommitment={openCommitment} onOpenTimeline={openTimeline} />
              <InboxRow onOpen={() => rootNavigation.navigate('BandejaSheet')} />
              <Agenda onOpenPlan={openPlan} onOpenCommitment={openCommitment} />
              {closing.pending && closing.summary !== null ? (
                <ClosingCard
                  summary={closing.summary}
                  title={`Cierra ${cycleCopy.demonstrative}`}
                  onOpen={() =>
                    navigation.navigate('CierreQuincenaSheet', {
                      periodKey: closing.summary!.periodKey,
                    })
                  }
                />
              ) : null}
              {!split ? (
                <>
                  <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                  {goals}
                </>
              ) : null}
              <View
                layout={{ height: 1, marginBottom: spacing.md }}
                style={{ background: colors.outlineVariant }}
              />
              <ReminderCard onOpen={openReminder} />
              <ActionRow
                title="Configurar recordatorios"
                icon="bell"
                onPress={() => rootNavigation.navigate('RecordatoriosSheet')}
              />
              <ActionRow
                title="Llegó un ingreso extra"
                icon="receivable"
                onPress={() => rootNavigation.navigate('PlanPrimaSheet')}
              />
              <Text
                {...typography.bodySm}
                layout={{ marginTop: spacing.lg }}
                color={colors.onSurfaceVariant}
                textAlign="center"
              >
                Todo se guarda en tu teléfono. Sin cuentas bancarias ni contraseñas.
              </Text>
            </ConnectedSurface>
          ) : null
        }
      />
      <FloatingHeader title="Hoy" scroll={header} />
    </View>
  )
}

export function HoyScreen() {
  return (
    <FocusedFinancialFreeze>
      <HoyScreenContent />
    </FocusedFinancialFreeze>
  )
}
