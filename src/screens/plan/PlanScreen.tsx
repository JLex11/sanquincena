import { SharedElement, useNavigation } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { type ReactNode, useRef, useState } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { AssistantLink } from '../../components/AssistantLink'
import { type ChartScrubReadout, ProjectionChart } from '../../components/ProjectionChart'
import {
  Button,
  FloatingHeader,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  SegmentedControl,
  type SegmentedOption,
  useScrollingHeader,
} from '../../components/ui'
import { ConnectedSurface, IconTile, movementIcon } from '../../components/ui/TabSurface'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { TimelineEvent } from '../../domain/types'
import type { VehicleSummary } from '../../domain/vehicles'
import type {
  PlanStackParamList,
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
  useExperience,
  useFinancialActions,
  useFinancialFlags,
  useFinancialPreferences,
  useFinancialSimulation,
  useFinancialState,
  useGoalProgress,
  useHorizonDays,
  useLedger,
  useProfileName,
  useProjection,
  useProjectionHorizonDays,
  useSavedScenarios,
  useSimulatedProjection,
  useStateRevision,
  useTodayISO,
  useVehicleSummary,
  YearProjectionContext,
} from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { nextTimelineEvents } from './timelinePreview'

type HorizonOption = '90' | '365'

const HORIZON_OPTIONS: ReadonlyArray<SegmentedOption<HorizonOption>> = [
  { value: '90', label: '90 días' },
  { value: '365', label: '12 meses' },
]

function PlanLink({
  icon,
  title,
  subtitle,
  onPress,
}: {
  icon: IconName
  title: string
  subtitle: string
  onPress: () => void
}) {
  const { colors, spacing, typography } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress, pressedScale: 0.985 })
  useAccessibility(viewRef, `${title}. ${subtitle}`, 'button', true, false, onPress)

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
        minHeight: 68,
      }}
    >
      <IconTile icon={icon} />
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text {...typography.titleLg} color={colors.onSurface}>
          {title}
        </Text>
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          {subtitle}
        </Text>
      </View>
      <Icon
        name="arrow"
        layout={{ width: 16, height: 16 }}
        style={{ tintColor: colors.onSurfaceVariant }}
      />
    </View>
  )
}

function TimelinePreview() {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'PlanHome'>>()
  const { colors, spacing, typography } = useTheme()
  const projection = useProjection()
  const todayISO = useTodayISO()
  const events = nextTimelineEvents(projection.timelineEvents, todayISO, 2)
  return (
    <View>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Text {...typography.headlineMd} color={colors.onSurface} layout={{ flex: 1 }}>
          Próximos movimientos
        </Text>
        <Button
          title="Ver todos"
          accessibilityLabel="Ver todos los movimientos en la línea temporal"
          variant="ghost"
          size="sm"
          layout={{ paddingHorizontal: 0, minHeight: 44 }}
          onPress={() => navigation.navigate('LineaTemporalHome')}
        />
      </View>
      {events.length > 0 ? (
        events.map((event) => (
          <TimelinePreviewRow
            key={event.key}
            event={event}
            todayISO={todayISO}
            onPress={() => navigation.navigate('MovimientoDetalle', { occurrenceKey: event.key })}
          />
        ))
      ) : (
        <Text
          {...typography.bodyMd}
          color={colors.onSurfaceVariant}
          layout={{ paddingVertical: spacing.md }}
        >
          Sin movimientos próximos
        </Text>
      )}
      <AssistantLink query="upcoming" />
    </View>
  )
}

function TimelinePreviewRow({
  event,
  todayISO,
  onPress,
}: {
  event: TimelineEvent
  todayISO: string
  onPress: () => void
}) {
  const { colors, spacing, typography, fonts } = useTheme()
  const amount = formatCOP(event.amount, { signed: event.kind !== 'transfer' })
  const date =
    event.scheduledDateISO === todayISO
      ? 'Hoy'
      : formatSpanishDate(event.scheduledDateISO, 'short').toLowerCase()
  const icon =
    event.kind === 'transfer'
      ? 'transfer'
      : event.source === 'debt'
        ? 'debts'
        : movementIcon(event.title, event.category, event.kind === 'income' ? 'in' : 'out')
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress, pressedScale: 0.985 })
  useAccessibility(
    viewRef,
    `${event.title}, ${date}, ${amount}. Ver detalle`,
    'button',
    true,
    false,
    onPress,
  )
  return (
    <SharedElement id={`event-${event.key}`}>
      <View
        ref={viewRef}
        gestureRecognizers={gestureRecognizers}
        isUserInteractionEnabled
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          paddingVertical: spacing.md,
          minHeight: 68,
        }}
      >
        <IconTile icon={icon} />
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text {...typography.titleLg} color={colors.onSurface} numberOfLines={2}>
            {event.title}
          </Text>
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            {date}
          </Text>
        </View>
        <Text
          {...typography.titleMd}
          color={event.kind === 'income' ? colors.primary : colors.onSurface}
          font={fonts.tabularBold}
          textAlign="end"
          layout={{ maxWidth: '55%' }}
        >
          {amount}
        </Text>
      </View>
    </SharedElement>
  )
}

