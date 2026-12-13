import { SharedElement, useNavigation } from 'nitro-ui-navigation'
import {
  ScrollView,
  ScrollViewContent,
  Text,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { HeroChartBackground } from '../../components/HeroChartBackground'
import {
  AnimatedHeight,
  Badge,
  Button,
  Card,
  EmptyStateCard,
  EnteringView,
  FloatingHeader,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  QUICK_ADD_CONTENT_INSET,
  QuickAddFab,
  useDisclosureChevron,
} from '../../components/ui'
import { ProgressBar } from '../../components/ui/ProgressBar'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import type { ClosingSummary } from '../../domain/closing'
import type { Commitment } from '../../domain/commitments'
import { addDaysISO, formatCOP, formatSpanishDate } from '../../domain/format'
import type { GoalProgress } from '../../domain/goals'
import { projectedChartSeries } from '../../domain/homeWidget'
import { payCycleCopy } from '../../domain/payCycle'
import type {
  HoyStackParamList,
  RootStackParamList,
  StackNavigationProp,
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
    { label: 'Tienes en tus cuentas', value: totalBalance },
    { label: 'Apartado para metas', value: -goalReserved },
    { label: 'Tu colchón', value: -floor },
    { label: 'Pagos antes del próximo pago', value: -committed },
    { label: 'Disponible', value: available },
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
            numberOfLines={1}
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

function SafeToSpendCard() {
  const safe = useSafeToSpend()
  const payCycle = usePayCycle()
  const projection = useProjection()
  const todayISO = useTodayISO()
  const { colors, fonts, spacing, typography } = useTheme()
  const [showBreakdown, setShowBreakdown] = useState(false)
  const [breakdownMounted, setBreakdownMounted] = useState(false)
  const chevronRef = useRef<ViewRef | null>(null)
  useDisclosureChevron(chevronRef, showBreakdown)
  // HeroBreakdown is fixed-structure (divider + five single-line rows), so its
  // height is deterministic from tokens (§4.7 AnimatedHeight): top padding,
  // the divider, container gaps and rows at bodySm line height, plus one
  // spacing.md spacer that travels inside the animated height (the render
  // below cancels the card gap with a negative margin so it never pops).
  // Keep the row count in sync with the rows array in HeroBreakdown.
  const breakdownHeight =
    spacing.md + 1 + 5 * spacing.sm + 5 * typography.bodySm.lineHeight + spacing.md
  const toggleBreakdown = () => {
    const next = !showBreakdown
    setShowBreakdown(next)
    if (next) setBreakdownMounted(true)
  }
  const isShort = safe.status === 'short'
  const title = paydayCopy(safe.daysUntilNextPayday, payCycle.nextPaydayISO)
  // Same wave the home-screen widget draws: projected totals today -> payday.
  const chartValues = useMemo(
    () => projectedChartSeries(projection.points, todayISO, payCycle.nextPaydayISO),
    [projection.points, todayISO, payCycle.nextPaydayISO],
  )
  const chartTone = isShort
    ? colors.error
    : safe.status === 'tight'
      ? colors.warning
      : colors.primary
  // The wave band sits at the bottom of the amount row: it starts at 75% of
  // the amount line height (near the digits' baseline — the user asked for
  // the wave flush with the bottom of the balance, not crossing mid-glyph)
  // and ends just below the row, inside the gap above the body copy. Fill
  // closes to the hero section bottom; chart padding is near zero.
  const chartPlotTop =
    spacing.xl +
    typography.labelMd.lineHeight +
    spacing.xxs +
    spacing.xxs +
    typography.displayLg.lineHeight * 0.75
  const chartPlotHeight = Math.max(16, typography.displayLg.lineHeight * 0.45)

  return (
    <Card
      variant={isShort ? 'warning' : 'surface'}
      padding={spacing.xl}
      layout={{ gap: spacing.md, paddingBottom: spacing.md }}
    >
      <View layout={{ gap: spacing.md, position: 'relative' }}>
        {/* The chart backgrounds the hero section only (amount, copy, chips,
            button): it bleeds to the card edges on top/sides and its fill
            closes below the button — at the card bottom (reduced bottom
            padding) when collapsed, right at the breakdown divider when
            expanded. The breakdown stays outside the chart on purpose. */}
        <View
          isUserInteractionEnabled={false}
          layout={{
            position: 'absolute',
            top: -spacing.xl,
            left: -spacing.xl,
            right: -spacing.xl,
            bottom: showBreakdown ? -spacing.xl : -spacing.md,
          }}
        >
          <HeroChartBackground
            values={chartValues}
            tone={chartTone}
            plotTop={chartPlotTop}
            plotHeight={chartPlotHeight}
          />
        </View>
        <View layout={{ gap: spacing.xxs }}>
          <Text
            color={isShort ? colors.onWarningContainer : colors.onSurfaceVariant}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
            numberOfLines={1}
          >
            {title}
          </Text>
          <View layout={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm }}>
            <Text
              color={isShort ? colors.onWarningContainer : colors.onSurface}
              font={fonts.tabularBold}
              fontSize={typography.displayLg.fontSize}
              lineHeight={typography.displayLg.lineHeight}
              numberOfLines={1}
            >
              {formatCOP(Math.max(0, safe.perDay))}
            </Text>
            <Text
              color={isShort ? colors.onWarningContainer : colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              layout={{ paddingBottom: 4 }}
            >
              /día
            </Text>
          </View>
        </View>

        <Text
          color={isShort ? colors.onWarningContainer : colors.onSurface}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
        >
          {isShort
            ? `Te faltan ${formatCOP(Math.abs(safe.available))} para cubrir tus pagos y tu colchón.`
            : 'Es lo que puedes gastar sin comprometer tus pagos ni tu colchón.'}
        </Text>

        <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          <Badge
            label={`Total ${formatCOP(safe.totalBalance, { compact: true })}`}
            tone="neutral"
            size="sm"
          />
          {safe.goalReserved > 0 ? (
            <Badge
              label={`Apartado ${formatCOP(safe.goalReserved, { compact: true })}`}
              tone="primary"
              size="sm"
            />
          ) : null}
          {safe.committed > 0 ? (
            <Badge
              label={`Pagos ${formatCOP(safe.committed, { compact: true })}`}
              tone={isShort ? 'error' : 'neutral'}
              size="sm"
            />
          ) : null}
        </View>

        <Button
          accessibilityLabel={showBreakdown ? 'Ocultar desglose' : 'Ver desglose'}
          variant="ghost"
          size="sm"
          leftIcon={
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
          layout={{ minHeight: 32, paddingVertical: 2 }}
        />
      </View>

      {/* marginTop cancels the card gap while mounted so it never pops in
          or out; the top spacing travels inside the animated height (§4.7). */}
      {breakdownMounted ? (
        <View layout={{ marginTop: -spacing.md }}>
          <AnimatedHeight
            targetHeight={showBreakdown ? breakdownHeight : 0}
            closing={!showBreakdown}
            onSettled={() => {
              if (!showBreakdown) setBreakdownMounted(false)
            }}
          >
            <EnteringView>
              <View layout={{ paddingTop: spacing.md }}>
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
        </View>
      ) : null}
    </Card>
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
        layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 }}
      >
        <View layout={{ width: 48 }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            fontWeight={typography.labelSm.fontWeight}
            numberOfLines={1}
          >
            {commitmentDateLabel(commitment.dateISO, todayISO)}
          </Text>
        </View>
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              fontWeight={typography.titleMd.fontWeight}
              numberOfLines={1}
              layout={{ flexShrink: 1 }}
            >
              {commitment.title}
            </Text>
            {commitment.status === 'overdue' ? (
              <Badge label="Atrasado" tone="error" size="sm" />
            ) : null}
          </View>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            numberOfLines={1}
          >
            {commitment.category}
          </Text>
        </View>
        <Text
          color={commitment.direction === 'in' ? colors.primary : colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          numberOfLines={1}
        >
          {signedCommitmentAmount(commitment)}
        </Text>
      </View>
    </SharedElement>
  )
}

function UpcomingCard({
  onOpenPlan,
  onShareIncome,
  onOpenCommitment,
}: {
  onOpenPlan: () => void
  onShareIncome: () => void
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
    .slice(0, 5)

  return (
    <Card
      variant="surface"
      padding={spacing.lg}
      layout={{ gap: spacing.md, paddingTop: spacing.md }}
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
        >
          Lo que viene
        </Text>
        <Button title="Ver plan" variant="ghost" size="sm" onPress={onOpenPlan} />
      </View>

      {upcoming.length === 0 ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
        >
          Nada pendiente por ahora. Buen momento para adelantar una meta.
        </Text>
      ) : (
        <View layout={{ gap: spacing.xs }}>
          {upcoming.map((commitment, index) => (
            <View key={commitment.key}>
              <UpcomingRow commitment={commitment} todayISO={todayISO} onOpen={onOpenCommitment} />
              {index < upcoming.length - 1 ? (
                <View
                  layout={{ height: 1, marginVertical: spacing.xs }}
                  style={{ background: colors.outlineVariant }}
                />
              ) : null}
            </View>
          ))}
        </View>
      )}

      <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
      <Button title="Llegó un ingreso extra" variant="ghost" size="sm" onPress={onShareIncome} />
    </Card>
  )
}

function GoalRow({ progress }: { progress: GoalProgress }) {
  const { colors, spacing, typography } = useTheme()
  const tone = progress.onTrack ? 'primary' : 'warning'
  return (
    <View layout={{ gap: spacing.xs }}>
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
          numberOfLines={1}
          layout={{ flex: 1 }}
        >
          {progress.goal.title}
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.labelSm.fontSize}
          lineHeight={typography.labelSm.lineHeight}
          numberOfLines={1}
        >
          {formatCOP(progress.saved, { compact: true })} /{' '}
          {formatCOP(progress.target, { compact: true })}
        </Text>
      </View>
      <ProgressBar value={progress.progress} tone={tone} />
      {progress.requiredPerPayday !== null && progress.remaining > 0 ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
        >
          {progress.vehicleAdvice ??
            (progress.paydaysRemaining !== null && progress.paydaysRemaining > 0
              ? `Aparta ${formatCOP(progress.requiredPerPayday)} por pago para llegar a tiempo.`
              : `Necesitas ${formatCOP(progress.remaining)} para completarla.`)}
        </Text>
      ) : null}
    </View>
  )
}

function GoalsCard({
  onOpenGoals,
  onCreateGoal,
}: {
  onOpenGoals: () => void
  onCreateGoal: () => void
}) {
  const goals = useGoalProgress()
  const { colors, spacing, typography } = useTheme()
  const visible = goals.slice(0, 2)

  return (
    <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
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
        >
          Tus metas
        </Text>
        {goals.length > 0 ? (
          <Button title="Ver todas" variant="ghost" size="sm" onPress={onOpenGoals} />
        ) : null}
      </View>

      {visible.length === 0 ? (
        <>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            Una meta convierte tu ahorro en un plan con fecha.
          </Text>
          <Button title="Crear mi primera meta" variant="tonal" size="sm" onPress={onCreateGoal} />
        </>
      ) : (
        <View layout={{ gap: spacing.md }}>
          {visible.map((progress) => (
            <GoalRow key={progress.goal.id} progress={progress} />
          ))}
          <Button title="Nueva meta" variant="secondary" size="sm" onPress={onCreateGoal} />
        </View>
      )}
    </Card>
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
    <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.sm }}>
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

function AlertCard({ onOpenPlan }: { onOpenPlan: () => void }) {
  const projection = useProjection()
  const commitments = useCommitments()
  const { colors, spacing, typography } = useTheme()
  const overdue = commitments.filter(
    (commitment) => commitment.status === 'overdue' && commitment.direction === 'out',
  )
  const breach = projection.floorBreaches[0]

  if (overdue.length === 0 && breach === undefined) return null

  return (
    <Card variant="warning" padding={spacing.lg} layout={{ gap: spacing.sm }}>
      <Text
        color={colors.onWarningContainer}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        fontWeight={typography.titleMd.fontWeight}
      >
        {overdue.length > 0
          ? `Tienes ${overdue.length} pago${overdue.length === 1 ? '' : 's'} atrasado${overdue.length === 1 ? '' : 's'}`
          : 'Tu saldo cae bajo el colchón'}
      </Text>
      <Text
        color={colors.onWarningContainer}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
      >
        {overdue.length > 0
          ? 'Revísalos en tu plan para no sumar intereses ni mora.'
          : `El ${formatSpanishDate(breach!.dateISO, 'short')} te faltarían ${formatCOP(breach!.deficit)} para mantener tu colchón.`}
      </Text>
      <Button title="Ver plan" variant="secondary" size="sm" onPress={onOpenPlan} />
    </Card>
  )
}

function BandejaCard({ onOpen }: { onOpen: () => void }) {
  const { unseenCount } = useInbox()
  const { colors, radii, spacing, typography } = useTheme()
  if (unseenCount <= 0) return null

  const statusCopy = unseenCount === 1 ? '1 mensaje sin leer' : `${unseenCount} mensajes sin leer`

  return (
    <Card
      variant="surface"
      padding={spacing.lg}
      onPress={onOpen}
      accessibilityLabel={`Bandeja. ${statusCopy}. Revisar mensajes.`}
    >
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <View
          layout={{
            width: 44,
            height: 44,
            alignItems: 'center',
            justifyContent: 'center',
          }}
          style={{ background: colors.primaryContainer, cornerRadius: radii.lg }}
        >
          <Icon
            name="mail"
            layout={{ width: 22, height: 22 }}
            style={{ tintColor: colors.primary }}
          />
        </View>
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            numberOfLines={1}
          >
            Bandeja
          </Text>
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
            <View
              layout={{ width: 7, height: 7 }}
              style={{ background: colors.primary, cornerRadius: radii.full }}
            />
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
            >
              {statusCopy}
            </Text>
          </View>
        </View>
        <View
          layout={{
            width: 36,
            height: 36,
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: 1,
          }}
          style={{ cornerRadius: radii.full, borderColor: colors.outlineVariant }}
        >
          <Icon
            name="arrow"
            layout={{ width: 18, height: 18 }}
            style={{ tintColor: colors.onSurfaceVariant }}
          />
        </View>
      </View>
    </Card>
  )
}

function ReminderCard() {
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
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
      onPress={() => rootNavigation.navigate('RecordatoriosSheet')}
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

function AssistantPill({ onPress }: { onPress: () => void }) {
  const { colors, spacing, typography } = useTheme()
  return (
    <Card variant="low" padding={spacing.lg} onPress={onPress} layout={{ gap: spacing.xxs }}>
      <Text
        color={colors.onSurface}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        fontWeight={typography.titleMd.fontWeight}
      >
        Pregúntale a tu plata
      </Text>
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
      >
        «¿Me alcanza para esto?» · «¿Qué viene?» · «¿Cuánto debo?»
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
  const { loadSampleData } = useFinancialActions()
  const insets = useSafeAreaInsets()
  const { colors, spacing, typography } = useTheme()

  const openPlan = () => {
    const navigateNested = rootNavigation.navigate as unknown as (
      name: string,
      params: unknown,
    ) => void
    navigateNested('MainTabs', { screen: 'PlanTab', params: { screen: 'PlanHome' } })
  }

  const openGoals = () => {
    const navigateNested = rootNavigation.navigate as unknown as (
      name: string,
      params: unknown,
    ) => void
    navigateNested('MainTabs', { screen: 'PlanTab', params: { screen: 'PlanHome' } })
  }

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      <ScrollView showsVerticalScrollIndicator={false}>
        <ScrollViewContent
          layout={{
            paddingHorizontal: spacing.pageMargin,
            paddingTop: getFloatingHeaderContentOffset(insets.top),
            paddingBottom: getFloatingBottomContentOffset(insets.bottom) + QUICK_ADD_CONTENT_INSET,
            gap: spacing.lg,
          }}
        >
          {!state.initialized ? (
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
          ) : (
            <>
              <SafeToSpendCard />
              <BandejaCard onOpen={() => rootNavigation.navigate('BandejaSheet')} />
              <UpcomingCard
                onOpenPlan={openPlan}
                onShareIncome={() => rootNavigation.navigate('PlanPrimaSheet')}
                onOpenCommitment={(occurrenceKey) =>
                  navigation.navigate('MovimientoDetalle', { occurrenceKey })
                }
              />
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
              <GoalsCard
                onOpenGoals={openGoals}
                onCreateGoal={() => rootNavigation.navigate('MetaFormSheet')}
              />
              <AlertCard onOpenPlan={openPlan} />
              <ReminderCard />
              <AssistantPill onPress={() => rootNavigation.navigate('Asistente')} />
              <Button
                title="Recordatorios"
                variant="ghost"
                size="sm"
                onPress={() => rootNavigation.navigate('RecordatoriosSheet')}
              />
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                textAlign="center"
              >
                Todo se guarda en tu teléfono. Sin cuentas bancarias ni contraseñas.
              </Text>
            </>
          )}
        </ScrollViewContent>
      </ScrollView>
      <QuickAddFab />
      <FloatingHeader title="Hoy" />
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
