import { useNavigation } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { type ReactNode, useRef } from 'react'
import { ProjectionChart } from '../../components/ProjectionChart'
import {
  Badge,
  Button,
  Card,
  FloatingHeader,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  QUICK_ADD_CONTENT_INSET,
  QuickAddFab,
  SegmentedControl,
  type SegmentedOption,
} from '../../components/ui'
import { ProgressBar } from '../../components/ui/ProgressBar'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { formatCOP } from '../../domain/format'
import type {
  PlanStackParamList,
  RootStackParamList,
  StackNavigationProp,
} from '../../navigation/types'
import {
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
  useSafeToSpend,
  useSavedScenarios,
  useSimulatedProjection,
  useStateRevision,
  useTodayISO,
} from '../../state/financialSelectors'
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
  YearProjectionContext,
} from '../../state/financialSelectors'
import { useScreenFocused } from '../../navigation/useScreenFocused'
import { useTheme } from '../../theme/tokens'

type HorizonOption = '90' | '365'

const HORIZON_OPTIONS: ReadonlyArray<SegmentedOption<HorizonOption>> = [
  { value: '90', label: 'Corto plazo' },
  { value: '365', label: '12 meses' },
]

function PlanLink({
  title,
  subtitle,
  value,
  onPress,
}: {
  title: string
  subtitle: string
  value?: string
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
          {title}
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          numberOfLines={1}
        >
          {subtitle}
        </Text>
      </View>
      {value !== undefined ? (
        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          numberOfLines={1}
        >
          {value}
        </Text>
      ) : null}
    </View>
  )
}

function ProjectionCard({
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
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const safe = useSafeToSpend()
  const { colors, spacing, typography } = useTheme()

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
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight={typography.titleLg.fontWeight}
          >
            Proyección
          </Text>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            numberOfLines={1}
          >
            {safe.source === 'estimated'
              ? 'Con una fecha de pago estimada'
              : 'Con tus pagos y tu fecha de pago'}
          </Text>
        </View>
        {simulation.enabled ? <Badge label="Escenario" tone="neutral" size="sm" /> : null}
      </View>

      <SegmentedControl<HorizonOption>
        options={HORIZON_OPTIONS}
        value={String(horizon) as HorizonOption}
        onChange={(value) => setHorizonDays(value === '90' ? 90 : 365)}
        fullWidth
      />

      <ProjectionChart
        points={projection.points}
        simulatedPoints={simulation.enabled ? (simulated?.points ?? null) : null}
        liquidityFloor={state.liquidityFloor}
        horizonDays={horizon}
      />

      <View layout={{ flexDirection: 'row', gap: spacing.md }}>
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
          >
            Al final del periodo
          </Text>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight={typography.titleLg.fontWeight}
            numberOfLines={1}
          >
            {formatCOP(projection.projectedEndTotal, { compact: true })}
          </Text>
        </View>
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
          >
            Punto más bajo
          </Text>
          <Text
            color={
              (projection.lowestPoint?.total ?? 0) < state.liquidityFloor
                ? colors.error
                : colors.onSurface
            }
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight={typography.titleLg.fontWeight}
            numberOfLines={1}
          >
            {formatCOP(projection.lowestPoint?.total ?? 0, { compact: true })}
          </Text>
        </View>
      </View>

      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
      >
        {todayISO === safe.nextPaydayISO
          ? 'Hoy es tu día de pago: el disponible ya incluye lo que te llega.'
          : `Tu próximo pago es el ${safe.nextPaydayISO.slice(8, 10)}/${safe.nextPaydayISO.slice(5, 7)}.`}
      </Text>

      {advanced ? (
        <Button
          title={simulation.enabled ? 'Editar escenario' : 'Simular un cambio'}
          variant="secondary"
          size="sm"
          onPress={onOpenScenarios}
        />
      ) : null}
    </Card>
  )
}