function ProjectionHeader({
  onOpenScenarios,
  advanced,
}: {
  onOpenScenarios: () => void
  advanced: boolean
}) {
  const projection = useProjection()
  const simulated = useSimulatedProjection()
  const simulation = useFinancialSimulation()
  const horizon = useHorizonDays()
  const { setHorizonDays } = useFinancialActions()
  const { liquidityFloor } = useFinancialState()
  const { colors, spacing, typography, fonts, fontScale } = useTheme()
  const [scrub, setScrub] = useState<ChartScrubReadout | null>(null)
  const value = formatCOP(scrub?.total ?? projection.projectedEndTotal)
  const scaledLength = value.length * fontScale
  const minimum = projection.lowestPoint
  const scenarioTotal = scrub ? scrub.simulatedTotal : simulated?.projectedEndTotal
  return (
    <View>
      <View layout={{ alignItems: 'center', gap: spacing.xs, paddingBottom: spacing.md }}>
        <Text {...typography.labelLg} color={colors.onSurfaceVariant} textAlign="center">
          {scrub ? `Saldo del ${formatSpanishDate(scrub.dateISO)}` : 'Saldo al final del periodo'}
        </Text>
        <Text
          {...(scaledLength > 13
            ? typography.headlineLg
            : scaledLength > 11
              ? typography.displayLgMobile
              : scaledLength > 10
                ? typography.displayLg
                : typography.displayXl)}
          font={fonts.tabularBold}
          color={colors.onSurface}
          textAlign="center"
          layout={{ minHeight: typography.displayXl.lineHeight }}
        >
          {value}
        </Text>
        {simulation.enabled ? (
          <Text {...typography.labelLg} color={colors.onSurfaceVariant} textAlign="center">
            {scenarioTotal !== undefined
              ? `Con escenario · ${formatCOP(scenarioTotal)}`
              : 'Escenario activo'}
          </Text>
        ) : null}
      </View>
      <SegmentedControl<HorizonOption>
        options={HORIZON_OPTIONS}
        value={String(horizon) as HorizonOption}
        onChange={(value) => setHorizonDays(value === '90' ? 90 : 365)}
        fullWidth
        variant="tonal"
        layout={{ alignSelf: 'center', width: 232, maxWidth: '100%' }}
        style={{ background: colors.secondaryContainer }}
      />
      <ProjectionChart
        points={projection.points}
        simulatedPoints={simulation.enabled ? (simulated?.points ?? null) : null}
        liquidityFloor={liquidityFloor}
        horizonDays={horizon}
        height={140}
        backdropColor={colors.primaryContainer}
        onScrubChange={setScrub}
        hapticCues
      />
      {minimum ? (
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            paddingVertical: spacing.lg,
          }}
        >
          <Icon
            name={minimum.total < liquidityFloor ? 'alert' : 'trendDown'}
            layout={{ width: 18, height: 18 }}
            style={{ tintColor: minimum.total < liquidityFloor ? colors.error : colors.primary }}
          />
          <Text {...typography.bodyMd} color={colors.onSurfaceVariant} layout={{ flex: 1 }}>
            {`Punto más bajo · ${formatSpanishDate(minimum.dateISO, 'short').toLowerCase()}`}
          </Text>
          <Text
            {...typography.titleMd}
            font={fonts.tabularBold}
            textAlign="end"
            layout={{ maxWidth: '50%' }}
            color={minimum.total < liquidityFloor ? colors.error : colors.onSurface}
          >
            {formatCOP(minimum.total)}
          </Text>
        </View>
      ) : null}
      {advanced ? (
        <Button
          title={simulation.enabled ? 'Editar escenario' : 'Simular un cambio'}
          fullWidth
          layout={{ minHeight: 50 }}
          leftIcon={
            <Icon
              name="sliders"
              layout={{ width: 20, height: 20 }}
              style={{ tintColor: colors.onPrimary }}
            />
          }
          onPress={onOpenScenarios}
        />
      ) : null}
    </View>
  )
}

