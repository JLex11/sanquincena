import { SharedElement, useNavigation } from 'nitro-ui-navigation'
import { Text, useSafeAreaInsets, View, type ViewRef } from 'nitro-ui-renderer'
import { type ReactNode, useMemo, useRef, useState } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { AssistantLink } from '../../components/AssistantLink'
import {
  type ChartScrubReadout,
  ProjectionChart,
  type ProjectionChartHandle,
} from '../../components/ProjectionChart'
import {
  Button,
  FloatingHeader,
  FloatingPill,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  SegmentedControl,
  type SegmentedOption,
  ToggleSwitch,
  useDisclosureChevron,
  useScrollingHeader,
} from '../../components/ui'
import { AdaptiveScrollColumns, useAdaptiveLayout } from '../../components/ui/Adaptive'
import {
  MagdalenaHero,
  useMagdalenaEnabled,
  useMagdalenaScroll,
} from '../../components/ui/Magdalena'
import { ConnectedSurface, IconTile, movementIcon } from '../../components/ui/TabSurface'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { useAmountTransition } from '../../components/ui/useAmountTransition'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { totalPocketBalance } from '../../domain/pockets'
import { receivableRemainingAmount } from '../../domain/receivable'
import { spendingForecast } from '../../domain/spendingForecast'
import type { SpendingForecast } from '../../domain/spendingForecastTypes'
import type { TimelineEvent } from '../../domain/types'
import type { VehicleSummary } from '../../domain/vehicles'
import type {
  PlanStackParamList,
  RootStackParamList,
  StackNavigationProp,
} from '../../navigation/types'
import { useScreenFocused } from '../../navigation/useScreenFocused'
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
import { useActiveProfileId } from '../../state/ProfileStore'
import { useTheme } from '../../theme/tokens'
import { indexTimelineEventsByDate } from '../resumen/dayMovements'
import { planDebtSummary } from './debtSummary'
import { planDay } from './planDay'
import { planOverview, projectionCaption } from './planOverview'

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

function TimelinePreview({ events }: { events: TimelineEvent[] }) {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'PlanHome'>>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { colors, spacing, typography } = useTheme()
  const todayISO = useTodayISO()
  return (
    <View>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Text {...typography.headlineMd} color={colors.onSurface} layout={{ flex: 1 }}>
          {events.length ? 'Próximos movimientos' : 'Movimientos'}
        </Text>
        <Button
          title={events.length ? 'Ver todos' : 'Ver calendario'}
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
        <Button
          title="Programar un pago"
          variant="ghost"
          layout={{ minHeight: 44 }}
          onPress={() => rootNavigation.navigate('MovimientoFormSheet', {})}
        />
      )}
      {events.length ? <AssistantLink query="upcoming" /> : null}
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
          color={event.kind === 'income' ? colors.positive : colors.onSurface}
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

