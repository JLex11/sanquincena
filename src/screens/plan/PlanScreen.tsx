import { useNavigation } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { type ReactNode, useRef } from 'react'
import { Icon, type IconName } from '../../assets/icons'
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
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { TimelineEvent } from '../../domain/types'
import { activeVehicle } from '../../domain/vehicles'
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
  YearProjectionContext,
} from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { nextTimelineEvents } from './timelinePreview'

type HorizonOption = '90' | '365'

const HORIZON_OPTIONS: ReadonlyArray<SegmentedOption<HorizonOption>> = [
  { value: '90', label: 'Corto plazo' },
  { value: '365', label: '12 meses' },
]

function PlanLink({
  icon,
  title,
  subtitle,
  value,
  onPress,
}: {
  icon: IconName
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
      <Icon
        name={icon}
        resizeMode="contain"
        layout={{ width: 26, height: 26 }}
        style={{ tintColor: colors.onSurfaceVariant }}
      />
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

/**
 * Línea temporal as its own card: header, the next movements at a glance in
 * compact rows, and a bottom fade carrying the call to open the full
 * timeline. The whole card navigates (Card's press feedback + button role).
 * The last row intentionally slides underneath the gradient and CTA — this
 * is a preview, not a complete list. The gradient carries the card radius
 * so its square corners never cover the card's bottom border.
 */
function TimelinePreviewCard({ onPress }: { onPress: () => void }) {
  const { colors, radii, spacing, typography } = useTheme()
  const projection = useProjection()
  const todayISO = useTodayISO()
  const events = nextTimelineEvents(projection.timelineEvents, todayISO, 3)

  return (
    <Card
      variant="surface"
      padding={0}
      layout={{ overflow: 'hidden' }}
      onPress={onPress}
      accessibilityLabel="Línea temporal. Ver movimientos próximos"
    >
      <View
        layout={{ padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.lg + spacing.xs }}
      >
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <Icon
            name="timeline"
            resizeMode="contain"
            layout={{ width: 26, height: 26 }}
            style={{ tintColor: colors.onSurfaceVariant }}
          />
          <Text
            color={colors.onSurface}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight="semibold"
            numberOfLines={1}
          >
            Línea temporal
          </Text>
        </View>
        {events.length > 0 ? (
          events.map((event) => <TimelinePreviewRow key={event.key} event={event} />)
        ) : (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
            numberOfLines={1}
          >
            Sin movimientos próximos
          </Text>
        )}
      </View>
      <View
        isUserInteractionEnabled={false}
        layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 56 }}
        style={{
          cornerRadius: radii.lg,
          background: {
            type: 'linear-gradient',
            colors: [
              `${colors.surface}00`,
              `${colors.surface}D9`,
              `${colors.surface}F2`,
              colors.surface,
            ],
            locations: [0, 0.5, 0.7, 1],
            start: { x: 0.5, y: 0 },
            end: { x: 0.5, y: 1 },
          },
        }}
      />
      <View
        isUserInteractionEnabled={false}
        layout={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: spacing.md,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.xs,
        }}
      >
        <Text
          color={colors.onSurface}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
          fontWeight="semibold"
          numberOfLines={1}
        >
          Ver línea temporal
        </Text>
        <Icon
          name="arrow"
          resizeMode="contain"
          layout={{ width: 16, height: 16 }}
          style={{ tintColor: colors.onSurface }}
        />
      </View>
    </Card>
  )
}

/** Compact preview row: short date, title, and the signed amount by tone. */
function TimelinePreviewRow({ event }: { event: TimelineEvent }) {
  const { colors, spacing, typography, fonts } = useTheme()
  const amount =
    event.kind === 'transfer' ? formatCOP(event.amount) : formatCOP(event.amount, { signed: true })
  const amountColor =
    event.kind === 'income'
      ? colors.primary
      : event.kind === 'expense'
        ? colors.onSurface
        : colors.onSurfaceVariant

  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <View layout={{ width: 72 }}>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          numberOfLines={1}
        >
          {formatSpanishDate(event.scheduledDateISO, 'short')}
        </Text>
      </View>
      <View layout={{ flex: 1 }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
          fontWeight="medium"
          numberOfLines={1}
        >
          {event.title}
        </Text>
      </View>
      <Text
        color={amountColor}
        font={fonts.tabularBold}
        fontSize={typography.bodyMd.fontSize}
        lineHeight={typography.bodyMd.lineHeight}
        textAlign="end"
        numberOfLines={1}
      >
        {amount}
      </Text>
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
  const { colors, spacing, typography } = useTheme()

  return (
    <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
        }}
      >
        <Text
          color={colors.onSurface}
          fontSize={typography.titleLg.fontSize}
          lineHeight={typography.titleLg.lineHeight}
          fontWeight={typography.titleLg.fontWeight}
          layout={{ flex: 1 }}
        >
          Proyección
        </Text>
        {simulation.enabled ? <Badge label="Escenario" tone="neutral" size="sm" /> : null}
        {advanced ? (
          <Button
            title="Simular"
            accessibilityLabel={simulation.enabled ? 'Editar escenario' : 'Simular un cambio'}
            variant="secondary"
            size="sm"
            onPress={onOpenScenarios}
          />
        ) : null}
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
        height={140}
        hapticCues
      />

      <View layout={{ flexDirection: 'row', gap: spacing.md }}>
        <View layout={{ flex: 1, alignItems: 'center', gap: spacing.xxs }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            textAlign="center"
          >
            Al final del periodo
          </Text>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight={typography.titleLg.fontWeight}
            numberOfLines={1}
            textAlign="center"
          >
            {formatCOP(projection.projectedEndTotal, { compact: true })}
          </Text>
        </View>
        <View layout={{ flex: 1, alignItems: 'center', gap: spacing.xxs }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            textAlign="center"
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
            textAlign="center"
          >
            {formatCOP(projection.lowestPoint?.total ?? 0, { compact: true })}
          </Text>
        </View>
      </View>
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
                {progress.vehicleAdvice
                  ? ` · ${progress.vehicleAdvice}`
                  : progress.requiredPerPayday !== null && progress.remaining > 0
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
  const moto = activeVehicle(state.vehicles)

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

          <TimelinePreviewCard onPress={() => navigation.navigate('LineaTemporalHome')} />

          <Card variant="surface" padding={spacing.lg}>
            <PlanLink
              icon="debts"
              title="Deudas y por cobrar"
              subtitle="Cuotas, abonos y cobros"
              onPress={() => navigation.navigate('DeudasHome')}
            />
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <PlanLink
              icon="briefcase"
              title="Trabajo"
              subtitle="Salario, prestaciones y otros cálculos"
              onPress={() => rootNavigation.navigate('Prestaciones')}
            />
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <PlanLink
              icon="clock"
              title="Horas extra"
              subtitle="Recargos nocturnos, domingos y festivos"
              onPress={() => rootNavigation.navigate('HorasExtraSheet')}
            />
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <PlanLink
              icon="moto"
              title="Mi moto"
              subtitle={
                moto !== undefined
                  ? moto.plate !== undefined
                    ? `${moto.plate} · ${moto.alias}`
                    : moto.alias
                  : 'SOAT, tecno, impuesto y gasolina'
              }
              onPress={() => navigation.navigate('MiMotoHome')}
            />
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <PlanLink
              icon="shield"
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