function vehicleSubtitle(summary: VehicleSummary | null): string {
  if (!summary) return 'SOAT, tecno, impuesto y gasolina'
  const { savingsPlan: plan, vehicle } = summary
  if (!plan.items.length) return [vehicle.plate, vehicle.alias].filter(Boolean).join(' · ')
  if (plan.immediate > 0) return `Faltan ${formatCOP(plan.immediate)} para hoy`
  if (plan.nextContribution > 0) {
    const date = formatSpanishDate(plan.nextPaydayISO, 'short').toLowerCase()
    return `Aparta ${formatCOP(plan.nextContribution)} el ${date}${plan.estimated ? ' · Cobro estimado' : ''}`
  }
  return plan.items.every((item) => item.remaining === 0)
    ? 'Dinero listo'
    : 'Aporte de hoy cubierto'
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
 * Tabs stay mounted after their first visit, so a hidden Plan would otherwise
 * recompute its summaries and the projection chart on each store commit. While
 * blurred this boundary re-provides the last focused snapshot, so the mounted
 * subtree keeps its views, scroll and chart state but stops re-rendering; on
 * focus the live providers above apply again in the same commit, with no
 * stale flash.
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

function PlanScreenContent() {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'PlanHome'>>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const state = useFinancialState()
  const { setExperienceMode } = useFinancialActions()
  const experience = useExperience()
  const insets = useSafeAreaInsets()
  const header = useScrollingHeader()
  const { colors, spacing, typography, fontScale } = useTheme()
  const advanced = experience === 'advanced'
  const moto = useVehicleSummary()
  const goals = useGoalProgress()
  const activeDebts = state.debts.filter((debt) => debt.active && debt.balance > 0)
  const totalBalance = activeDebts.reduce((sum, debt) => sum + debt.balance, 0)
  const monthly = activeDebts.reduce((sum, debt) => sum + debt.monthlyPayment, 0)
  const count = activeDebts.length
  const debtSubtitle =
    count === 0
      ? 'Cuotas, abonos y cobros'
      : [
          count === 1 ? '1 deuda activa' : `${count} deudas activas`,
          `Saldo ${formatCOP(totalBalance, { compact: true })}`,
          `${formatCOP(monthly, { compact: true })} al mes`,
        ].join(' · ')
  const backdropColor = colors.primaryContainer
  return (
    <View layout={{ flex: 1 }} style={{ background: colors.surface }}>
      <ScrollView
        onScroll={header.onScroll}
        contentInsetAdjustmentBehavior="never"
        layout={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
      >
        <ScrollViewContent
          layout={{
            paddingBottom: getFloatingBottomContentOffset(insets.bottom),
          }}
        >
          <View
            layout={{
              paddingHorizontal: spacing.lg + spacing.xs,
              paddingTop: getFloatingHeaderContentOffset(insets.top) + spacing.sm,
              paddingBottom: spacing.lg + spacing.xs,
            }}
            style={{ background: backdropColor }}
          >
            <ProjectionHeader
              advanced={advanced}
              onOpenScenarios={() => navigation.navigate('WhatIfSheet')}
            />
          </View>
          <ConnectedSurface backdropColor={backdropColor}>
            <TimelinePreview />
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <Text
              {...typography.headlineMd}
              color={colors.onSurface}
              layout={{ paddingTop: spacing.xl, paddingBottom: spacing.sm }}
            >
              Tu planificación
            </Text>
            <PlanLink
              icon="bank"
              title="Deudas y por cobrar"
              subtitle={debtSubtitle}
              onPress={() => navigation.navigate('DeudasHome')}
            />
            {count > 0 ? (
              <View layout={{ flexDirection: fontScale > 1.1 ? 'column' : 'row', gap: spacing.xs }}>
                <Button
                  title="Plan de pago"
                  size="sm"
                  variant="ghost"
                  layout={{ minHeight: 44, ...(fontScale > 1.1 ? {} : { flex: 1 }) }}
                  onPress={() => navigation.navigate('DeudaPlanSheet')}
                />
                <Button
                  title="Simular crédito"
                  size="sm"
                  variant="ghost"
                  layout={{ minHeight: 44, ...(fontScale > 1.1 ? {} : { flex: 1 }) }}
                  onPress={() => navigation.navigate('CreditSimulatorSheet')}
                />
              </View>
            ) : null}
            <PlanLink
              icon="target"
              title="Metas"
              subtitle={
                goals.length > 0
                  ? `${goals.filter((goal) => goal.onTrack).length} de ${goals.length} en camino`
                  : 'Ahorro y objetivos'
              }
              onPress={() => navigation.navigate('MetasHome')}
            />
            <PlanLink
              icon="moto"
              title="Mi moto"
              subtitle={vehicleSubtitle(moto)}
              onPress={() => navigation.navigate('MiMotoHome')}
            />
            <PlanLink
              icon="briefcase"
              title="Prestaciones"
              subtitle="Salario, prima y cesantías"
              onPress={() => rootNavigation.navigate('Prestaciones')}
            />
            <PlanLink
              icon="clock"
              title="Horas extra"
              subtitle="Recargos nocturnos, domingos y festivos"
              onPress={() => rootNavigation.navigate('HorasExtraSheet')}
            />
            <PlanLink
              icon="shield"
              title="Colchón"
              subtitle={`Saldo protegido de ${formatCOP(state.liquidityFloor)}`}
              onPress={() => navigation.navigate('EditarPisoSheet')}
            />
            {advanced ? (
              <Button
                title="Ocultar opciones avanzadas"
                variant="ghost"
                size="sm"
                onPress={() => setExperienceMode('simple')}
              />
            ) : null}
          </ConnectedSurface>
        </ScrollViewContent>
      </ScrollView>
      <FloatingHeader title="Plan" scroll={header} />
    </View>
  )
}

export function PlanScreen() {
  return (
    <FocusedFinancialFreeze>
      <PlanScreenContent />
    </FocusedFinancialFreeze>
  )
}