function ForecastDetail({
  forecast,
  included,
  onChange,
  through,
}: {
  forecast: SpendingForecast
  included: boolean
  onChange: (value: boolean) => void
  through: string
}) {
  const [expanded, setExpanded] = useState(false)
  const { colors, spacing, typography, fonts, fontScale } = useTheme()
  const toggle = () => setExpanded((value) => !value)
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress: toggle })
  const arrow = useRef<ViewRef | null>(null)
  useDisclosureChevron(arrow, expanded)
  const title = included ? 'Con gastos habituales estimados' : 'Solo movimientos registrados'
  useAccessibility(
    viewRef,
    `${title}. ${expanded ? 'Ocultar' : 'Ver'} cálculo`,
    'button',
    true,
    expanded,
    toggle,
  )
  return (
    <View layout={{ alignSelf: 'stretch', gap: spacing.xs }}>
      <View
        ref={viewRef}
        gestureRecognizers={gestureRecognizers}
        isUserInteractionEnabled
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.xs,
          minHeight: 44,
        }}
      >
        <Text
          {...typography.labelLg}
          color={colors.primary}
          textAlign="center"
          layout={{ flexShrink: 1 }}
        >
          {title}
        </Text>
        <View ref={arrow}>
          <Icon
            name="arrow"
            layout={{ width: 14, height: 14 }}
            style={{ tintColor: colors.primary }}
          />
        </View>
      </View>
      {included ? (
        <Text {...typography.bodySm} color={colors.onSurfaceVariant} textAlign="center">
          El disponible de Hoy no descuenta estos gastos estimados.
        </Text>
      ) : null}
      {expanded ? (
        <View layout={{ gap: spacing.sm, paddingBottom: spacing.sm }}>
          <ToggleSwitch
            label="Incluir gastos habituales"
            value={included}
            onValueChange={onChange}
          />
          {forecast.categories.map(({ category, amount }) => (
            <View
              key={category}
              layout={{
                flexDirection: fontScale > 1.3 ? 'column' : 'row',
                gap: spacing.xs,
                justifyContent: 'space-between',
              }}
            >
              <Text
                {...typography.bodyMd}
                color={colors.onSurfaceVariant}
                layout={{ flexShrink: 1 }}
              >
                {category}
              </Text>
              <Text {...typography.bodyMd} color={colors.onSurface} font={fonts.tabularBold}>
                {formatCOP(amount)}
              </Text>
            </View>
          ))}
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            {`De mañana al ${formatSpanishDate(through, 'short').toLowerCase()} estimamos ${formatCOP(forecast.estimatedSpending)} adicionales según tus gastos de las últimas ${forecast.weeks} semanas. ${included ? 'La gráfica ya descuenta este monto.' : 'Activa la opción para descontar este monto en la gráfica.'}`}
          </Text>
        </View>
      ) : null}
    </View>
  )
}

