import { BackupFiles } from 'app-backupfiles'
import { Platform } from 'nitro-ui-core'
import { SharedElement, useNavigation } from 'nitro-ui-navigation'
import {
  type Animator,
  GestureRecognizerState,
  PanGestureRecognizer,
  type ScrollEvent,
  Text,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import {
  memo,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { describeBackupFileError } from '../../components/backupError'
import {
  Badge,
  Button,
  Card,
  EmptyStateCard,
  FloatingHeader,
  FloatingPill,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  ProgressBar,
  SettingsRow,
  useScrollingHeader,
} from '../../components/ui'
import { AdaptiveScrollColumns, useAdaptiveLayout } from '../../components/ui/Adaptive'
import { useMagdalenaEnabled, useMagdalenaScroll } from '../../components/ui/Magdalena'
import { ConnectedSurface, IconTile, movementIcon } from '../../components/ui/TabSurface'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import {
  buildBusinessMonthCsv,
  computeBusinessMonthSummary,
  formatBusinessMonthText,
} from '../../domain/businessSummary'
import type { Commitment } from '../../domain/commitments'
import { addDaysISO, formatCOP, formatSpanishDate } from '../../domain/format'
import type { GoalProgress } from '../../domain/goals'
import { previousCycleLabel } from '../../domain/payCycle'
import { pocketDisplayLabelById } from '../../domain/pockets'
import type { Reminder } from '../../domain/reminders'
import { createHapticRamp } from '../../native/hapticRamp'
import { hapticImpact, hapticNotification, hapticSelection } from '../../native/haptics'
import { markExplicitSubPageNavigation } from '../../navigation/tabReset'
import type {
  HoyStackParamList,
  PlanStackParamList,
  RootStackParamList,
  StackNavigationProp,
  TimelineFilterParams,
} from '../../navigation/types'
import { useScreenFocused } from '../../navigation/useScreenFocused'
import { afterFirstPaint } from '../../state/afterFirstPaint'
import { useOptionalBusinessPayrollSummary } from '../../state/businessPayrollSelectors'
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
  useFinancialFlags,
  useFinancialPreferences,
  useFinancialSimulation,
  useFinancialState,
  useGoalProgress,
  useHorizonDays,
  useLedger,
  usePayCycle,
  usePocketAvailability,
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
import { useProfileRegistry } from '../../state/ProfileStore'
import { copyTextToClipboard } from '../../state/pocketQrFiles'
import { useReceipts } from '../../state/ReceiptStore'
import { useTheme } from '../../theme/tokens'
import { PaymentWarning } from './PaymentHistogram'
import { firstUnfundedPayments, paymentHistogram } from './paymentHistogramModel'
import {
  canStartPullToExpand,
  PULL_MAX_HERO_OFFSET,
  PULL_MAX_SURFACE_OFFSET,
  pullToExpandOffset,
  pullToExpandProgress,
  pullToExpandRampTuning,
  shouldBeginPullToExpand,
  shouldCommitPullToExpand,
  shouldTriggerIOSOverscrollPull,
} from './pullToExpandGesture'
import { SpendingHero } from './SpendingHero'
import { todayActivity, todayAgenda } from './todayActivity'

function commitmentDateLabel(dateISO: string, todayISO: string): string {
  if (dateISO === todayISO) return 'Hoy'
  return formatSpanishDate(dateISO, 'short')
}

function signedCommitmentAmount(commitment: Commitment): string {
  return formatCOP(commitment.direction === 'out' ? -commitment.amount : commitment.amount, {
    signed: true,
  })
}

function ActivityRow({
  commitment,
  todayISO,
  onOpen,
  account,
  confirmIncome,
}: {
  commitment: Commitment
  todayISO: string
  onOpen: (occurrenceKey: string) => void
  account?: string
  confirmIncome?: boolean
}) {
  const { colors, spacing, typography, fonts, fontScale } = useTheme()
  const amount = signedCommitmentAmount(commitment)
  const stacked = amount.length * fontScale > 12 || fontScale > 1.2
  const subtitle = confirmIncome
    ? 'Confirmar ingreso'
    : (account ?? commitmentDateLabel(commitment.scheduledDateISO, todayISO))
  const handleOpen = useCallback(() => onOpen(commitment.key), [commitment.key, onOpen])
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: handleOpen,
    pressedScale: 0.985,
  })
  useAccessibility(
    viewRef,
    [
      commitment.title,
      subtitle,
      commitment.category,
      amount,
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
            color={
              confirmIncome
                ? colors.primary
                : commitment.status === 'overdue'
                  ? colors.error
                  : colors.onSurfaceVariant
            }
          >
            {commitment.status === 'overdue' ? 'Atrasado · ' : ''}
            {subtitle}
          </Text>
          {stacked ? (
            <Text {...typography.titleMd} font={fonts.tabularRegular} color={colors.onSurface}>
              {amount}
            </Text>
          ) : null}
        </View>
        {stacked ? null : (
          <Text
            {...typography.titleMd}
            font={fonts.tabularRegular}
            color={commitment.direction === 'in' ? colors.positive : colors.onSurface}
          >
            {amount}
          </Text>
        )}
      </View>
    </SharedElement>
  )
}

function usePaymentAgenda(byPocket: ReturnType<typeof usePocketAvailability>) {
  const commitments = useCommitments()
  const todayISO = useTodayISO()
  const cycle = usePayCycle()
  const projection = useProjection()
  const unfunded = useMemo(() => firstUnfundedPayments(byPocket), [byPocket])
  const histogram = useMemo(
    () =>
      projection.error
        ? null
        : paymentHistogram(commitments, cycle, todayISO, projection.floorBreaches, unfunded),
    [commitments, cycle, todayISO, projection, unfunded],
  )
  const [selectedDate, setSelectedDate] = useState<string>()
  const selectDay = useCallback(
    (next?: string) => {
      if ((next ?? undefined) === (selectedDate ?? undefined)) return
      hapticSelection()
      setSelectedDate(next)
    },
    [selectedDate],
  )
  const selectedIndex = histogram?.days.findIndex((day) => day.dateISO === selectedDate) ?? -1
  const selected = histogram?.days[selectedIndex]
  return useMemo(
    () => ({
      commitments,
      todayISO,
      cycle,
      unfunded,
      histogram,
      selectedIndex,
      selected,
      selectDay,
    }),
    [commitments, todayISO, cycle, unfunded, histogram, selectedIndex, selected, selectDay],
  )
}

// Nitro applies layout before layout effects. A short or unmeasured agenda
// must reveal the rest synchronously, before Android draws the first frame.
function AgendaTail({
  anchor,
  children,
}: {
  anchor: RefObject<ViewRef | null>
  children: ReactNode
}) {
  const { height, isCompactPortrait } = useAdaptiveLayout()
  const [ready, setReady] = useState(Platform.OS !== 'android' || !isCompactPortrait)
  useLayoutEffect(() => {
    if (ready) return
    const frame = anchor.current?.getFrameInWindow()
    if (
      isCompactPortrait &&
      height > 0 &&
      frame &&
      frame.height > 0 &&
      frame.y + frame.height >= height
    ) {
      return afterFirstPaint(() => setReady(true))
    }
    setReady(true)
  }, [anchor, height, isCompactPortrait, ready])
  return ready ? children : null
}

const Agenda = memo(function Agenda({
  anchor,
  payments,
  hideBusinessPayroll = false,
  onOpenHistory,
  onOpenPlan,
  onOpenCommitment,
}: {
  anchor: RefObject<ViewRef | null>
  payments: ReturnType<typeof usePaymentAgenda>
  hideBusinessPayroll?: boolean
  onOpenHistory: () => void
  onOpenPlan: () => void
  onOpenCommitment: (occurrenceKey: string) => void
}) {
  const { commitments, todayISO, cycle, unfunded, histogram, selectedIndex, selected, selectDay } =
    payments
  const state = useFinancialState()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const recent = useMemo(
    () => todayActivity(state, commitments, todayISO),
    [state, commitments, todayISO],
  )
  const { colors, spacing, typography } = useTheme()
  const { salary, upcoming, later } = useMemo(
    () => todayAgenda(commitments, cycle, todayISO, { hideBusinessPayroll }),
    [commitments, cycle, todayISO, hideBusinessPayroll],
  )
  const firstRisk = histogram?.days.find((day) => day.breach || day.pocketShortfall)
  const rows = selected?.payments ?? upcoming
  const fundingHint = (item: Commitment) => {
    if (unfunded.has(item.key))
      return `${commitmentDateLabel(item.scheduledDateISO, todayISO)} · Saldo insuficiente en ${pocketDisplayLabelById(state, item.pocketId)}`
  }
  const paymentCount =
    rows.length === 0
      ? 'Sin pagos pendientes'
      : rows.length === 1
        ? '1 pago pendiente'
        : `${rows.length} pagos pendientes`
  const agendaTitle =
    selected || histogram
      ? paymentCount
      : cycle.source === 'estimated'
        ? 'Próximos movimientos'
        : cycle.nextPaydayISO === todayISO
          ? 'Pendiente hoy'
          : `Hasta el ${formatSpanishDate(cycle.nextPaydayISO, 'short')}`
  const recentActivity =
    recent.length > 0 ? (
      <View layout={{ paddingBottom: spacing.md }}>
        <Text
          {...typography.headlineMd}
          color={colors.onSurface}
          layout={{ paddingBottom: spacing.xs }}
        >
          Actividad de hoy
        </Text>
        {recent.map(({ commitment, account, debtorKey }) => (
          <ActivityRow
            key={commitment.key}
            commitment={commitment}
            todayISO={todayISO}
            account={account}
            onOpen={(key) => {
              if (commitment.source !== 'receivable') return onOpenCommitment(key)
              if (debtorKey) {
                markExplicitSubPageNavigation()
                const target = {
                  screen: 'PlanTab' as const,
                  params: {
                    screen: 'PorCobrarDeudor',
                    params: { debtorKey },
                    initial: false,
                    pop: true,
                  },
                }
                rootNavigation.navigate('MainTabs', target)
              } else if (commitment.receivableId) {
                rootNavigation.navigate('PorCobrarCuentaSheet', {
                  receivableId: commitment.receivableId,
                })
              } else onOpenHistory()
            }}
          />
        ))}
      </View>
    ) : null
  return (
    <View ref={anchor} layout={{ paddingBottom: spacing.md }}>
      {salary ? (
        <ActivityRow
          commitment={salary}
          todayISO={todayISO}
          confirmIncome
          onOpen={() =>
            rootNavigation.navigate('MarcarPagoSheet', {
              occurrenceKey: salary.key,
              fallbackTitle: salary.title,
              fallbackAmount: salary.amount,
              fallbackDateISO: salary.scheduledDateISO,
            })
          }
        />
      ) : null}
      {!histogram ? recentActivity : null}
      {upcoming.length > 0 ? (
        <>
          <View
            layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <Text
              {...(histogram ? typography.titleMd : typography.headlineMd)}
              layout={{ flex: 1 }}
              color={colors.onSurface}
            >
              {agendaTitle}
            </Text>
            {selected && histogram
              ? ([-1, 1] as const).map((step) => {
                  const target = histogram.days[selectedIndex + step]
                  return (
                    <Button
                      key={step}
                      variant="ghost"
                      size="sm"
                      accessibilityLabel={step < 0 ? 'Día anterior' : 'Día siguiente'}
                      disabled={!target}
                      onPress={() => selectDay(target?.dateISO)}
                      layout={{ width: 44, minHeight: 44, paddingHorizontal: 0 }}
                      leftIcon={
                        <Icon
                          name="arrow"
                          layout={{ width: spacing.lg, height: spacing.lg }}
                          style={{ rotate: step < 0 ? 180 : 0, tintColor: colors.primary }}
                        />
                      }
                    />
                  )
                })
              : null}
            <Button
              title={selected ? 'Ver todos' : 'Ver plan'}
              variant="ghost"
              size="sm"
              layout={{ minHeight: 44, paddingHorizontal: 0 }}
              onPress={selected ? () => selectDay(undefined) : onOpenPlan}
            />
          </View>
          {selected?.breach ? (
            <PaymentWarning day={selected} />
          ) : !selected && firstRisk ? (
            <PaymentWarning day={firstRisk} onSelect={selectDay} />
          ) : null}
          {rows.map((commitment) => (
            <ActivityRow
              key={commitment.key}
              account={fundingHint(commitment)}
              commitment={commitment}
              todayISO={todayISO}
              onOpen={onOpenCommitment}
            />
          ))}
        </>
      ) : salary ? null : later ? (
        <ActionRow title="Ver próximos movimientos" icon="calendar" onPress={onOpenPlan} />
      ) : (
        <ActionRow
          title="Programar un pago"
          icon="calendar"
          onPress={() => rootNavigation.navigate('MovimientoFormSheet', {})}
        />
      )}
      {histogram ? recentActivity : null}
    </View>
  )
})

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
}: {
  onOpenGoals: () => void
  onOpenGoal: (goalId: string) => void
}) {
  const goals = useGoalProgress().filter((progress) => progress.goal.status === 'active')
  const { colors, spacing, typography } = useTheme()
  if (!goals.length) return null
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
        <Button
          title="Ver metas"
          variant="ghost"
          size="sm"
          layout={{ minHeight: 44, paddingHorizontal: 0 }}
          onPress={onOpenGoals}
        />
      </View>
      {goals.slice(0, 2).map((progress) => (
        <GoalRow
          key={progress.goal.id}
          progress={progress}
          onPress={() => onOpenGoal(progress.goal.id)}
        />
      ))}
    </View>
  )
}

