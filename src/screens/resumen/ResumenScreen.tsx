import { useNavigation } from 'nitro-ui-navigation'
import {
  Image,
  processColor,
  ScrollView,
  ScrollViewContent,
  Text,
  useSafeAreaInsets,
  View,
  type ViewDefinitionMap,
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
import { icons } from '../../assets/icons'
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
  QuickAddFab,
  SegmentedControl,
  type SegmentedOption,
} from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { generateDebtSchedule } from '../../domain/amortization'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { ResumenStackParamList, StackNavigationProp } from '../../navigation/types'
import {
  useFinancialActions,
  useFinancialFlags,
  useFinancialSimulation,
  useFinancialState,
  useHorizonDays,
  useProjection,
  useSimulatedProjection,
  useTodayISO,
} from '../../state/financialSelectors'
import { clearMovementRegistry } from '../../state/movementRegistry'
import { useReceipts } from '../../state/ReceiptStore'
import { useTheme } from '../../theme/tokens'

type HorizonOption = '90' | '365'

const HORIZON_OPTIONS: ReadonlyArray<SegmentedOption<HorizonOption>> = [
  { value: '90', label: 'Corto plazo' },
  { value: '365', label: '12 meses' },
]

interface HeroBalanceCardProps {
  todayISO: string
  totalToday: number
  horizonDays: 90 | 365
  projectedEndTotal: number
  baseProjectedEndTotal: number
  simulationEnabled: boolean
  scrub: ChartScrubReadout | null
  dateRef: RefObject<ViewDefinitionMap['Text']['view'] | null>
  totalRef: RefObject<ViewDefinitionMap['Text']['view'] | null>
  simulationRef: RefObject<ViewDefinitionMap['Text']['view'] | null>
  onPressReconcile: () => void
  onPressResetScrub: () => void
}