function ProjectionHeader({
  hasCashFlow,
  scenic,
  top,
}: {
  hasCashFlow: boolean
  scenic: boolean
  top: number
}) {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'PlanHome'>>()
  const projection = useProjection()
  const simulated = useSimulatedProjection()
  const simulation = useFinancialSimulation()
  const horizon = useHorizonDays()
  const { setHorizonDays } = useFinancialActions()
  const state = useFinancialState()
  const { liquidityFloor } = state
  const todayISO = useTodayISO()
  const { colors, spacing, typography, fonts, fontScale } = useTheme()
  const [scrub, setScrub] = useState<ChartScrubReadout | null>(null)
  const chart = useRef<ProjectionChartHandle | null>(null)
  const eventsByDay = useMemo(
    () => indexTimelineEventsByDate(projection.timelineEvents),
    [projection.timelineEvents],
  )
  const [includeHabits, setIncludeHabits] = useState(true)
  const forecast = useMemo(
    () =>
      simulation.enabled || projection.error
        ? undefined
        : spendingForecast(state, projection, todayISO),
    [state, projection, todayISO, simulation.enabled],
  )
  const displayed = forecast && includeHabits ? forecast : projection
  const minimum = displayed.lowestPoint
  const atRisk = minimum && minimum.total < Math.max(0, liquidityFloor)
  const showChart =
    displayed.points.length > 0 &&
    (hasCashFlow || simulation.enabled || Boolean(forecast) || atRisk)
  const selected =
    showChart &&
    !projection.error &&
    scrub &&
    displayed.points[scrub.index]?.dateISO === scrub.dateISO
      ? scrub
      : null
  const total = selected?.total ?? displayed.projectedEndTotal
  const amountRef = useRef<ViewRef | null>(null)
  // Scrubbing must track the finger immediately. Only reveal the closing
  // balance when the user returns to it or changes the projection.
  useAmountTransition(amountRef, total, !selected && !projection.error)
  const value = formatCOP(total)
  const scaledLength = value.length * fontScale
  const minimumIndex = useMemo(
    () => displayed.points.findIndex((point) => point.dateISO === minimum?.dateISO),
    [displayed.points, minimum],
  )
  const currentBalance = useMemo(() => totalPocketBalance(state), [state])
  const day = selected
    ? planDay(
        displayed.points,
        selected.index,
        currentBalance,
        eventsByDay.get(selected.dateISO) ?? [],
        displayed === forecast,
        projection.points,
      )
    : null
  const step = (offset: number) => {
    const target = (selected?.index ?? 0) + offset
    return (
      <Button
        variant="ghost"
        accessibilityLabel={offset < 0 ? 'Día anterior' : 'Día siguiente'}
        accessibilityIdentifier={offset < 0 ? 'plan-previous-day' : 'plan-next-day'}
        disabled={target < 0 || target >= displayed.points.length}
        layout={{ width: 44, paddingHorizontal: 0 }}
        onPress={() => chart.current?.select(target)}
        leftIcon={
          <Icon
            name="arrow"
            layout={{ width: 16, height: 16 }}
            style={{ rotate: offset < 0 ? 180 : 0, tintColor: colors.primary }}
          />
        }
      />
    )
  }
  const scenarioTotal = selected ? selected.simulatedTotal : simulated?.projectedEndTotal
  const date = selected?.dateISO ?? displayed.points[displayed.points.length - 1]?.dateISO
  const caption = projectionCaption(
    date,
    todayISO,
    hasCashFlow,
    selected ? currentBalance : undefined,
  )
  const inset = spacing.lg + spacing.xs
  const labelColor = scenic ? colors.onSurface : colors.onSurfaceVariant
  const returnToClose = () => chart.current?.select(null)
  return (
    <>
      <MagdalenaHero tab="plan" enabled={scenic}>
        <View layout={{ paddingTop: top, paddingHorizontal: inset }}>
          {projection.error ? (
            <Text
              {...typography.bodyMd}
              color={colors.error}
              layout={{ paddingBottom: spacing.md }}
            >
              {projection.error}
            </Text>
          ) : (
            <View layout={{ alignItems: 'center', gap: spacing.xs, paddingBottom: spacing.md }}>
              <FloatingPill
                surface={false}
                layout={{
                  alignSelf: 'stretch',
                  height: undefined,
                  minHeight: 44,
                  flexDirection: 'column',
                  gap: spacing.xs,
                }}
                onPress={selected ? returnToClose : undefined}
                accessibilityIdentifier={selected ? 'plan-return-to-close' : undefined}
                accessibilityLabel={
                  selected ? `${caption.label}, ${value}. Volver al cierre del periodo` : undefined
                }
              >
                <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                  <Text
                    {...typography.labelLg}
                    color={labelColor}
                    textAlign="center"
                    layout={{ flexShrink: 1 }}
                  >
                    {caption.label}
                  </Text>
                  {selected ? (
                    <Icon
                      name="close"
                      layout={{ width: 14, height: 14 }}
                      style={{ tintColor: scenic ? colors.onSurface : colors.primary }}
                    />
                  ) : null}
                </View>
                <View ref={amountRef} layout={{ alignSelf: 'stretch' }}>
                  <Text
                    {...(scaledLength > 13
                      ? typography.headlineLg
                      : scaledLength > 11
                        ? typography.displayLgMobile
                        : scaledLength > 10
                          ? typography.displayLg
                          : typography.displayXl)}
                    font={fonts.tabularBold}
                    color={total < 0 ? colors.error : colors.onSurface}
                    textAlign="center"
                    layout={{ minHeight: typography.displayXl.lineHeight }}
                  >
                    {value}
                  </Text>
                </View>
              </FloatingPill>
              {!forecast ? (
                <Text {...typography.bodySm} color={labelColor} textAlign="center">
                  {!scenic && showChart && !selected
                    ? 'Desliza para explorar o toca para fijar un día'
                    : caption.detail}
                </Text>
              ) : null}
              {simulation.enabled ? (
                <Text {...typography.labelLg} color={labelColor} textAlign="center">
                  {simulated?.error ??
                    (scenarioTotal !== undefined
                      ? `Con escenario · ${formatCOP(scenarioTotal)}`
                      : 'Escenario activo')}
                </Text>
              ) : null}
            </View>
          )}
        </View>
      </MagdalenaHero>
      <View layout={{ paddingHorizontal: inset, paddingBottom: inset }}>
        {forecast ? (
          <ForecastDetail
            forecast={forecast}
            included={includeHabits}
            onChange={setIncludeHabits}
            through={forecast.points[forecast.points.length - 1]!.dateISO}
          />
        ) : null}
        {(forecast || scenic) && showChart && !projection.error ? (
          <Text
            {...typography.bodySm}
            color={colors.onSurfaceVariant}
            textAlign="center"
            layout={{ paddingBottom: spacing.sm }}
          >
            {selected
              ? 'Desliza para consultar otro día'
              : 'Desliza para explorar o toca para fijar un día'}
          </Text>
        ) : null}
        <SegmentedControl<HorizonOption>
          options={HORIZON_OPTIONS}
          value={String(horizon) as HorizonOption}
          onChange={(value) => setHorizonDays(value === '90' ? 90 : 365)}
          fullWidth
          variant="tonal"
          layout={{ alignSelf: 'center', width: 232, maxWidth: '100%' }}
          style={{ background: colors.secondaryContainer }}
        />
        {showChart && !projection.error ? (
          <ProjectionChart
            ref={chart}
            minimumIndex={minimumIndex >= 0 ? minimumIndex : undefined}
            points={displayed.points}
            simulatedPoints={
              simulation.enabled && !simulated?.error ? (simulated?.points ?? null) : null
            }
            liquidityFloor={liquidityFloor}
            horizonDays={horizon}
            height={140}
            backdropColor={scenic ? colors.canvas : colors.primaryContainer}
            onScrubChange={setScrub}
            previewOnDrag
            hapticCues
          />
        ) : null}
        {selected && day ? (
          <View layout={{ flexDirection: 'row', alignItems: 'center', paddingTop: spacing.sm }}>
            {step(-1)}
            <Button
              variant="ghost"
              layout={{
                flex: 1,
                paddingHorizontal: spacing.xs,
                paddingVertical: 0,
                gap: spacing.sm,
              }}
              accessibilityLabel={`${day.label}. Cambio del día ${formatCOP(day.change, { signed: true })}. Volver al cierre del periodo`}
              onPress={returnToClose}
              leftIcon={
                <View layout={{ flexShrink: 1, alignItems: 'center' }}>
                  <Text {...typography.bodySm} numberOfLines={1} color={colors.onSurfaceVariant}>
                    {day.label}
                  </Text>
                  <Text
                    {...typography.titleMd}
                    font={fonts.tabularBold}
                    color={day.change > 0 ? colors.positive : colors.onSurface}
                  >
                    {formatCOP(day.change, { signed: true })}
                  </Text>
                </View>
              }
              rightIcon={
                <Icon
                  name="close"
                  layout={{ width: 14, height: 14 }}
                  style={{ tintColor: colors.primary }}
                />
              }
            />
            {step(1)}
          </View>
        ) : minimum && !projection.error && showChart && minimumIndex >= 0 ? (
          <Button
            variant="ghost"
            layout={{ marginTop: spacing.sm, paddingHorizontal: 0, gap: spacing.sm }}
            accessibilityLabel={`Mínimo proyectado del ${formatSpanishDate(minimum.dateISO)}, ${formatCOP(minimum.total)}. Consultar día`}
            accessibilityIdentifier="plan-minimum"
            onPress={() => chart.current?.select(minimumIndex)}
            leftIcon={
              <View
                layout={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
              >
                <Icon
                  name={atRisk ? 'alert' : 'trendDown'}
                  layout={{ width: 18, height: 18 }}
                  style={{ tintColor: atRisk ? colors.error : colors.primary }}
                />
                <Text {...typography.bodyMd} color={colors.onSurfaceVariant} layout={{ flex: 1 }}>
                  {`Mínimo proyectado · ${formatSpanishDate(minimum.dateISO, 'short').toLowerCase()}`}
                </Text>
                <Text
                  {...typography.titleMd}
                  font={fonts.tabularBold}
                  textAlign="end"
                  layout={{ maxWidth: '50%' }}
                  color={atRisk ? colors.error : colors.onSurface}
                >
                  {formatCOP(minimum.total)}
                </Text>
              </View>
            }
            rightIcon={
              <Icon
                name="arrow"
                layout={{ width: 14, height: 14 }}
                style={{ tintColor: colors.primary }}
              />
            }
          />
        ) : null}
        <Button
          title={simulation.enabled ? 'Editar escenario' : 'Simular un cambio'}
          accessibilityLabel={
            simulation.enabled
              ? 'Editar escenario de la proyección'
              : 'Simular un cambio en la proyección'
          }
          variant={scenic ? 'primary' : 'ghost'}
          layout={{ minHeight: 44, marginTop: scenic ? spacing.sm : 0 }}
          onPress={() => navigation.navigate('WhatIfSheet')}
        />
      </View>
    </>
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
  const [moreTools, setMoreTools] = useState(false)
  const projection = useProjection()
  const todayISO = useTodayISO()
  const { upcoming, hasCashFlow } = useMemo(
    () => planOverview(projection.timelineEvents, todayISO),
    [projection.timelineEvents, todayISO],
  )
  const experience = useExperience()
  const activeProfile = useActiveProfileId()
  const isBusiness = activeProfile === 'business'
  const payrollSummary = useOptionalBusinessPayrollSummary(isBusiness)
  const insets = useSafeAreaInsets()
  const layout = useAdaptiveLayout()
  const split = layout.supportsColumns
  const scenic = useMagdalenaEnabled() && !split
  const top = getFloatingHeaderContentOffset(insets.top, false, layout.headerMode === 'compact')
  const header = useScrollingHeader(useMagdalenaScroll('plan', scenic))
  const contentRef = useRef<ViewRef | null>(null)
  const { colors, spacing, typography, fontScale } = useTheme()
  const advanced = experience === 'advanced'
  const moto = useVehicleSummary()
  const goals = useGoalProgress()
  const toCollect = useMemo(
    () => state.receivables.reduce((total, item) => total + receivableRemainingAmount(item), 0),
    [state.receivables],
  )
  const { count, subtitle: debtSubtitle } = useMemo(
    () => planDebtSummary(state.debts, state.anchorDateISO),
    [state.debts, state.anchorDateISO],
  )
  const backdropColor = scenic ? colors.canvas : colors.primaryContainer
  const allTools = [
    {
      active: state.liquidityFloor > 0,
      icon: 'shield',
      title: 'Colchón',
      subtitle:
        state.liquidityFloor > 0
          ? `Saldo protegido de ${formatCOP(state.liquidityFloor)}`
          : 'Reserva dinero para imprevistos',
      onPress: () => navigation.navigate('EditarPisoSheet'),
    },
    {
      active: Boolean(moto),
      icon: moto?.vehicle.kind === 'carro' ? 'car' : 'moto',
      title: moto ? (moto.vehicle.kind === 'carro' ? 'Mi carro' : 'Mi moto') : 'Mi vehículo',
      subtitle: vehicleSubtitle(moto),
      onPress: () => navigation.navigate('MiMotoHome'),
    },
    {
      active: Boolean(state.payroll?.enabled),
      icon: 'briefcase',
      title: 'Prestaciones',
      subtitle: 'Salario, prima y cesantías',
      onPress: () => rootNavigation.navigate('Prestaciones'),
    },
    {
      active: false,
      icon: 'clock',
      title: 'Horas extra',
      subtitle: 'Recargos nocturnos, domingos y festivos',
      onPress: () => rootNavigation.navigate('HorasExtraSheet'),
    },
    {
      active: false,
      icon: 'chart',
      title: 'Resumen anual',
      subtitle: 'Ingresos, gastos y exportación para renta',
      onPress: () => navigation.navigate('ResumenAnualSheet'),
    },
  ] as const
  const tools = isBusiness
    ? allTools.filter(
        (tool) => tool.title !== 'Prestaciones' && tool.icon !== 'moto' && tool.icon !== 'car',
      )
    : allTools
  const inactiveTools = tools.filter((tool) => !tool.active)
  const showPlanPaymentAction = !advanced && count > 0
  const showCreditSimulatorAction = !advanced || !count
  const extraToolsCount =
    (showPlanPaymentAction ? 1 : 0) + (showCreditSimulatorAction ? 1 : 0) + inactiveTools.length
  const hiddenToolNames = [
    ...inactiveTools.map((tool) => tool.title),
    ...(showPlanPaymentAction ? ['Plan de pago'] : []),
    ...(showCreditSimulatorAction ? ['Simular crédito'] : []),
  ]
  const hiddenToolPreview = `${hiddenToolNames.slice(0, 3).join(' · ')}${
    hiddenToolNames.length > 3 ? ` · y ${hiddenToolNames.length - 3} más` : ''
  }`
  const extraTools = (
    <>
      {showPlanPaymentAction ? (
        <PlanLink
          icon="loan"
          title="Plan de pago"
          subtitle="Calcula cuándo terminarías de pagar"
          onPress={() => navigation.navigate('DeudaPlanSheet')}
        />
      ) : null}
      {showCreditSimulatorAction ? (
        <PlanLink
          icon="compare"
          title="Simular crédito"
          subtitle="Compara dos ofertas antes de pedir dinero"
          onPress={() => navigation.navigate('CreditSimulatorSheet')}
        />
      ) : null}
      {inactiveTools.map((tool) => (
        <PlanLink key={tool.icon} {...tool} />
      ))}
    </>
  )
  return (
    <View layout={{ flex: 1 }} style={{ background: colors.canvas }}>
      <AdaptiveScrollColumns
        contentRef={contentRef}
        split={split}
        top={top}
        bottom={getFloatingBottomContentOffset(insets.bottom, layout.adaptive)}
        onScroll={header.onScroll}
        first={
          <View
            style={{ background: backdropColor, ...(split ? { cornerRadius: spacing.lg } : {}) }}
          >
            <ProjectionHeader
              hasCashFlow={hasCashFlow}
              scenic={scenic}
              top={split ? spacing.lg : top + spacing.sm}
            />
          </View>
        }
        second={
          <ConnectedSurface detached={split} backdropColor={backdropColor}>
            <TimelinePreview events={upcoming} />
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
              title="Deudas y cobros"
              subtitle={
                count
                  ? debtSubtitle
                  : toCollect
                    ? `Me deben ${formatCOP(toCollect)}`
                    : 'Registrar lo que debes o te deben'
              }
              onPress={() => navigation.navigate('DeudasHome')}
            />
            {advanced && count > 0 ? (
              <View
                layout={{
                  flexDirection: fontScale > 1.1 ? 'column' : 'row',
                  gap: spacing.xs,
                }}
              >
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
                  : 'Crear una meta de ahorro'
              }
              onPress={() => navigation.navigate('MetasHome')}
            />
            {payrollSummary ? (
              <PlanLink
                icon="briefcase"
                title="Nómina y equipo"
                subtitle={
                  payrollSummary.activeCount > 0
                    ? `${payrollSummary.activeCount} ${payrollSummary.activeCount === 1 ? 'persona' : 'personas'} · ${payrollSummary.run.pendingCount > 0 ? `Pendiente ${formatCOP(payrollSummary.run.totalPendingNet)}` : 'Periodo pagado'}`
                    : 'Registra empleados o contratistas'
                }
                onPress={() => navigation.navigate('NominaEquipoHome')}
              />
            ) : null}
            {tools
              .filter((tool) => tool.active)
              .map((tool) => (
                <PlanLink key={tool.icon} {...tool} />
              ))}
            {extraToolsCount === 1 ? extraTools : null}
            {extraToolsCount >= 2 ? (
              <>
                <Button
                  title={moreTools ? 'Mostrar menos' : 'Más herramientas'}
                  accessibilityLabel={
                    moreTools
                      ? 'Ocultar herramientas adicionales'
                      : `Mostrar herramientas adicionales: ${hiddenToolPreview}`
                  }
                  variant="ghost"
                  layout={{ minHeight: 44 }}
                  onPress={() => setMoreTools((value) => !value)}
                />
                {!moreTools ? (
                  <Text
                    {...typography.bodySm}
                    color={colors.onSurfaceVariant}
                    textAlign="center"
                    layout={{ paddingBottom: spacing.sm }}
                  >
                    {hiddenToolPreview}
                  </Text>
                ) : null}
                {moreTools ? extraTools : null}
              </>
            ) : null}
          </ConnectedSurface>
        }
      />
      <FloatingHeader title="Plan" scroll={header} blurSourceRef={contentRef} />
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