function AlertRow({
  onOpenCommitment,
  onOpenTimeline,
  shortfall,
}: {
  shortfall: boolean
  onOpenCommitment: (occurrenceKey: string) => void
  onOpenTimeline: (params: TimelineFilterParams) => void
}) {
  const projection = useProjection()
  const todayISO = useTodayISO()
  const commitments = useCommitments()
  const { colors, spacing, typography } = useTheme()
  const overdue = useMemo(
    () =>
      commitments.filter(
        (commitment) => commitment.status === 'overdue' && commitment.direction === 'out',
      ),
    [commitments],
  )
  const cycle = usePayCycle()
  const firstBreach = projection.floorBreaches[0]
  const breach =
    !shortfall &&
    firstBreach &&
    firstBreach.dateISO <=
      (cycle.source === 'estimated' ? addDaysISO(todayISO, 7) : cycle.nextPaydayISO)
      ? firstBreach
      : undefined

  if (overdue.length === 0 && breach === undefined) return null

  const title = overdue.length
    ? `Tienes ${overdue.length} pago${overdue.length === 1 ? '' : 's'} atrasado${overdue.length === 1 ? '' : 's'}`
    : 'Tu saldo podría quedarse corto'
  const detail =
    !overdue.length && breach
      ? `El ${formatSpanishDate(breach.dateISO, 'short')} te faltarían ${formatCOP(breach.deficit)}.`
      : overdue.length === 1
        ? overdue[0]!.title
        : 'Revisa tus pagos atrasados.'
  const openAlert = () => {
    if (overdue.length === 1 && overdue[0]!.source !== 'debt') {
      onOpenCommitment(overdue[0]!.key)
    } else if (overdue.length > 0) {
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
      layout={{ height: undefined, minHeight: 56, gap: spacing.md }}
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

function PendingReviewRows({
  onOpenInbox,
  onOpenReceipts,
}: {
  onOpenInbox: () => void
  onOpenReceipts: () => void
}) {
  const { pendingCount } = useInbox()
  const { openCount } = useReceipts()
  const { colors, spacing } = useTheme()
  if (pendingCount <= 0 && openCount <= 0) return null
  return (
    <View layout={{ gap: spacing.md, marginBottom: spacing.md }}>
      {pendingCount > 0 ? (
        <ActionRow
          title="Bandeja"
          icon="mail"
          detail={pendingCount === 1 ? '1 mensaje bancario' : `${pendingCount} mensajes bancarios`}
          onPress={onOpenInbox}
        />
      ) : null}
      {openCount > 0 ? (
        <ActionRow
          title="Comprobantes"
          icon="receipt"
          detail={`${openCount} ${openCount === 1 ? 'pendiente' : 'pendientes'}`}
          onPress={onOpenReceipts}
        />
      ) : null}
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
    (reminder) =>
      (reminder.kind === 'card_cutoff' || reminder.id.startsWith('vehicle_due:')) &&
      reminder.dateISO <= addDaysISO(todayISO, 1),
  )
  if (next === undefined) return null

  return (
    <Card
      variant="low"
      padding={spacing.lg}
      layout={{ gap: spacing.xxs }}
      onPress={() => onOpen(next)}
      accessibilityLabel={`Próximo recordatorio: ${next.title}. ${next.body}. ${formatSpanishDate(next.dateISO, 'short')}. Abrir`}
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
  const todayISO = useTodayISO()
  const profileName = useProfileName()
  const remindersEnabled = useFinancialPreferences().remindersEnabled
  const { isBusiness } = useProfileRegistry()
  const payrollSummary = useOptionalBusinessPayrollSummary(isBusiness)
  const businessMonth = useMemo(
    () => (isBusiness && state.initialized ? computeBusinessMonthSummary(state, todayISO) : null),
    [isBusiness, state, todayISO],
  )
  const closing = useClosingSummary()
  const cycle = usePayCycle()
  const safe = useSafeToSpend()
  const byPocket = usePocketAvailability()
  const payments = usePaymentAgenda(byPocket)
  const uncovered = byPocket.size > 1 ? [...byPocket].filter(([, row]) => row.remaining < 0) : []
  const insets = useSafeAreaInsets()
  const contentRef = useRef<ViewRef | null>(null)
  const { colors, motion, spacing } = useTheme()
  const [breakdownOpen, setBreakdownOpen] = useState(false)
  const canExpandBreakdown = state.initialized && safe.source !== 'estimated'
  const layout = useAdaptiveLayout()
  const split = state.initialized && layout.supportsColumns
  const scenic = useMagdalenaEnabled() && !split
  const header = useScrollingHeader(useMagdalenaScroll('hoy', scenic && state.initialized))

  const scrollYRef = useRef(0)
  const iosOverscrollArmedRef = useRef(true)
  const heroPullRef = useRef<ViewRef | null>(null)
  const surfacePullRef = useRef<ViewRef | null>(null)
  const agendaRef = useRef<ViewRef | null>(null)
  const heroAnimatorRef = useRef<Animator | null>(null)
  const surfaceAnimatorRef = useRef<Animator | null>(null)
  const canExpandRef = useRef(canExpandBreakdown)
  canExpandRef.current = canExpandBreakdown
  const breakdownOpenRef = useRef(breakdownOpen)
  breakdownOpenRef.current = breakdownOpen
  const splitRef = useRef(split)
  splitRef.current = split
  const motionRef = useRef(motion)
  motionRef.current = motion

  const [pullPan] = useState(() => (Platform.OS === 'android' ? new PanGestureRecognizer() : null))
  const [pullRamp] = useState(() => createHapticRamp({ threshold: 1, emit: hapticImpact }))
  const firstGestureRecognizers = useMemo(() => (pullPan ? [pullPan] : undefined), [pullPan])

  const stopPullAnimators = useCallback(() => {
    heroAnimatorRef.current?.stopAnimation(true)
    heroAnimatorRef.current = null
    surfaceAnimatorRef.current?.stopAnimation(true)
    surfaceAnimatorRef.current = null
  }, [])

  const applyPullOffset = useCallback((translationY: number) => {
    const heroOffset = pullToExpandOffset(translationY, PULL_MAX_HERO_OFFSET)
    heroPullRef.current?.setTranslation(0, heroOffset, 0)
    if (!splitRef.current) {
      const surfaceOffset = pullToExpandOffset(translationY, PULL_MAX_SURFACE_OFFSET)
      surfacePullRef.current?.setTranslation(0, surfaceOffset, 0)
    }
  }, [])

  const springPullBack = useCallback(() => {
    stopPullAnimators()
    const { surfaceEnter } = motionRef.current
    const hero = heroPullRef.current
    if (hero) {
      const animator = hero.animateSpring(surfaceEnter, 0.85, () => {
        hero.setTranslation(0, 0, 0)
      })
      heroAnimatorRef.current = animator
      animator.startAnimation()
    }
    const surface = surfacePullRef.current
    if (surface && !splitRef.current) {
      const animator = surface.animateSpring(surfaceEnter, 0.85, () => {
        surface.setTranslation(0, 0, 0)
      })
      surfaceAnimatorRef.current = animator
      animator.startAnimation()
    }
  }, [stopPullAnimators])

  const handleFirstScroll = useCallback((event: ScrollEvent) => {
    const offsetY = event.contentOffset.y
    scrollYRef.current = offsetY
    if (Platform.OS !== 'ios') return
    if (offsetY >= -1) {
      iosOverscrollArmedRef.current = true
      return
    }
    if (
      shouldTriggerIOSOverscrollPull(
        offsetY,
        iosOverscrollArmedRef.current,
        canExpandRef.current,
        breakdownOpenRef.current,
      )
    ) {
      iosOverscrollArmedRef.current = false
      hapticImpact('light')
      setBreakdownOpen(true)
    }
  }, [])

  useEffect(() => {
    if (!pullPan) return
    try {
      pullPan.minimumNumberOfTouches = 1
      pullPan.maximumNumberOfTouches = 1
      pullPan.gestureRecognizerShouldBegin = (recognizer, view) => {
        if (
          !canStartPullToExpand({
            enabled: canExpandRef.current,
            scrollY: scrollYRef.current,
            open: breakdownOpenRef.current,
          })
        ) {
          return false
        }
        const translation = recognizer.translation(view)
        const velocity = recognizer.velocity(view)
        return shouldBeginPullToExpand(translation.x, translation.y, velocity.x, velocity.y)
      }
      pullPan.onPan = (recognizer, view) => {
        const translation = recognizer.translation(view)
        if (
          recognizer.state === GestureRecognizerState.Began ||
          recognizer.state === GestureRecognizerState.Changed
        ) {
          if (recognizer.state === GestureRecognizerState.Began) {
            stopPullAnimators()
            pullRamp.reset(pullToExpandRampTuning())
          }
          pullRamp.update(pullToExpandProgress(translation.y))
          applyPullOffset(translation.y)
          return
        }
        if (recognizer.state === GestureRecognizerState.Ended) {
          const velocity = recognizer.velocity(view)
          pullRamp.update(pullToExpandProgress(translation.y))
          const detented = pullRamp.didDetent()
          pullRamp.reset()
          const commit = shouldCommitPullToExpand(translation.y, velocity.y, detented)
          springPullBack()
          if (commit && canExpandRef.current && !breakdownOpenRef.current) {
            if (!detented) hapticImpact('light')
            setBreakdownOpen(true)
          }
          return
        }
        if (
          recognizer.state === GestureRecognizerState.Cancelled ||
          recognizer.state === GestureRecognizerState.Failed
        ) {
          pullRamp.reset()
          springPullBack()
        }
      }
    } catch {
      // The renderer can release the recognizer between creation and setup.
    }
    return () => {
      stopPullAnimators()
      try {
        pullPan.dispose()
      } catch {
        // Already released by the renderer.
      }
    }
  }, [pullPan, pullRamp, stopPullAnimators, applyPullOffset, springPullBack])

  const openPlanScreen = useCallback(
    (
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
    },
    [rootNavigation],
  )

  const openPlan = useCallback(() => openPlanScreen('PlanHome'), [openPlanScreen])
  const openHistory = useCallback(() => navigation.navigate('Historial'), [navigation])
  const openCommitment = useCallback(
    (occurrenceKey: string) => navigation.navigate('MovimientoDetalle', { occurrenceKey }),
    [navigation],
  )
  const openTimeline = (params: TimelineFilterParams) =>
    openPlanScreen('LineaTemporalHome', { ...params, linkId: `hoy-${Date.now()}` })
  const openReminder = (reminder: Reminder) => {
    if (reminder.kind === 'card_cutoff') return openPlanScreen('DeudasHome')
    if (reminder.id.startsWith('vehicle_due:')) return openPlanScreen('MiMotoHome')
    openPlan()
  }
  const shortfall = safe.source === 'estimated' ? safe.totalBalance < 0 : safe.status === 'short'
  const backdropColor = scenic
    ? colors.canvas
    : shortfall
      ? colors.warningContainer
      : colors.primaryContainer
  const activeGoals = state.goals?.some((goal) => goal.status === 'active')
  const canAllocate = activeGoals || state.debts.some((debt) => debt.active && debt.balance > 0)
  const showClosing = cycle.source !== 'estimated' && closing.pending && closing.summary !== null
  const goals = activeGoals ? (
    <GoalsSection
      onOpenGoals={() => openPlanScreen('MetasHome')}
      onOpenGoal={(goalId) => rootNavigation.navigate('MetaFormSheet', { goalId })}
    />
  ) : null
  const paddingTop = getFloatingHeaderContentOffset(
    insets.top,
    false,
    layout.headerMode === 'compact',
  )
  return (
    <View layout={{ flex: 1 }} style={{ background: colors.canvas }}>
      <AdaptiveScrollColumns
        contentRef={contentRef}
        split={split}
        top={paddingTop}
        bottom={getFloatingBottomContentOffset(insets.bottom, layout.adaptive)}
        onScroll={header.onScroll}
        onFirstScroll={handleFirstScroll}
        firstGestureRecognizers={firstGestureRecognizers}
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
                title="¿Con cuánto empiezas?"
                description="Empieza con tu saldo de hoy. Puedes agregar tus pagos después."
                icon={
                  <Icon
                    name="resumen"
                    layout={{ width: 22, height: 22 }}
                    style={{ tintColor: colors.primary }}
                  />
                }
                primaryAction={{
                  label: 'Empezar',
                  onPress: () => rootNavigation.navigate('Onboarding'),
                }}
                secondaryAction={{
                  label: 'Ver un ejemplo',
                  onPress: () => rootNavigation.navigate('EjemploSheet'),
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
                  paddingTop: split || scenic ? 0 : paddingTop,
                  paddingHorizontal: scenic ? 0 : spacing.lg + spacing.xs,
                }}
              >
                <View ref={heroPullRef}>
                  <SpendingHero
                    scenic={scenic}
                    top={paddingTop}
                    onExpense={() =>
                      rootNavigation.navigate('MovimientoFormSheet', { recordedKind: 'expense' })
                    }
                    safe={safe}
                    chart={
                      payments.histogram
                        ? {
                            model: payments.histogram,
                            selected: payments.selected,
                            onSelect: payments.selectDay,
                          }
                        : undefined
                    }
                    breakdownOpen={breakdownOpen}
                    onBreakdownOpenChange={setBreakdownOpen}
                    pocketReview={
                      uncovered.length
                        ? uncovered.map(([id, row]) => (
                            <SettingsRow
                              key={id}
                              title={pocketDisplayLabelById(state, id)}
                              subtitle={
                                row.balance < 0
                                  ? `Saldo negativo · ${formatCOP(row.balance)}`
                                  : `Faltan ${formatCOP(-row.remaining)} para pagos`
                              }
                              isLast
                              onPress={() =>
                                rootNavigation.navigate('AjustarSaldoSheet', { pocketId: id })
                              }
                            />
                          ))
                        : undefined
                    }
                    onEditBalance={() => rootNavigation.navigate('AjustarSaldoSheet')}
                    onEditPayday={() =>
                      cycle.ruleId
                        ? rootNavigation.navigate('MovimientoFormSheet', { ruleId: cycle.ruleId })
                        : rootNavigation.navigate('DiasPagoSheet')
                    }
                  />
                </View>
              </View>
              {split ? goals : null}
            </>
          )
        }
        second={
          state.initialized ? (
            <ConnectedSurface
              detached={split}
              backdropColor={backdropColor}
              surfaceRef={surfacePullRef}
            >
              <AlertRow
                shortfall={shortfall}
                onOpenCommitment={openCommitment}
                onOpenTimeline={openTimeline}
              />
              {businessMonth && payrollSummary ? (
                <BusinessMonthResultSection
                  summary={businessMonth}
                  todayISO={todayISO}
                  businessName={profileName.trim() || 'Negocio'}
                  estimatedPila={payrollSummary.run.totalEmployerPila}
                  onOpenHistory={() => navigation.navigate('Historial')}
                />
              ) : null}
              {payrollSummary && payrollSummary.run.pendingCount > 0 ? (
                <View layout={{ paddingBottom: spacing.md }}>
                  <ActionRow
                    title="Nómina pendiente"
                    icon="briefcase"
                    detail={`${payrollSummary.run.pendingCount} por pagar · ${formatCOP(payrollSummary.run.totalPendingNet)}`}
                    onPress={() =>
                      rootNavigation.navigate('CorridaNominaSheet', {
                        periodKey: payrollSummary.currentPeriod.periodKey,
                      })
                    }
                  />
                </View>
              ) : null}
              <PendingReviewRows
                onOpenInbox={() => rootNavigation.navigate('BandejaSheet')}
                onOpenReceipts={() => rootNavigation.navigate('Comprobantes')}
              />
              <Agenda
                anchor={agendaRef}
                payments={payments}
                hideBusinessPayroll={(payrollSummary?.run.pendingCount ?? 0) > 0}
                onOpenHistory={openHistory}
                onOpenPlan={openPlan}
                onOpenCommitment={openCommitment}
              />
              {showClosing || remindersEnabled || canAllocate ? (
                <AgendaTail anchor={agendaRef}>
                  {showClosing && closing.summary ? (
                    <ActionRow
                      icon="calendarCheck"
                      title={`Revisa ${previousCycleLabel(cycle)}`}
                      detail={formatSpanishDate(closing.summary.endISO, 'short')}
                      onPress={() =>
                        navigation.navigate('CierreQuincenaSheet', {
                          periodKey: closing.summary!.periodKey,
                        })
                      }
                    />
                  ) : null}
                  {remindersEnabled ? <ReminderCard onOpen={openReminder} /> : null}
                  {!split ? goals : null}
                  {canAllocate ? (
                    <ActionRow
                      title="Repartir ingreso o saldo"
                      icon="receivable"
                      onPress={() => rootNavigation.navigate('PlanPrimaSheet')}
                    />
                  ) : null}
                </AgendaTail>
              ) : null}
            </ConnectedSurface>
          ) : null
        }
      />
      <FloatingHeader
        title={isBusiness ? profileName.trim() || 'Negocio' : 'Hoy'}
        scroll={header}
        blurSourceRef={contentRef}
        actions={
          state.initialized
            ? {
                items: [
                  {
                    id: 'history',
                    label: 'Historial',
                    icon: 'clock',
                    onPress: () => navigation.navigate('Historial'),
                  },
                ],
              }
            : undefined
        }
      />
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

function BusinessMonthResultSection({
  summary,
  todayISO,
  businessName,
  estimatedPila,
  onOpenHistory,
}: {
  summary: ReturnType<typeof computeBusinessMonthSummary>
  todayISO: string
  businessName: string
  estimatedPila: number
  onOpenHistory: () => void
}) {
  const { colors, spacing, typography, fonts } = useTheme()
  const marginTone = summary.operatingMargin >= 0 ? colors.positive : colors.error
  const monthName = formatSpanishDate(todayISO, 'monthYear').split(' ')[0]?.toLowerCase()
  const sectionTitle = monthName ? `Resultado de ${monthName}` : 'Resultado del mes'
  const [exportStatus, setExportStatus] = useState<{ message: string; isError?: boolean }>()
  const [exportBusy, setExportBusy] = useState(false)
  const filesRef = useRef<BackupFiles | null>(null)

  const handleCopySummary = async () => {
    const text = formatBusinessMonthText(summary, { businessName, estimatedPila })
    const ok = await copyTextToClipboard(text)
    hapticNotification(ok ? 'success' : 'error')
    setExportStatus({
      message: ok ? 'Resumen copiado para compartir.' : 'No se pudo copiar el resumen.',
      isError: !ok,
    })
  }

  const handleExportCsv = async () => {
    if (exportBusy) return
    setExportBusy(true)
    setExportStatus(undefined)
    try {
      if (filesRef.current === null) filesRef.current = new BackupFiles()
      if (typeof filesRef.current.exportCsv !== 'function') {
        hapticNotification('error')
        setExportStatus({
          message: 'Actualiza la app para guardar archivos CSV.',
          isError: true,
        })
        return
      }
      const { csv, suggestedFileName } = buildBusinessMonthCsv(summary, {
        businessName,
        estimatedPila,
      })
      const saved = await filesRef.current.exportCsv(csv, suggestedFileName)
      if (saved) hapticNotification('success')
      setExportStatus({
        message: saved ? 'Archivo CSV guardado.' : 'Exportación cancelada.',
      })
    } catch (cause) {
      hapticNotification('error')
      setExportStatus({
        message: describeBackupFileError(cause, 'write'),
        isError: true,
      })
    } finally {
      setExportBusy(false)
    }
  }

  return (
    <View layout={{ gap: spacing.sm, paddingBottom: spacing.lg }}>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        }}
      >
        <Text {...typography.headlineMd} color={colors.onSurface} layout={{ flex: 1 }}>
          {sectionTitle}
        </Text>
        <Button
          title="Ver historial"
          variant="ghost"
          size="sm"
          layout={{ minHeight: 44, paddingHorizontal: 0 }}
          onPress={onOpenHistory}
        />
      </View>
      {summary.movementCount === 0 ? (
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          Sin ventas ni gastos registrados este mes.
        </Text>
      ) : (
        <View layout={{ gap: spacing.sm }}>
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.sm,
              flexWrap: 'wrap',
            }}
          >
            <Text {...typography.headlineLg} color={marginTone} font={fonts.tabularBold}>
              {formatCOP(summary.operatingMargin, { signed: true })}
            </Text>
            {summary.marginPct !== null ? (
              <Badge
                label={`${summary.marginPct}% margen`}
                tone={summary.operatingMargin >= 0 ? 'positive' : 'error'}
                tabular
              />
            ) : null}
          </View>
          <View layout={{ flexDirection: 'row', gap: spacing.lg }}>
            <View layout={{ flex: 1, gap: spacing.xxs }}>
              <Text {...typography.labelSm} color={colors.onSurfaceVariant}>
                Ingresos
              </Text>
              <Text {...typography.titleMd} color={colors.onSurface} font={fonts.tabularBold}>
                {formatCOP(summary.income)}
              </Text>
            </View>
            <View layout={{ flex: 1, gap: spacing.xxs }}>
              <Text {...typography.labelSm} color={colors.onSurfaceVariant}>
                Gastos
              </Text>
              <Text {...typography.titleMd} color={colors.onSurface} font={fonts.tabularBold}>
                {formatCOP(summary.expense)}
              </Text>
            </View>
          </View>
          {summary.payrollExpense > 0 ? (
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: spacing.sm,
              }}
            >
              <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                Nómina pagada
              </Text>
              <Text {...typography.bodySm} color={colors.onSurface} font={fonts.tabularBold}>
                {formatCOP(summary.payrollExpense)}
              </Text>
            </View>
          ) : null}
          {summary.ownerDraws > 0 ? (
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: spacing.sm,
              }}
            >
              <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                Retiros del dueño
              </Text>
              <Text {...typography.bodySm} color={colors.onSurface} font={fonts.tabularBold}>
                {formatCOP(summary.ownerDraws)}
              </Text>
            </View>
          ) : null}
          <View
            layout={{
              flexDirection: 'row',
              gap: spacing.sm,
              paddingTop: spacing.xs,
            }}
          >
            <Button
              title="Copiar resumen"
              variant="secondary"
              size="sm"
              layout={{ flex: 1, minHeight: 44 }}
              onPress={() => void handleCopySummary()}
            />
            <Button
              title="Exportar CSV"
              variant="ghost"
              size="sm"
              disabled={exportBusy}
              layout={{ flex: 1, minHeight: 44 }}
              onPress={() => void handleExportCsv()}
            />
          </View>
          {exportStatus ? (
            <Text
              {...typography.bodySm}
              color={exportStatus.isError ? colors.error : colors.onSurfaceVariant}
            >
              {exportStatus.message}
            </Text>
          ) : null}
        </View>
      )}
      <View
        layout={{ height: 1, marginTop: spacing.xs }}
        style={{ background: colors.outlineVariant }}
      />
    </View>
  )
}