function HeroBalanceCard({
  todayISO,
  totalToday,
  horizonDays,
  projectedEndTotal,
  baseProjectedEndTotal,
  simulationEnabled,
  scrub,
  dateRef,
  totalRef,
  simulationRef,
  onPressReconcile,
  onPressResetScrub,
}: HeroBalanceCardProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const { viewRef: heroPressRef, gestureRecognizers: heroPressGestures } = usePressFeedback({
    onPress: onPressReconcile,
    pressedScale: 0.985,
  })
  useAccessibility(heroPressRef, 'Ajustar saldo real hoy', 'button', true, false, onPressReconcile)

  const displayedTotal = scrub
    ? simulationEnabled && scrub.simulatedTotal !== undefined
      ? scrub.simulatedTotal
      : scrub.total
    : totalToday

  const dateLabel = scrub
    ? `${formatSpanishDate(scrub.dateISO, 'medium')}${simulationEnabled ? ' · Simulación' : ''}`
    : `Saldo real hoy · ${formatSpanishDate(todayISO, 'medium')}`

  const simEndDelta = projectedEndTotal - baseProjectedEndTotal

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
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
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
            {scrub === null ? (
              <Image
                image={icons.edit}
                resizeMode="contain"
                layout={{ width: 14, height: 14 }}
                style={{ tintColor: colors.primary }}
              />
            ) : null}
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

        <View layout={{ alignItems: 'flex-end', gap: 2, paddingBottom: 4 }}>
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

      {scrub !== null && simulationEnabled && scrub.simulatedTotal !== undefined ? (
        <Text
          ref={simulationRef}
          color={colors.onSurfaceVariant}
          font={fonts.tabularRegular}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          numberOfLines={1}
        >
          {`Base: ${formatCOP(scrub.total)} · Simulado: ${formatCOP(scrub.simulatedTotal)}`}
        </Text>
      ) : null}

      {scrub !== null || simulationEnabled ? (
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: scrub !== null ? 'space-between' : 'flex-end',
            gap: spacing.sm,
          }}
        >
          {scrub !== null ? (
            <Button title="Hoy" variant="ghost" size="sm" onPress={onPressResetScrub} />
          ) : null}

          {simulationEnabled ? (
            <Badge
              label={`${formatCOP(simEndDelta, { signed: true })} escenario`}
              tone={simEndDelta >= 0 ? 'primary' : 'warning'}
              size="sm"
              tabular
            />
          ) : null}
        </View>
      ) : null}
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
  const projection = useProjection('preference')
  const simulation = useFinancialSimulation()
  const simulatedProjection = useSimulatedProjection()
  const { setHorizonDays, resetSimulation, loadSampleData } = useFinancialActions()
  const { clearAll: clearReceipts } = useReceipts()

  const { colors, fonts, radii, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
  const navigation = useNavigation<StackNavigationProp<ResumenStackParamList, 'ResumenHome'>>()

  const [scrub, setScrub] = useState<ChartScrubReadout | null>(null)
  const scrubRef = useRef<ChartScrubReadout | null>(null)
  const [scrubResetToken, setScrubResetToken] = useState<number>(0)
  const dateRef = useRef<ViewDefinitionMap['Text']['view'] | null>(null)
  const totalRef = useRef<ViewDefinitionMap['Text']['view'] | null>(null)
  const simulationRef = useRef<ViewDefinitionMap['Text']['view'] | null>(null)
  const chartDateRef = useRef<ViewDefinitionMap['Text']['view'] | null>(null)

  const updateScrubLabels = useCallback(
    (readout: ChartScrubReadout | null) => {
      const showSimulation =
        simulation.enabled && Boolean(simulatedProjection && !simulatedProjection.error)
      const total = readout
        ? showSimulation && readout.simulatedTotal !== undefined
          ? readout.simulatedTotal
          : readout.total
        : state.pockets.operatingBalance + state.pockets.remuneratedBalance
      if (dateRef.current) {
        dateRef.current.text = readout
          ? `${formatSpanishDate(readout.dateISO, 'medium')}${showSimulation ? ' · Simulación' : ''}`
          : `Saldo real hoy · ${formatSpanishDate(todayISO, 'medium')}`
      }
      if (totalRef.current) {
        totalRef.current.text = formatCOP(total)
        totalRef.current.color = processColor(total < 0 ? colors.error : colors.onSurface)
      }
      if (chartDateRef.current) {
        chartDateRef.current.text = readout
          ? formatSpanishDate(readout.dateISO, 'medium')
          : 'Desliza o toca la curva'
      }
      if (simulationRef.current && readout?.simulatedTotal !== undefined) {
        simulationRef.current.text = `Base: ${formatCOP(readout.total)} · Simulado: ${formatCOP(readout.simulatedTotal)}`
      }
    },
    [
      colors.error,
      colors.onSurface,
      simulation.enabled,
      simulatedProjection,
      state.pockets.operatingBalance,
      state.pockets.remuneratedBalance,
      todayISO,
    ],
  )

  const handleScrubChange = useCallback(
    (readout: ChartScrubReadout | null) => {
      const wasScrubbing = scrubRef.current !== null
      scrubRef.current = readout
      updateScrubLabels(readout)
      if (wasScrubbing !== (readout !== null)) setScrub(readout)
    },
    [updateScrubLabels],
  )

  // A React commit may contain an older readout than a gesture delivered while rendering.
  useLayoutEffect(() => {
    updateScrubLabels(scrubRef.current)
  })

  const handleResetScrub = useCallback(() => {
    scrubRef.current = null
    setScrub(null)
    setScrubResetToken((prev) => prev + 1)
  }, [])

  const handleHorizonChange = useCallback(
    (next: HorizonOption) => {
      scrubRef.current = null
      setScrub(null)
      setHorizonDays(next === '90' ? 90 : 365)
    },
    [setHorizonDays],
  )

  // Reset the scrub only when the plotted series changes identity; unrelated
  // commits (preferences, profile, theme) must keep the active readout.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the series identity is the reset trigger
  useEffect(() => {
    scrubRef.current = null
    setScrub(null)
  }, [projection.points, simulatedProjection?.points])

  const totalToday = state.pockets.operatingBalance + state.pockets.remuneratedBalance

  const usableSimulation =
    simulatedProjection && !simulatedProjection.error ? simulatedProjection : null
  const activeProjection = usableSimulation ?? projection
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

  const whatIfSummaryParts = useMemo(() => {
    const parts: string[] = []
    if (simulation.extraMonthlyIncome > 0) {
      parts.push(
        `${formatCOP(simulation.extraMonthlyIncome, { compact: true })} más disponible/mes`,
      )
    }
    if (simulation.extraMonthlyExpense > 0) {
      parts.push(`${formatCOP(simulation.extraMonthlyExpense, { compact: true })} gasto extra/mes`)
    }
    if (simulation.oneTimeDeltaToday !== 0) {
      parts.push(`${formatCOP(simulation.oneTimeDeltaToday, { signed: true, compact: true })} hoy`)
    }
    if (simulation.extraDebtMonthlyPayment > 0) {
      parts.push(`+${formatCOP(simulation.extraDebtMonthlyPayment, { compact: true })} abono deuda`)
    }
    if (simulation.remuneratedRateOverrideEA !== undefined) {
      parts.push(`${(simulation.remuneratedRateOverrideEA * 100).toFixed(1)}% E.A.`)
    }
    return parts
  }, [simulation])

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      <ScrollView
        layout={{ flex: 1 }}
        contentInsetAdjustmentBehavior="never"
        showsVerticalScrollIndicator={false}
      >
        <ScrollViewContent
          layout={{
            paddingHorizontal: spacing.pageMargin,
            paddingTop: getFloatingHeaderContentOffset(insets.top),
            paddingBottom: getFloatingBottomContentOffset(insets.bottom) + QUICK_ADD_CONTENT_INSET,
            gap: spacing.lg,
          }}
        >
          {simulatedProjection?.error ? (
            <Card variant="warning" padding={spacing.md} layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.bodyMd.fontSize}
                lineHeight={typography.bodyMd.lineHeight}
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
              >
                No se pudieron leer los datos guardados. Se conservó una copia original; guárdala
                desde Perfil y configuración → Respaldo y datos antes de reiniciar o restaurar.
              </Text>
            </Card>
          ) : null}
          {!state.initialized && recoveryRawJson === undefined ? (
            <EmptyStateCard
              title="Comienza tu proyección financiera"
              description="Inicia con tu saldo bancario real de hoy o carga datos de ejemplo para explorar tu liquidez proyectada a 12 meses."
              icon={
                <Image
                  image={icons.resumen}
                  layout={{ width: 22, height: 22 }}
                  style={{ tintColor: colors.primary }}
                />
              }
              primaryAction={{
                label: 'Cargar datos de ejemplo',
                onPress: () => {
                  loadSampleData()
                  clearReceipts()
                  clearMovementRegistry()
                },
              }}
              secondaryAction={{
                label: 'Ajustar saldo real hoy',
                onPress: () => navigation.navigate('AjustarSaldoSheet'),
              }}
            />
          ) : null}

          <HeroBalanceCard
            todayISO={todayISO}
            totalToday={totalToday}
            horizonDays={horizonDays}
            projectedEndTotal={activeProjection.projectedEndTotal}
            baseProjectedEndTotal={projection.projectedEndTotal}
            simulationEnabled={Boolean(usableSimulation)}
            scrub={scrub}
            dateRef={dateRef}
            totalRef={totalRef}
            simulationRef={simulationRef}
            onPressReconcile={() => navigation.navigate('AjustarSaldoSheet')}
            onPressResetScrub={handleResetScrub}
          />

          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: spacing.sm,
            }}
          >
            <SegmentedControl<HorizonOption>
              options={HORIZON_OPTIONS}
              value={String(horizonDays) as HorizonOption}
              onChange={handleHorizonChange}
            />

            <Button
              title={simulation.enabled ? 'Editar escenario' : 'Explorar escenarios'}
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
                Curva de liquidez
              </Text>
              <Text
                ref={chartDateRef}
                layout={{ flex: 1 }}
                color={colors.onSurfaceVariant}
                fontSize={typography.labelSm.fontSize}
                lineHeight={typography.labelSm.lineHeight}
                fontWeight={typography.labelSm.fontWeight}
                numberOfLines={1}
                textAlign="end"
              >
                {scrub ? formatSpanishDate(scrub.dateISO, 'medium') : 'Desliza o toca la curva'}
              </Text>
            </View>

            <ProjectionChart
              points={projection.points}
              simulatedPoints={usableSimulation?.points ?? null}
              liquidityFloor={state.liquidityFloor}
              horizonDays={horizonDays}
              onScrubChange={handleScrubChange}
              scrubResetToken={scrubResetToken}
            />

            <View
              layout={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: spacing.md,
              }}
            >
              <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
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
                <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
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
                <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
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
                    >
                      Escenario activo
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
                  layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1 }}
                >
                  <Image
                    image={icons.alert}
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
                title="Explorar escenarios"
                variant="secondary"
                onPress={() => navigation.navigate('WhatIfSheet')}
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
                <View layout={{ flex: 1, gap: 2 }}>
                  <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                    <Image
                      image={icons.check}
                      layout={{ width: 16, height: 16 }}
                      style={{ tintColor: colors.primary }}
                    />
                    <Text
                      color={colors.onSurface}
                      fontSize={typography.titleMd.fontSize}
                      lineHeight={typography.titleMd.lineHeight}
                      fontWeight={typography.titleMd.fontWeight}
                    >
                      Liquidez sobre el piso mínimo
                    </Text>
                  </View>
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                    fontWeight={typography.bodySm.fontWeight}
                  >
                    {`Piso: ${formatCOP(state.liquidityFloor)} · Mínimo proyectado: ${formatCOP(activeProjection.lowestPoint?.total ?? totalToday)}`}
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
                <View layout={{ flex: 1, gap: 2 }}>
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

          <Card variant="surface" padding={0}>
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: spacing.lg,
                paddingVertical: spacing.md,
                gap: spacing.md,
              }}
            >
              <View layout={{ flex: 1, gap: 2 }}>
                <Text
                  color={colors.onSurface}
                  fontSize={typography.titleMd.fontSize}
                  lineHeight={typography.titleMd.lineHeight}
                  fontWeight={typography.titleMd.fontWeight}
                  numberOfLines={1}
                >
                  Bolsillo remunerado
                </Text>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight={typography.bodySm.fontWeight}
                  numberOfLines={1}
                >
                  {`${(state.pockets.remuneratedRateEA * 100).toFixed(1)}% E.A. · +${formatCOP(activeProjection.projectedTotalInterestEarned, { compact: true })} rend.`}
                </Text>
              </View>
              <Text
                color={colors.primary}
                font={fonts.tabularBold}
                fontSize={typography.titleLg.fontSize}
                lineHeight={typography.titleLg.lineHeight}
                numberOfLines={1}
              >
                {formatCOP(state.pockets.remuneratedBalance)}
              </Text>
            </View>

            <View
              layout={{ height: 1, marginHorizontal: spacing.lg }}
              style={{ background: colors.outlineVariant }}
            />

            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: spacing.lg,
                paddingVertical: spacing.md,
                gap: spacing.md,
              }}
            >
              <View layout={{ flex: 1, gap: 2 }}>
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

      <QuickAddFab />

      <FloatingHeader title="Resumen" subtitle={horizonDays === 90 ? '90 días' : '12 meses'} />
    </View>
  )
}
