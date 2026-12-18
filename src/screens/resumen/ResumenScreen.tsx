import { useNavigation } from 'nitro-ui-navigation'
import {
  processColor,
  ScrollView,
  ScrollViewContent,
  Text,
  useSafeAreaInsets,
  View,
  type ViewDefinitionMap,
  type ViewRef,
} from 'nitro-ui-renderer'
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Icon } from '../../assets/icons'
import { type ChartScrubReadout, ProjectionChart } from '../../components/ProjectionChart'
import {
  Badge,
  Button,
  Card,
  EmptyStateCard,
  FloatingHeader,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  QUICK_ADD_CONTENT_INSET,
  QUICK_ADD_FAB_SIZE,
  QuickAddFab,
  SegmentedControl,
  type SegmentedOption,
} from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { generateDebtSchedule } from '../../domain/amortization'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { activePockets, pocketDisplayLabel, totalPocketBalance } from '../../domain/pockets'
import { hapticImpact, hapticSelection } from '../../native/haptics'
import type {
  ResumenStackParamList,
  RootStackParamList,
  StackNavigationProp,
} from '../../navigation/types'
import {
  useActiveScenarioName,
  useFinancialActions,
  useFinancialFlags,
  useFinancialSimulation,
  useFinancialState,
  useHorizonDays,
  useProjection,
  useProjectionHorizonDays,
  useSimulatedProjection,
  useTodayISO,
} from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { PayrollSummaryCard } from '../payroll'
import { DayMovementsPanel } from './DayMovementsPanel'
import { indexTimelineEventsByDate } from './dayMovements'
import { buildScenarioInsight } from './scenarioAnalysis'
import { describeScenario } from './scenarios'
import { createScrubIndexStore } from './scrubIndexStore'

type HorizonOption = '90' | '365'

const HORIZON_OPTIONS: ReadonlyArray<SegmentedOption<HorizonOption>> = [
  { value: '90', label: 'Corto plazo' },
  { value: '365', label: '12 meses' },
]

// The chart header shows the date. The hero identifies the amount even when
// the selected point is today's projected close.
function heroBalance(
  todayISO: string,
  totalToday: number,
  scrub: ChartScrubReadout | null,
  simulationEnabled: boolean,
) {
  if (!scrub)
    return { label: `Saldo actual · ${formatSpanishDate(todayISO, 'medium')}`, total: totalToday }
  if (simulationEnabled && scrub.simulatedTotal !== undefined)
    return { label: 'Simulado', total: scrub.simulatedTotal }
  return { label: 'Proyectado', total: scrub.total }
}
// The panel is informational and the hero already updates every frame. Debounce
// the scrub index so the day list only settles after the gesture pauses: the
// first touch is immediate and each move restarts this short window.
const SCRUB_INDEX_DEBOUNCE_MS = 40

/** Scrub readout date with a fixed two-digit day so it never reflows mid-gesture. */
function formatScrubDate(dateISO: string): string {
  return `${formatSpanishDate(dateISO, 'short')} ${dateISO.slice(0, 4)}`
}

interface HeroBalanceCardProps {
  todayISO: string
  totalToday: number
  horizonDays: 90 | 365
  projectedEndTotal: number
  simulationEnabled: boolean
  scrub: ChartScrubReadout | null
  dateRef: RefObject<ViewDefinitionMap['Text']['view'] | null>
  totalRef: RefObject<ViewDefinitionMap['Text']['view'] | null>
  onPressReconcile: () => void
  onPressResetScrub: () => void
}