function DebtSummary({
  onPress,
  onSimulateCredit,
}: {
  onPress: () => void
  onSimulateCredit: () => void
}) {
  const state = useFinancialState()
  const { colors, spacing, typography } = useTheme()
  const activeDebts = state.debts.filter((debt) => debt.active && debt.balance > 0)
  if (activeDebts.length === 0) return null
  const totalBalance = activeDebts.reduce((sum, debt) => sum + debt.balance, 0)
  const monthly = activeDebts.reduce((sum, debt) => sum + debt.monthlyPayment, 0)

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
          Deudas
        </Text>
        <Badge
          label={`${activeDebts.length} activa${activeDebts.length === 1 ? '' : 's'}`}
          tone="neutral"
          size="sm"
        />
      </View>
      <View layout={{ flexDirection: 'row', gap: spacing.md }}>
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
          >
            Saldo total
          </Text>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight={typography.titleLg.fontWeight}
            numberOfLines={1}
          >
            {formatCOP(totalBalance, { compact: true })}
          </Text>
        </View>
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
          >
            Cuotas al mes
          </Text>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight={typography.titleLg.fontWeight}
            numberOfLines={1}
          >
            {formatCOP(monthly, { compact: true })}
          </Text>
        </View>
      </View>
      <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
        <Button
          title="Ver plan de pago"
          variant="secondary"
          size="sm"
          layout={{ flex: 1 }}
          onPress={onPress}
        />
        <Button
          title="Simular crédito"
          variant="ghost"
          size="sm"
          layout={{ flex: 1 }}
          onPress={onSimulateCredit}
        />
      </View>
    </Card>
  )
}

function GoalsCard({ onCreate, onOpen }: { onCreate: () => void; onOpen: () => void }) {
  const goals = useGoalProgress()
  const { colors, spacing, typography } = useTheme()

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
          Metas
        </Text>
        <Button title="Nueva" variant="ghost" size="sm" onPress={onCreate} />
      </View>
      {goals.length === 0 ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
        >
          Crea una meta y te decimos cuánto apartar en cada pago.
        </Text>
      ) : (
        <View layout={{ gap: spacing.md }}>
          {goals.map((progress) => (
            <View key={progress.goal.id} layout={{ gap: spacing.xs }}>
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
                  {`${Math.round(progress.progress * 100)}%`}
                </Text>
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
                {formatCOP(progress.saved)} de {formatCOP(progress.target)}
                {progress.requiredPerPayday !== null && progress.remaining > 0
                  ? ` · aparta ${formatCOP(progress.requiredPerPayday)} por pago`
                  : ''}
              </Text>
            </View>
          ))}
        </View>
      )}
      {goals.length > 0 ? (
        <Button title="Gestionar metas" variant="ghost" size="sm" onPress={onOpen} />
      ) : null}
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
 * Tabs stay mounted after their first visit, so a hidden Plan would otherwise
 * recompute its cards and the projection chart on each store commit. While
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
  const { colors, spacing } = useTheme()
  const advanced = experience === 'advanced'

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
          <ProjectionCard
            advanced={advanced}
            onOpenScenarios={() => navigation.navigate('WhatIfSheet')}
          />

          <Card variant="surface" padding={spacing.lg}>
            <PlanLink
              title="Línea temporal"
              subtitle="Ingresos y gastos futuros"
              onPress={() => navigation.navigate('LineaTemporalHome')}
            />
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <PlanLink
              title="Deudas y por cobrar"
              subtitle="Cuotas, abonos y cobros"
              onPress={() => navigation.navigate('DeudasHome')}
            />
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <PlanLink
              title="Trabajo"
              subtitle="Salario, prestaciones y otros cálculos"
              onPress={() => rootNavigation.navigate('Prestaciones')}
            />
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <PlanLink
              title="Horas extra"
              subtitle="Recargos nocturnos, domingos y festivos"
              onPress={() => rootNavigation.navigate('HorasExtraSheet')}
            />
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <PlanLink
              title="Colchón"
              subtitle="El saldo que quieres proteger"
              value={formatCOP(state.liquidityFloor, { compact: true })}
              onPress={() => navigation.navigate('EditarPisoSheet')}
            />
          </Card>

          <DebtSummary
            onPress={() => navigation.navigate('DeudaPlanSheet')}
            onSimulateCredit={() => navigation.navigate('CreditSimulatorSheet')}
          />
          <GoalsCard
            onCreate={() => rootNavigation.navigate('MetaFormSheet')}
            onOpen={() => navigation.navigate('MetasHome')}
          />

          {advanced ? (
            <Button
              title="Ocultar opciones avanzadas"
              variant="ghost"
              size="sm"
              onPress={() => setExperienceMode('simple')}
            />
          ) : null}
        </ScrollViewContent>
      </ScrollView>
      <QuickAddFab />
      <FloatingHeader title="Plan" />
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