function HeroBalanceCard({
  todayISO,
  totalToday,
  horizonDays,
  projectedEndTotal,
  simulationEnabled,
  scrub,
  dateRef,
  totalRef,
  onPressReconcile,
  onPressResetScrub,
}: HeroBalanceCardProps) {
  const { colors, fonts, motion, radii, spacing, typography } = useTheme()
  const isScrubbing = scrub !== null
  const pillRef = useRef<ViewRef | null>(null)

  // The pill appears only while scrubbing; it grows out of the date instead of
  // replacing the edit icon in one frame.
  useLayoutEffect(() => {
    if (!isScrubbing) return
    const view = pillRef.current
    if (!view) return
    view.opacity = 0
    view.setScale(0.9, 0.9, 1)
    view
      .animateSpring(motion.stateChange, 0.85, () => {
        view.opacity = 1
        view.setScale(1, 1, 1)
      })
      .startAnimation()
  }, [isScrubbing, motion.stateChange])
  // The hero row keeps the same height in both states: while a projection
  // point is selected, pressing it returns to today instead of opening the
  // reconciliation sheet. No action row is added or removed.
  const handleHeroPress = isScrubbing ? onPressResetScrub : onPressReconcile
  const { viewRef: heroPressRef, gestureRecognizers: heroPressGestures } = usePressFeedback({
    onPress: handleHeroPress,
    pressedScale: 0.985,
  })
  useAccessibility(
    heroPressRef,
    isScrubbing ? 'Volver al saldo actual' : 'Ajustar saldo actual',
    'button',
    true,
    false,
    handleHeroPress,
  )

  const { label: dateLabel, total: displayedTotal } = heroBalance(
    todayISO,
    totalToday,
    scrub,
    simulationEnabled,
  )

  return (
    <View layout={{ paddingVertical: spacing.xs, gap: spacing.md }}>
      <View
        layout={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          gap: spacing.md,
        }}
      >
        <View
          ref={heroPressRef}
          gestureRecognizers={heroPressGestures}
          isUserInteractionEnabled
          layout={{ flex: 1, gap: spacing.xs }}
        >
          <View
            layout={{
              width: '100%',
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.xs,
            }}
          >
            <Text
              ref={dateRef}
              layout={{ flexShrink: 1 }}
              color={colors.onSurfaceVariant}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
              numberOfLines={1}
            >
              {dateLabel}
            </Text>
            {isScrubbing ? (
              <View
                ref={pillRef}
                layout={{
                  height: typography.labelMd.lineHeight,
                  paddingHorizontal: spacing.sm,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                style={{ background: colors.surfaceContainer, cornerRadius: radii.full }}
              >
                <Text
                  color={colors.primary}
                  fontSize={typography.labelSm.fontSize}
                  lineHeight={typography.labelSm.lineHeight}
                  fontWeight="semibold"
                  numberOfLines={1}
                >
                  Volver
                </Text>
              </View>
            ) : (
              <Icon
                name="edit"
                resizeMode="contain"
                layout={{ width: 14, height: 14 }}
                style={{ tintColor: colors.primary }}
              />
            )}
          </View>
          <Text
            ref={totalRef}
            color={displayedTotal < 0 ? colors.error : colors.onSurface}
            font={fonts.tabularBold}
            fontSize={typography.displayLg.fontSize}
            lineHeight={typography.displayLg.lineHeight}
            numberOfLines={1}
          >
            {formatCOP(displayedTotal)}
          </Text>
        </View>

        <View layout={{ alignItems: 'flex-end', gap: spacing.xxs, paddingBottom: spacing.xs }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            fontWeight={typography.labelSm.fontWeight}
            numberOfLines={1}
          >
            {`${simulationEnabled ? 'Con escenario' : 'Proyectado'} (${horizonDays === 90 ? '90 días' : '12 meses'})`}
          </Text>
          <Text
            color={projectedEndTotal < 0 ? colors.error : colors.primary}
            font={fonts.tabularBold}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            numberOfLines={1}
          >
            {formatCOP(projectedEndTotal)}
          </Text>
        </View>
      </View>
    </View>
  )
}

export function ResumenScreen() {
  // Granular selectors replace the legacy useFinancialStore() here so this
  // screen only re-renders for the slices it actually reads.
  const state = useFinancialState()
  const { recoveryRawJson } = useFinancialFlags()
  const todayISO = useTodayISO()
  const horizonDays = useHorizonDays()
  const projectionHorizonDays = useProjectionHorizonDays()
  const projection = useProjection('preference')
  const simulation = useFinancialSimulation()
  const activeScenarioName = useActiveScenarioName()
  const simulatedProjection = useSimulatedProjection()
  const { setHorizonDays, resetSimulation } = useFinancialActions()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()

  const { colors, fonts, motion, radii, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
  const layout = useAdaptiveLayout()
  const navigation = useNavigation<StackNavigationProp<ResumenStackParamList, 'ResumenHome'>>()

  const [scrub, setScrub] = useState<ChartScrubReadout | null>(null)
  const scrubRef = useRef<ChartScrubReadout | null>(null)
  const [scrubIndexStore] = useState(createScrubIndexStore)
  const scrubDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingScrubIndexRef = useRef<number | null>(null)
  const [scrubResetToken, setScrubResetToken] = useState<number>(0)
  const dateRef = useRef<ViewDefinitionMap['Text']['view'] | null>(null)
  const totalRef = useRef<ViewDefinitionMap['Text']['view'] | null>(null)
  const chartDateRef = useRef<ViewDefinitionMap['Text']['view'] | null>(null)

  const totalToday = useMemo(() => totalPocketBalance(state), [state])

  // The hero total is written imperatively while scrubbing, so the tween that
  // acknowledges a data change owns the same ref. It never runs during a scrub.
  const totalTweenRef = useRef<number | null>(null)
  const totalTweenActiveRef = useRef(false)
  const previousTotalTargetRef = useRef(totalToday)
  const cancelTotalTween = useCallback(() => {
    if (totalTweenRef.current !== null) {
      cancelAnimationFrame(totalTweenRef.current)
      totalTweenRef.current = null
    }
    totalTweenActiveRef.current = false
  }, [])

  const flushScrubIndex = useCallback(() => {
    scrubDebounceRef.current = null
    const pending = pendingScrubIndexRef.current
    pendingScrubIndexRef.current = null
    scrubIndexStore.set(pending)
  }, [scrubIndexStore])

  const clearScrubIndex = useCallback(() => {
    if (scrubDebounceRef.current !== null) {
      clearTimeout(scrubDebounceRef.current)
      scrubDebounceRef.current = null
    }
    pendingScrubIndexRef.current = null
    scrubIndexStore.set(null)
  }, [scrubIndexStore])

  const publishScrubIndex = useCallback(
    (index: number, immediate: boolean) => {
      pendingScrubIndexRef.current = index
      if (scrubDebounceRef.current !== null) {
        clearTimeout(scrubDebounceRef.current)
        scrubDebounceRef.current = null
      }
      if (immediate) {
        scrubIndexStore.set(index)
        return
      }
      scrubDebounceRef.current = setTimeout(flushScrubIndex, SCRUB_INDEX_DEBOUNCE_MS)
    },
    [flushScrubIndex, scrubIndexStore],
  )

  useEffect(() => {
    return () => {
      if (scrubDebounceRef.current !== null) clearTimeout(scrubDebounceRef.current)
    }
  }, [])

  const updateScrubLabels = useCallback(
    (readout: ChartScrubReadout | null) => {
      const showSimulation =
        simulation.enabled && Boolean(simulatedProjection && !simulatedProjection.error)
      const { label, total } = heroBalance(todayISO, totalToday, readout, showSimulation)
      if (dateRef.current) {
        dateRef.current.text = label
      }
      if (totalRef.current && !totalTweenActiveRef.current) {
        totalRef.current.text = formatCOP(total)
        totalRef.current.color = processColor(total < 0 ? colors.error : colors.onSurface)
      }
      if (chartDateRef.current) {
        // The baseline readout lives in this fixed header line instead of a
        // second hero row so scrubbing never changes the hero height.
        chartDateRef.current.text = readout
          ? `${formatScrubDate(readout.dateISO)}${showSimulation ? ` · Base ${formatCOP(readout.total, { compact: true })}` : ''}`
          : 'Desliza o toca la curva'
      }
    },
    [colors.error, colors.onSurface, simulation.enabled, simulatedProjection, todayISO, totalToday],
  )

  const handleScrubChange = useCallback(
    (readout: ChartScrubReadout | null) => {
      const wasScrubbing = scrubRef.current !== null
      const previousIndex = scrubRef.current?.index ?? null
      scrubRef.current = readout
      if (readout !== null) cancelTotalTween()
      updateScrubLabels(readout)
      if (readout === null) {
        clearScrubIndex()
      } else {
        publishScrubIndex(readout.index, !wasScrubbing)
      }
      if (wasScrubbing !== (readout !== null)) {
        setScrub(readout)
        if (readout !== null) hapticImpact('light')
      } else if (readout !== null && readout.index !== previousIndex) {
        // Tick per point while scrubbing; the start already fired 'light'.
        hapticSelection()
      }
    },
    [cancelTotalTween, clearScrubIndex, publishScrubIndex, updateScrubLabels],
  )

  // A data change (reconciliation, a paid occurrence, a scenario) counts the
  // total instead of snapping. The scrub owns the text while it is active, so
  // the tween only runs when no projection point is selected.
  useLayoutEffect(() => {
    const previous = previousTotalTargetRef.current
    previousTotalTargetRef.current = totalToday
    if (previous === totalToday) return
    if (scrubRef.current !== null) return
    const view = totalRef.current
    if (!view) return

    cancelTotalTween()
    totalTweenActiveRef.current = true
    view.text = formatCOP(previous)
    view.color = processColor(previous < 0 ? colors.error : colors.onSurface)

    const durationMs = Math.max(1, motion.surfaceEnter * 1000)
    const start = Date.now()
    const step = () => {
      const progress = Math.min(1, (Date.now() - start) / durationMs)
      const eased = 1 - (1 - progress) ** 3
      const value = Math.round(previous + (totalToday - previous) * eased)
      view.text = formatCOP(value)
      view.color = processColor(value < 0 ? colors.error : colors.onSurface)
      if (progress < 1) {
        totalTweenRef.current = requestAnimationFrame(step)
        return
      }
      totalTweenRef.current = null
      totalTweenActiveRef.current = false
      view.text = formatCOP(totalToday)
      view.color = processColor(totalToday < 0 ? colors.error : colors.onSurface)
    }
    totalTweenRef.current = requestAnimationFrame(step)
  }, [cancelTotalTween, colors.error, colors.onSurface, motion.surfaceEnter, totalToday])

  // A React commit may contain an older readout than a gesture delivered while rendering.
  useLayoutEffect(() => {
    updateScrubLabels(scrubRef.current)
  })

  useEffect(() => {
    return () => cancelTotalTween()
  }, [cancelTotalTween])

  const handleResetScrub = useCallback(() => {
    scrubRef.current = null
    setScrub(null)
    clearScrubIndex()
    setScrubResetToken((prev) => prev + 1)
  }, [clearScrubIndex])

  const handleHorizonChange = useCallback(
    (next: HorizonOption) => {
      scrubRef.current = null
      setScrub(null)
      clearScrubIndex()
      setHorizonDays(next === '90' ? 90 : 365)
    },
    [clearScrubIndex, setHorizonDays],
  )

  // Reset the scrub only when the plotted series changes identity; unrelated
  // commits (preferences, profile, theme) must keep the active readout.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the series identity is the reset trigger
  useEffect(() => {
    scrubRef.current = null
    setScrub(null)
    clearScrubIndex()
  }, [clearScrubIndex, projection.points, simulatedProjection?.points])

  const projectionStartingTotal = Math.round(totalPocketBalance(state))
  const usableSimulation =
    simulatedProjection && !simulatedProjection.error ? simulatedProjection : null
  const activeProjection = usableSimulation ?? projection
  const simulatedEndDelta = activeProjection.projectedEndTotal - projection.projectedEndTotal
  const breaches = activeProjection.floorBreaches
  const firstBreach = breaches[0] ?? null

  const worstBreach = useMemo(() => {
    if (breaches.length === 0) return null
    let worst = breaches[0]!
    for (let i = 1; i < breaches.length; i++) {
      if (breaches[i]!.projectedTotal < worst.projectedTotal) {
        worst = breaches[i]!
      }
    }
    return worst
  }, [breaches])

  const debtSummary = useMemo(() => {
    const activeDebts = state.debts.filter((d) => d.active && d.balance > 0)
    let totalBalance = 0
    let maxMonths: number | null = 0
    let hasNegativeAmortization = false

    for (const debt of activeDebts) {
      totalBalance += debt.balance
      const sched = generateDebtSchedule(debt, debt.scheduleStartDateISO ?? state.anchorDateISO)
      if (sched.negativeAmortization) {
        hasNegativeAmortization = true
      }
      if (sched.payoffMonths === null) {
        maxMonths = null
      } else if (maxMonths !== null && sched.payoffMonths > maxMonths) {
        maxMonths = sched.payoffMonths
      }
    }

    return {
      count: activeDebts.length,
      totalBalance,
      maxMonths,
      hasNegativeAmortization,
    }
  }, [state.debts, state.anchorDateISO])

  const whatIfSummaryParts = useMemo(
    () => describeScenario(simulation, { state, todayISO }),
    [simulation, state, todayISO],
  )
  const scenarioInsight = useMemo(
    () =>
      usableSimulation
        ? buildScenarioInsight({
            state,
            base: projection,
            scenario: usableSimulation,
            patch: simulation,
            todayISO,
            horizonDays: projectionHorizonDays,
          })
        : null,
    [projection, projectionHorizonDays, simulation, state, todayISO, usableSimulation],
  )
  const activeEventsByDate = useMemo(
    () => indexTimelineEventsByDate(activeProjection.timelineEvents),
    [activeProjection.timelineEvents],
  )

  // The projected yield is an aggregate across every pocket, so it is only
  // shown once, next to the first active pocket that actually earns interest.
  const pocketRows = useMemo(() => {
    const pockets = activePockets(state)
    const firstYieldId = pockets.find((pocket) => pocket.rateEA > 0)?.id ?? null
    return pockets.map((pocket) => ({
      id: pocket.id,
      name: pocketDisplayLabel(pocket),
      rateEA: pocket.rateEA,
      balance: pocket.balance,
      showProjectedYield: pocket.id === firstYieldId,
    }))
  }, [state])
  const contentRef = useRef<ViewRef | null>(null)

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      <View ref={contentRef} layout={{ flex: 1 }}>
        <ScrollView
          layout={{ flex: 1 }}
          contentInsetAdjustmentBehavior="never"
          showsVerticalScrollIndicator={false}
        >
          <ScrollViewContent
            layout={{
              paddingHorizontal: spacing.pageMargin,
              paddingTop: getFloatingHeaderContentOffset(
                insets.top,
                false,
                layout.headerMode === 'compact',
              ),
              paddingBottom:
                getFloatingBottomContentOffset(insets.bottom, layout.adaptive) +
                QUICK_ADD_CONTENT_INSET,
              gap: spacing.lg,
            }}
          >
            {simulatedProjection?.error ? (
              <Card variant="warning" padding={spacing.md} layout={{ gap: spacing.sm }}>
                <Text
                  color={colors.onSurface}
                  fontSize={typography.bodyMd.fontSize}
                  lineHeight={typography.bodyMd.lineHeight}
                  fontWeight={typography.bodyMd.fontWeight}
                >
                  {`No se puede calcular la simulación: ${simulatedProjection.error} Se muestra la proyección base.`}
                </Text>
                <Button title="Quitar escenario" variant="secondary" onPress={resetSimulation} />
              </Card>
            ) : null}
            {recoveryRawJson !== undefined ? (
              <Card variant="warning" padding={spacing.md}>
                <Text
                  color={colors.onSurface}
                  fontSize={typography.bodyMd.fontSize}
                  lineHeight={typography.bodyMd.lineHeight}
                  fontWeight={typography.bodyMd.fontWeight}
                >
                  No se pudieron leer los datos guardados. Se conservó una copia original; guárdala
                  desde Perfil y configuración → Respaldo y datos antes de reiniciar o restaurar.
                </Text>
              </Card>
            ) : null}
            {!state.initialized && recoveryRawJson === undefined ? (
              <EmptyStateCard
                title="Comienza tu proyección financiera"
                description="Empieza con tu saldo de hoy o explora una quincena de ejemplo."
                icon={
                  <Icon
                    name="resumen"
                    layout={{ width: 22, height: 22 }}
                    style={{ tintColor: colors.primary }}
                  />
                }
                primaryAction={{
                  label: 'Ver un ejemplo',
                  onPress: () => rootNavigation.navigate('EjemploSheet'),
                }}
                secondaryAction={{
                  label: 'Ajustar saldo actual',
                  onPress: () => navigation.navigate('AjustarSaldoSheet'),
                }}
              />
            ) : null}

            <HeroBalanceCard
              todayISO={todayISO}
              totalToday={totalToday}
              horizonDays={horizonDays}
              projectedEndTotal={activeProjection.projectedEndTotal}
              simulationEnabled={Boolean(usableSimulation)}
              scrub={scrub}
              dateRef={dateRef}
              totalRef={totalRef}
              onPressReconcile={() => navigation.navigate('AjustarSaldoSheet')}
              onPressResetScrub={handleResetScrub}
            />

            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <View layout={{ flex: 1 }}>
                <SegmentedControl<HorizonOption>
                  options={HORIZON_OPTIONS}
                  value={String(horizonDays) as HorizonOption}
                  onChange={handleHorizonChange}
                  fullWidth
                />
              </View>

              <Button
                title={simulation.enabled ? 'Editar' : 'Escenarios'}
                variant={simulation.enabled ? 'tonal' : 'secondary'}
                size="sm"
                onPress={() => navigation.navigate('WhatIfSheet')}
              />
            </View>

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
                  fontSize={typography.titleMd.fontSize}
                  lineHeight={typography.titleMd.lineHeight}
                  fontWeight={typography.titleMd.fontWeight}
                  numberOfLines={1}
                >
                  Saldo proyectado
                </Text>
                <Text
                  ref={chartDateRef}
                  layout={{ flex: 1 }}
                  font={scrub ? fonts.textTabular : undefined}
                  color={colors.onSurfaceVariant}
                  fontSize={typography.labelSm.fontSize}
                  lineHeight={typography.labelSm.lineHeight}
                  fontWeight={typography.labelSm.fontWeight}
                  numberOfLines={1}
                  textAlign="end"
                >
                  {scrub
                    ? `${formatScrubDate(scrub.dateISO)}${usableSimulation ? ` · Base ${formatCOP(scrub.total, { compact: true })}` : ''}`
                    : 'Desliza o toca la curva'}
                </Text>
              </View>

              {/* The chart and the day panel share one child so the card gap does
                not jump when the panel mounts; its height animates instead. */}
              <View>
                <ProjectionChart
                  points={projection.points}
                  simulatedPoints={usableSimulation?.points ?? null}
                  liquidityFloor={state.liquidityFloor}
                  horizonDays={horizonDays}
                  onScrubChange={handleScrubChange}
                  scrubResetToken={scrubResetToken}
                />

                <DayMovementsPanel
                  store={scrubIndexStore}
                  points={activeProjection.points}
                  eventsByDate={activeEventsByDate}
                  startingTotal={projectionStartingTotal}
                  visible={scrub !== null}
                />
              </View>

              <View
                layout={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: spacing.md,
                }}
              >
                <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                  <View
                    layout={{ width: 8, height: 8 }}
                    style={{ background: colors.primary, cornerRadius: radii.full }}
                  />
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.labelSm.fontSize}
                    lineHeight={typography.labelSm.lineHeight}
                    fontWeight={typography.labelSm.fontWeight}
                  >
                    Proyección actual
                  </Text>
                </View>

                {simulation.enabled ? (
                  <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <View
                      layout={{ width: 8, height: 8 }}
                      style={{ background: colors.outline, cornerRadius: radii.full }}
                    />
                    <Text
                      color={colors.onSurfaceVariant}
                      fontSize={typography.labelSm.fontSize}
                      lineHeight={typography.labelSm.lineHeight}
                      fontWeight={typography.labelSm.fontWeight}
                    >
                      Con este escenario
                    </Text>
                  </View>
                ) : null}

                {state.liquidityFloor > 0 ? (
                  <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <View
                      layout={{ width: 8, height: 8 }}
                      style={{ background: colors.warning, cornerRadius: radii.full }}
                    />
                    <Text
                      color={colors.onSurfaceVariant}
                      fontSize={typography.labelSm.fontSize}
                      lineHeight={typography.labelSm.lineHeight}
                      fontWeight={typography.labelSm.fontWeight}
                    >
                      {`Piso (${formatCOP(state.liquidityFloor, { compact: true })})`}
                    </Text>
                  </View>
                ) : null}
              </View>

              {simulation.enabled ? (
                <>
                  <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                  <View layout={{ gap: spacing.sm }}>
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
                        fontSize={typography.labelMd.fontSize}
                        lineHeight={typography.labelMd.lineHeight}
                        fontWeight={typography.labelMd.fontWeight}
                        layout={{ flex: 1 }}
                        numberOfLines={1}
                      >
                        {activeScenarioName ?? 'Escenario activo'}
                      </Text>
                      <Badge label="Temporal" tone="neutral" size="sm" />
                    </View>

                    <Text
                      color={colors.onSurfaceVariant}
                      fontSize={typography.bodySm.fontSize}
                      lineHeight={typography.bodySm.lineHeight}
                      fontWeight={typography.bodySm.fontWeight}
                    >
                      {whatIfSummaryParts.length > 0
                        ? whatIfSummaryParts.join(' · ')
                        : 'Simulación activa sin ajustes adicionales.'}
                    </Text>

                    {scenarioInsight ? (
                      <Text
                        color={colors.onSurface}
                        fontSize={typography.bodySm.fontSize}
                        lineHeight={typography.bodySm.lineHeight}
                        fontWeight={typography.bodySm.fontWeight}
                      >
                        {`${scenarioInsight.headline}. ${scenarioInsight.detail}`}
                      </Text>
                    ) : null}
                    {usableSimulation ? (
                      <Text
                        color={colors.onSurfaceVariant}
                        fontSize={typography.bodySm.fontSize}
                        lineHeight={typography.bodySm.lineHeight}
                        fontWeight={typography.bodySm.fontWeight}
                      >
                        {`Al final del horizonte: ${formatCOP(simulatedEndDelta, { signed: true })} frente a la base.`}
                      </Text>
                    ) : null}

                    <View
                      layout={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: spacing.sm,
                      }}
                    >
                      <Button
                        title="Editar"
                        variant="secondary"
                        size="sm"
                        onPress={() => navigation.navigate('WhatIfSheet')}
                      />
                      <Button
                        title="Quitar escenario"
                        variant="ghost"
                        size="sm"
                        onPress={resetSimulation}
                      />
                    </View>
                  </View>
                </>
              ) : null}
            </Card>

            {firstBreach && worstBreach ? (
              <Card variant="warning" padding={spacing.lg} layout={{ gap: spacing.sm }}>
                <View
                  layout={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: spacing.sm,
                  }}
                >
                  <View
                    layout={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: spacing.sm,
                      flex: 1,
                    }}
                  >
                    <Icon
                      name="alert"
                      layout={{ width: 18, height: 18 }}
                      style={{ tintColor: colors.onWarningContainer }}
                    />
                    <Text
                      color={colors.onWarningContainer}
                      fontSize={typography.titleMd.fontSize}
                      lineHeight={typography.titleMd.lineHeight}
                      fontWeight={typography.titleMd.fontWeight}
                      numberOfLines={1}
                    >
                      {usableSimulation ? 'Alerta en escenario' : 'Alerta de piso mínimo'}
                    </Text>
                  </View>

                  <Button
                    title="Editar piso"
                    variant="secondary"
                    size="sm"
                    onPress={() => navigation.navigate('EditarPisoSheet')}
                  />
                </View>

                <Text
                  color={colors.onWarningContainer}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight={typography.bodySm.fontWeight}
                >
                  {`Primer cruce el ${formatSpanishDate(firstBreach.dateISO, 'medium')}. Punto más bajo: ${formatCOP(worstBreach.projectedTotal)} el ${formatSpanishDate(worstBreach.dateISO, 'medium')} (déficit de ${formatCOP(worstBreach.deficit)} frente al piso de ${formatCOP(state.liquidityFloor)}).`}
                </Text>
                <Button
                  title={usableSimulation ? 'Editar escenario' : 'Explorar escenarios'}
                  variant="secondary"
                  onPress={() =>
                    usableSimulation
                      ? navigation.navigate('WhatIfSheet')
                      : navigation.navigate('WhatIfSheet', { intent: 'income' })
                  }
                />
              </Card>
            ) : state.liquidityFloor > 0 ? (
              <Card variant="surface" padding={spacing.lg}>
                <View
                  layout={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: spacing.md,
                  }}
                >
                  <View layout={{ flex: 1, flexDirection: 'row', gap: spacing.xs }}>
                    <Icon
                      name="check"
                      layout={{ width: 16, height: 16, marginTop: 3 }}
                      style={{ tintColor: colors.primary }}
                    />
                    <View layout={{ flex: 1, gap: spacing.xxs }}>
                      <Text
                        color={colors.onSurface}
                        fontSize={typography.titleMd.fontSize}
                        lineHeight={typography.titleMd.lineHeight}
                        fontWeight={typography.titleMd.fontWeight}
                      >
                        Liquidez sobre el piso mínimo
                      </Text>
                      <Text
                        color={colors.onSurfaceVariant}
                        fontSize={typography.bodySm.fontSize}
                        lineHeight={typography.bodySm.lineHeight}
                        fontWeight={typography.bodySm.fontWeight}
                      >
                        {`Piso: ${formatCOP(state.liquidityFloor)} · Mínimo proyectado: ${formatCOP(activeProjection.lowestPoint?.total ?? totalToday)}`}
                      </Text>
                    </View>
                  </View>

                  <Button
                    title="Editar piso"
                    variant="subtle"
                    size="sm"
                    onPress={() => navigation.navigate('EditarPisoSheet')}
                  />
                </View>
              </Card>
            ) : (
              <Card variant="low" padding={spacing.lg}>
                <View
                  layout={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: spacing.md,
                  }}
                >
                  <View layout={{ flex: 1, gap: spacing.xxs }}>
                    <Text
                      color={colors.onSurface}
                      fontSize={typography.titleMd.fontSize}
                      lineHeight={typography.titleMd.lineHeight}
                      fontWeight={typography.titleMd.fontWeight}
                    >
                      Piso mínimo de liquidez
                    </Text>
                    <Text
                      color={colors.onSurfaceVariant}
                      fontSize={typography.bodySm.fontSize}
                      lineHeight={typography.bodySm.lineHeight}
                      fontWeight={typography.bodySm.fontWeight}
                    >
                      Define un umbral para recibir alertas tempranas en tu curva.
                    </Text>
                  </View>

                  <Button
                    title="Editar piso"
                    variant="subtle"
                    size="sm"
                    onPress={() => navigation.navigate('EditarPisoSheet')}
                  />
                </View>
              </Card>
            )}

            <PayrollSummaryCard />

            <Card variant="surface" padding={0}>
              {pocketRows.map((pocket) => (
                <View key={pocket.id}>
                  <View
                    layout={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingHorizontal: spacing.lg,
                      paddingRight: spacing.lg + QUICK_ADD_FAB_SIZE,
                      paddingVertical: spacing.md,
                      gap: spacing.md,
                    }}
                  >
                    <View layout={{ flex: 1, gap: spacing.xxs }}>
                      <Text
                        color={colors.onSurface}
                        fontSize={typography.titleMd.fontSize}
                        lineHeight={typography.titleMd.lineHeight}
                        fontWeight={typography.titleMd.fontWeight}
                        numberOfLines={1}
                      >
                        {pocket.name}
                      </Text>
                      <Text
                        color={colors.onSurfaceVariant}
                        fontSize={typography.bodySm.fontSize}
                        lineHeight={typography.bodySm.lineHeight}
                        fontWeight={typography.bodySm.fontWeight}
                        numberOfLines={1}
                      >
                        {pocket.rateEA > 0
                          ? `${(pocket.rateEA * 100).toFixed(1)}% E.A.${pocket.showProjectedYield && activeProjection.projectedTotalInterestEarned > 0 ? ` · +${formatCOP(activeProjection.projectedTotalInterestEarned, { compact: true })} rend.` : ''}`
                          : 'Sin rendimiento'}
                      </Text>
                    </View>
                    <Text
                      color={pocket.rateEA > 0 ? colors.primary : colors.onSurface}
                      font={fonts.tabularBold}
                      fontSize={typography.titleLg.fontSize}
                      lineHeight={typography.titleLg.lineHeight}
                      numberOfLines={1}
                    >
                      {formatCOP(pocket.balance)}
                    </Text>
                  </View>

                  <View
                    layout={{ height: 1, marginHorizontal: spacing.lg }}
                    style={{ background: colors.outlineVariant }}
                  />
                </View>
              ))}

              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingHorizontal: spacing.lg,
                  paddingRight: spacing.lg + QUICK_ADD_FAB_SIZE,
                  paddingVertical: spacing.md,
                  gap: spacing.md,
                }}
              >
                <View layout={{ flex: 1, gap: spacing.xxs }}>
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.titleMd.fontSize}
                    lineHeight={typography.titleMd.lineHeight}
                    fontWeight={typography.titleMd.fontWeight}
                    numberOfLines={1}
                  >
                    Deuda total activa
                  </Text>
                  <Text
                    color={
                      debtSummary.hasNegativeAmortization ? colors.error : colors.onSurfaceVariant
                    }
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                    fontWeight={typography.bodySm.fontWeight}
                    numberOfLines={1}
                  >
                    {debtSummary.count === 0
                      ? 'Sin deudas activas'
                      : debtSummary.hasNegativeAmortization
                        ? 'Cuota no cubre intereses'
                        : debtSummary.maxMonths !== null
                          ? `${debtSummary.count} activa${debtSummary.count > 1 ? 's' : ''} · Libre en ${debtSummary.maxMonths} m`
                          : `${debtSummary.count} deuda${debtSummary.count > 1 ? 's' : ''} activa${debtSummary.count > 1 ? 's' : ''}`}
                  </Text>
                </View>
                <Text
                  color={debtSummary.totalBalance > 0 ? colors.onSurface : colors.primary}
                  font={fonts.tabularBold}
                  fontSize={typography.titleLg.fontSize}
                  lineHeight={typography.titleLg.lineHeight}
                  numberOfLines={1}
                >
                  {formatCOP(debtSummary.totalBalance)}
                </Text>
              </View>
            </Card>
          </ScrollViewContent>
        </ScrollView>
      </View>

      <QuickAddFab />

      <FloatingHeader title="Resumen" blurSourceRef={contentRef} />
    </View>
  )
}
