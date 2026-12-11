import { useNavigation } from 'nitro-ui-navigation'
import {
  AnimationCurve,
  createListDataSource,
  List,
  type ListItem,
  type ListRenderers,
  TapGestureRecognizer,
  Text,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import {
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Icon } from '../../assets/icons'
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
  RecurrenceSuggestionRow,
  SegmentedControl,
  type SegmentedOption,
} from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { buildBudgetOverview } from '../../domain/budgets'
import { formatCOP } from '../../domain/format'
import { describeRuleSchedule } from '../../domain/frequency'
import { pocketDisplayLabelById, pocketName, totalPocketBalance } from '../../domain/pockets'
import { recurrenceCadenceLabel } from '../../domain/recurrence/cadence'
import type { MovementRule, PocketId } from '../../domain/types'
import type {
  MovementsStackParamList,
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
  useBudgets,
  useExperience,
  useFinancialActions,
  useFinancialFlags,
  useFinancialPreferences,
  useFinancialSimulation,
  useFinancialState,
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
import { useInbox } from '../../state/InboxStore'
import { useReceipts } from '../../state/ReceiptStore'
import { useRecurrence } from '../../state/RecurrenceStore'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../theme/tokens'
import { PayrollSummaryCard } from '../payroll'
import { CaptureSection } from './CaptureSection'
import { PendingTransfersCard } from './PendingTransfersCard'
import { PocketCarousel } from './PocketCarousel'

export interface MovimientosYBolsillosScreenProps {
  navigation?: StackNavigationProp<MovementsStackParamList, 'MovimientosHome'>
}

type RuleFilter = 'all' | 'income' | 'expense'

const FILTER_OPTIONS: ReadonlyArray<SegmentedOption<RuleFilter>> = [
  { value: 'all', label: 'Todos' },
  { value: 'income', label: 'Ingresos' },
  { value: 'expense', label: 'Gastos' },
]

interface RuleRowProps {
  rule: MovementRule
  pocketLabel: string
  isLast: boolean
  onOpen: (ruleId: string) => void
}

const RuleRow = memo(function RuleRow({ rule, pocketLabel, isLast, onOpen }: RuleRowProps) {
  const { colors, fonts, motion, spacing, typography } = useTheme()
  const rowRef = useRef<ViewRef | null>(null)
  const onOpenRef = useRef(onOpen)
  const ruleIdRef = useRef(rule.id)
  onOpenRef.current = onOpen
  ruleIdRef.current = rule.id

  const [tapGesture] = useState(() => new TapGestureRecognizer())
  const gestureRecognizers = useMemo(() => [tapGesture], [tapGesture])

  useEffect(() => {
    tapGesture.onTap = () => {
      const view = rowRef.current
      if (view) {
        view
          .animate(motion.stateChange * 0.5, AnimationCurve.EaseOut, () => {
            view.setScale(0.985, 0.985, 1)
          })
          .startAnimation()
        view
          .animateSpring(motion.stateChange, 0.85, () => {
            view.setScale(1, 1, 1)
          })
          .startAnimation(motion.stateChange * 0.45)
      }
      onOpenRef.current(ruleIdRef.current)
    }
  }, [tapGesture, motion.stateChange])

  useEffect(() => {
    return () => {
      tapGesture.dispose()
    }
  }, [tapGesture])

  const signedAmount = formatCOP(rule.kind === 'income' ? rule.amount : -rule.amount, {
    signed: true,
  })
  return (
    <View>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.md,
          gap: spacing.md,
        }}
      >
        <View
          ref={rowRef}
          gestureRecognizers={gestureRecognizers}
          isUserInteractionEnabled
          layout={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.md,
          }}
        >
          <View layout={{ flex: 1, gap: spacing.xxs }}>
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: spacing.xs,
                flexWrap: 'wrap',
              }}
            >
              <Text
                color={colors.onSurface}
                fontSize={typography.titleMd.fontSize}
                lineHeight={typography.titleMd.lineHeight}
                fontWeight={typography.titleMd.fontWeight}
                numberOfLines={1}
              >
                {rule.title}
              </Text>
            </View>

            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
              numberOfLines={1}
            >
              {`${describeRuleSchedule(rule)} · ${pocketLabel}`}
            </Text>
          </View>

          <Text
            color={rule.kind === 'income' ? colors.primary : colors.onSurface}
            font={fonts.tabularBold}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            numberOfLines={1}
          >
            {signedAmount}
          </Text>
        </View>
      </View>

      {!isLast ? (
        <View
          layout={{ height: 1, marginHorizontal: spacing.lg }}
          style={{ background: colors.outlineVariant }}
        />
      ) : null}
    </View>
  )
})

type MovementSection =
  | 'bolsillos'
  | 'rulesHeader'
  | 'rulesEmpty'
  | 'rulesFilteredEmpty'
  | 'suggestions'
  | 'control'
  | 'capture'

interface RuleListData {
  rule: MovementRule
  pocketLabel: string
  isFirst: boolean
  isLast: boolean
}

type MovementListTypes = {
  section: { key: MovementSection }
  rule: RuleListData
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
 * Tabs stay mounted after their first visit, so a hidden Plata would otherwise
 * re-render its sections on each store commit. While blurred this boundary
 * re-provides the last focused snapshot, so the mounted list keeps its views
 * and scroll but stops re-rendering; on focus the live providers above apply
 * again in the same commit, with no stale flash.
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
// Extracted (like PocketCard) so the press/accessibility hooks remount with
// the recycled list cell instead of applying to a stale native view. Tapping
// the amount (pencil affordance included) opens the initial-balance sheet.
function LiquidityHero({
  totalLiquidity,
  onPress,
}: {
  totalLiquidity: number
  onPress: () => void
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress, pressedScale: 0.985 })
  useAccessibility(
    viewRef,
    `Liquidez total ${formatCOP(totalLiquidity)}. Ajustar saldo inicial`,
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
      layout={{ gap: spacing.xxs, paddingTop: spacing.sm, paddingBottom: spacing.sm }}
    >
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.labelMd.fontSize}
          lineHeight={typography.labelMd.lineHeight}
          fontWeight={typography.labelMd.fontWeight}
          numberOfLines={1}
        >
          Liquidez total
        </Text>
        <Icon
          name="edit"
          resizeMode="contain"
          layout={{ width: 14, height: 14 }}
          style={{ tintColor: colors.primary }}
        />
      </View>
      <Text
        color={totalLiquidity < 0 ? colors.error : colors.onSurface}
        font={fonts.tabularBold}
        fontSize={typography.displayLg.fontSize}
        lineHeight={typography.displayLg.lineHeight}
        numberOfLines={1}
      >
        {formatCOP(totalLiquidity)}
      </Text>
    </View>
  )
}

function MovimientosYBolsillosScreenContent({
  navigation: propNavigation,
}: MovimientosYBolsillosScreenProps) {
  const hookNavigation =
    useNavigation<StackNavigationProp<MovementsStackParamList, 'MovimientosHome'>>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const navigation = propNavigation ?? hookNavigation

  const state = useFinancialState()
  const experience = useExperience()
  const budgets = useBudgets()
  const todayISO = useTodayISO()
  const { confirmPocketTransfer } = useFinancialActions()
  const { pendingCount } = useInbox()
  const { openCount: receiptOpenCount } = useReceipts()
  const screenFocused = useScreenFocused()
  const { patterns, suggestions, draftFor, snooze, dismiss } = useRecurrence({
    enabled: screenFocused,
  })
  const { colors, radii, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()

  const [ruleFilter, setRuleFilter] = useState<RuleFilter>('all')
  const [recurrenceExpanded, setRecurrenceExpanded] = useState(false)

  const filteredRules = useMemo(() => {
    if (ruleFilter === 'all') return state.rules
    return state.rules.filter((rule) => rule.kind === ruleFilter)
  }, [state.rules, ruleFilter])

  const listItems = useMemo<ListItem<MovementListTypes>[]>(() => {
    const items: ListItem<MovementListTypes>[] = [
      { type: 'section', key: 'bolsillos', data: { key: 'bolsillos' } },
      { type: 'section', key: 'rulesHeader', data: { key: 'rulesHeader' } },
    ]
    if (state.rules.length === 0) {
      items.push({ type: 'section', key: 'rulesEmpty', data: { key: 'rulesEmpty' } })
    } else if (filteredRules.length === 0) {
      items.push({
        type: 'section',
        key: 'rulesFilteredEmpty',
        data: { key: 'rulesFilteredEmpty' },
      })
    } else {
      filteredRules.forEach((rule, index) => {
        items.push({
          type: 'rule',
          key: `rule-${rule.id}`,
          data: {
            rule,
            pocketLabel: pocketName(state, rule.pocketId),
            isFirst: index === 0,
            isLast: index === filteredRules.length - 1,
          },
        })
      })
    }
    if (suggestions.length > 0) {
      items.push({ type: 'section', key: 'suggestions', data: { key: 'suggestions' } })
    }
    items.push({ type: 'section', key: 'control', data: { key: 'control' } })
    items.push({ type: 'section', key: 'capture', data: { key: 'capture' } })
    return items
  }, [filteredRules, state, suggestions])

  const [dataSource] = useState(() =>
    createListDataSource<MovementListTypes>({
      isContentEqualByType: {
        section: () => false,
        rule: (oldItem, newItem) =>
          oldItem.data === newItem.data ||
          (oldItem.data.rule === newItem.data.rule &&
            oldItem.data.pocketLabel === newItem.data.pocketLabel &&
            oldItem.data.isFirst === newItem.data.isFirst &&
            oldItem.data.isLast === newItem.data.isLast),
      },
    }),
  )
  useLayoutEffect(() => {
    dataSource.replaceData(listItems, false)
  }, [dataSource, listItems])
  useEffect(() => {
    return () => {
      dataSource.release()
    }
  }, [dataSource])

  const openRuleDetail = useCallback(
    (ruleId: string) => navigation.navigate('ReglaDetalle', { ruleId }),
    [navigation],
  )
  const createPocket = useCallback(
    () => navigation.navigate('ConfigurarBolsilloSheet', undefined),
    [navigation],
  )
  const openPocketEditor = useCallback(
    (pocketId: PocketId) => navigation.navigate('ConfigurarBolsilloSheet', { pocketId }),
    [navigation],
  )
  const openComprobantes = useCallback(
    () => rootNavigation.navigate('Comprobantes'),
    [rootNavigation],
  )
  const openAnalizarMensaje = useCallback(
    () => rootNavigation.navigate('AnalizarMensajeSheet'),
    [rootNavigation],
  )
  const openBandeja = useCallback(() => rootNavigation.navigate('BandejaSheet'), [rootNavigation])

  const pendingTransfers = state.transfers.filter((transfer) => !transfer.completedAtISO)

  const totalLiquidity = totalPocketBalance(state)
  // A hidden tab keeps the last focused overview instead of sweeping the
  // ledger on every commit; focusing re-derives it in the same render.
  const budgetOverviewRef = useRef<ReturnType<typeof buildBudgetOverview> | null>(null)
  const budgetOverview = useMemo(() => {
    if (!screenFocused && budgetOverviewRef.current !== null) return budgetOverviewRef.current
    const overview = buildBudgetOverview(state, budgets, todayISO)
    budgetOverviewRef.current = overview
    return overview
  }, [screenFocused, state, budgets, todayISO])
  const subscriptions = useMemo(
    () =>
      patterns.filter(
        (pattern) =>
          pattern.kind === 'expense' &&
          (pattern.cadence === 'monthly' || pattern.cadence === 'semiannual'),
      ),
    [patterns],
  )
  const monthlySubscriptions = subscriptions.reduce(
    (sum, pattern) => sum + (pattern.cadence === 'monthly' ? pattern.amount : pattern.amount / 6),
    0,
  )
  const pocketNameFor = useCallback((id: PocketId) => pocketDisplayLabelById(state, id), [state])

  const openSaldoInicial = useCallback(
    () => rootNavigation.navigate('AjustarSaldoSheet'),
    [rootNavigation],
  )

  const renderers: ListRenderers<MovementListTypes> = {
    section: ({ item }) => {
      switch (item.data.key) {
        case 'bolsillos':
          return (
            <View layout={{ gap: spacing.md, paddingBottom: spacing.lg }}>
              <LiquidityHero totalLiquidity={totalLiquidity} onPress={openSaldoInicial} />

              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing.md,
                }}
              >
                <Text
                  color={colors.onSurface}
                  fontSize={typography.headlineMd.fontSize}
                  lineHeight={typography.headlineMd.lineHeight}
                  fontWeight={typography.headlineMd.fontWeight}
                  numberOfLines={1}
                >
                  Bolsillos
                </Text>

                <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                  <Button
                    title="Nuevo"
                    variant="secondary"
                    size="sm"
                    leftIcon={
                      <Icon
                        name="plus"
                        layout={{ width: 14, height: 14 }}
                        style={{ tintColor: colors.onSurface }}
                      />
                    }
                    onPress={createPocket}
                  />
                  <Button
                    title="Transferir"
                    variant="primary"
                    size="sm"
                    leftIcon={
                      <Icon
                        name="arrow"
                        layout={{ width: 14, height: 14 }}
                        style={{ tintColor: colors.onPrimary }}
                      />
                    }
                    onPress={() => rootNavigation.navigate('TransferirBolsillosSheet')}
                  />
                </View>
              </View>

              <PocketCarousel
                pockets={state.pockets}
                onSelect={openPocketEditor}
                onCreate={createPocket}
                showRate={experience === 'advanced'}
              />

              <PendingTransfersCard
                transfers={pendingTransfers}
                onConfirm={confirmPocketTransfer}
                pocketNameFor={pocketNameFor}
              />
            </View>
          )

        case 'rulesHeader':
          return (
            <View layout={{ gap: spacing.md, paddingBottom: spacing.md }}>
              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing.md,
                }}
              >
                <Text
                  color={colors.onSurface}
                  fontSize={typography.headlineMd.fontSize}
                  lineHeight={typography.headlineMd.lineHeight}
                  fontWeight={typography.headlineMd.fontWeight}
                  numberOfLines={1}
                >
                  Ingresos y gastos
                </Text>

                <Button
                  title="Nuevo"
                  variant="primary"
                  size="sm"
                  leftIcon={
                    <Icon
                      name="plus"
                      layout={{ width: 14, height: 14 }}
                      style={{ tintColor: colors.onPrimary }}
                    />
                  }
                  onPress={() => rootNavigation.navigate('MovimientoFormSheet', {})}
                />
              </View>

              <PayrollSummaryCard compact />

              {state.rules.length > 0 ? (
                <SegmentedControl<RuleFilter>
                  options={FILTER_OPTIONS}
                  value={ruleFilter}
                  onChange={setRuleFilter}
                  fullWidth
                />
              ) : null}
            </View>
          )

        case 'rulesEmpty':
          return (
            <View layout={{ paddingBottom: spacing.lg }}>
              <EmptyStateCard
                title="Sin movimientos configurados"
                description="Registra tus ingresos, arriendo, primas semestrales o colchón mensual de gastos variables."
                icon={
                  <Icon
                    name="movements"
                    layout={{ width: 22, height: 22 }}
                    style={{ tintColor: colors.primary }}
                  />
                }
                primaryAction={{
                  label: 'Nuevo movimiento',
                  onPress: () => rootNavigation.navigate('MovimientoFormSheet', {}),
                }}
                secondaryAction={{
                  label: 'Cargar datos de ejemplo',
                  onPress: () => rootNavigation.navigate('RespaldoJsonSheet'),
                }}
              />
            </View>
          )

        case 'rulesFilteredEmpty':
          return (
            <View layout={{ paddingBottom: spacing.lg }}>
              <Card variant="low" padding={spacing.lg}>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodyMd.fontSize}
                  lineHeight={typography.bodyMd.lineHeight}
                  fontWeight={typography.bodyMd.fontWeight}
                  textAlign="center"
                >
                  No hay reglas en esta categoría.
                </Text>
              </Card>
            </View>
          )

        case 'suggestions':
          return (
            <View layout={{ paddingTop: spacing.md, paddingBottom: spacing.lg }}>
              <View layout={{ gap: spacing.sm }}>
                <Card variant="low" padding={0}>
                  <Button
                    variant="ghost"
                    fullWidth
                    title={`${suggestions.length} ${suggestions.length === 1 ? 'patrón detectado' : 'patrones detectados'}`}
                    accessibilityLabel={
                      suggestions.length === 1
                        ? `1 patrón detectado. ${recurrenceExpanded ? 'Ocultar' : 'Ver'} sugerencias`
                        : `${suggestions.length} patrones detectados. ${recurrenceExpanded ? 'Ocultar' : 'Ver'} sugerencias`
                    }
                    leftIcon={
                      <Icon
                        name="sparkle"
                        resizeMode="contain"
                        layout={{ width: 16, height: 16 }}
                        style={{ tintColor: colors.primary }}
                      />
                    }
                    rightIcon={
                      <Icon
                        name="arrow"
                        resizeMode="contain"
                        layout={{ width: 14, height: 14 }}
                        style={{
                          tintColor: colors.onSurfaceVariant,
                          rotate: recurrenceExpanded ? -90 : 90,
                        }}
                      />
                    }
                    onPress={() => setRecurrenceExpanded((prev) => !prev)}
                    layout={{
                      justifyContent: 'space-between',
                      paddingHorizontal: spacing.md,
                    }}
                  />
                </Card>

                {recurrenceExpanded ? (
                  <View layout={{ gap: spacing.sm }}>
                    {suggestions.map((pattern) => (
                      <View key={pattern.key} layout={{ gap: spacing.xs }}>
                        <RecurrenceSuggestionRow
                          title={pattern.title}
                          detail={`${formatCOP(pattern.amount)} · ${recurrenceCadenceLabel(pattern.cadence)} · ${pattern.evidence.count} pagos`}
                          actionLabel="Crear"
                          onAction={() =>
                            rootNavigation.navigate('MovimientoFormSheet', {
                              draft: draftFor(pattern),
                              recurrencePatternKey: pattern.key,
                            })
                          }
                          onDismiss={() => snooze(pattern.key)}
                          dismissLabel={`Posponer ${pattern.title} por 7 días`}
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          title="No volver a sugerir"
                          accessibilityLabel={`No volver a sugerir ${pattern.title}`}
                          onPress={() => dismiss(pattern.key)}
                          layout={{ alignSelf: 'flex-start' }}
                        />
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            </View>
          )

        case 'control':
          return (
            <View layout={{ gap: spacing.md, paddingBottom: spacing.lg }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.headlineMd.fontSize}
                lineHeight={typography.headlineMd.lineHeight}
                fontWeight={typography.headlineMd.fontWeight}
                numberOfLines={1}
              >
                Control
              </Text>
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
                      fontSize={typography.titleMd.fontSize}
                      lineHeight={typography.titleMd.lineHeight}
                      fontWeight={typography.titleMd.fontWeight}
                      numberOfLines={1}
                    >
                      Sobres
                    </Text>
                    <Text
                      color={colors.onSurfaceVariant}
                      fontSize={typography.bodySm.fontSize}
                      lineHeight={typography.bodySm.lineHeight}
                      numberOfLines={2}
                    >
                      {budgets.length === 0
                        ? 'Configura cuánto puedes gastar por categoría.'
                        : `${formatCOP(budgetOverview.totalRemaining)} disponibles de ${formatCOP(budgetOverview.totalLimit)}`}
                    </Text>
                  </View>
                  {budgets.length > 0 ? (
                    <Badge
                      label={`${budgetOverview.overCount} excedido${budgetOverview.overCount === 1 ? '' : 's'}`}
                      tone={budgetOverview.overCount > 0 ? 'error' : 'primary'}
                      size="sm"
                    />
                  ) : null}
                </View>

                <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />

                <View layout={{ flex: 1, gap: spacing.xxs }}>
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.titleMd.fontSize}
                    lineHeight={typography.titleMd.lineHeight}
                    fontWeight={typography.titleMd.fontWeight}
                    numberOfLines={1}
                  >
                    Suscripciones
                  </Text>
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                    numberOfLines={2}
                  >
                    {subscriptions.length === 0
                      ? 'Aún no detectamos cobros recurrentes.'
                      : `${subscriptions.length} detectada${subscriptions.length === 1 ? '' : 's'} · ${formatCOP(monthlySubscriptions)}/mes`}
                  </Text>
                </View>

                <Button
                  title="Configurar sobres y suscripciones"
                  variant="secondary"
                  size="sm"
                  onPress={() => navigation.navigate('ControlSheet')}
                />
              </Card>
            </View>
          )

        case 'capture':
          return (
            <CaptureSection
              receiptOpenCount={receiptOpenCount}
              inboxPendingCount={pendingCount}
              onOpenComprobantes={openComprobantes}
              onOpenAnalizarMensaje={openAnalizarMensaje}
              onOpenBandeja={openBandeja}
            />
          )

        default:
          return null
      }
    },
    rule: ({ item }) => {
      const maskedCorners: Array<'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight'> =
        item.data.isFirst && item.data.isLast
          ? ['topLeft', 'topRight', 'bottomLeft', 'bottomRight']
          : item.data.isFirst
            ? ['topLeft', 'topRight']
            : item.data.isLast
              ? ['bottomLeft', 'bottomRight']
              : []
      return (
        <View
          layout={{
            paddingBottom: item.data.isLast && suggestions.length === 0 ? spacing.lg : 0,
          }}
        >
          <View
            layout={{ overflow: 'hidden' }}
            style={{
              background: colors.surface,
              cornerRadius: radii.lg,
              maskedCorners,
            }}
          >
            <RuleRow
              rule={item.data.rule}
              pocketLabel={item.data.pocketLabel}
              isLast={item.data.isLast}
              onOpen={openRuleDetail}
            />
            {/* Borde real: sigue el arco exterior; en las uniones se extiende
                fuera del contenedor y overflow hidden lo recorta. */}
            <View
              isUserInteractionEnabled={false}
              layout={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: item.data.isFirst ? 0 : -radii.lg,
                bottom: item.data.isLast ? 0 : -radii.lg,
                ...hairlineBorderLayout(1),
              }}
              style={{
                cornerRadius: radii.lg,
                maskedCorners,
                ...hairlineBorderStyle(colors, colors.outlineVariant),
              }}
            />
          </View>
        </View>
      )
    },
  }

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      <List
        dataSource={dataSource}
        renderers={renderers}
        estimatedItemSize={420}
        showsVerticalScrollIndicator={false}
        contentPadding={{
          top: getFloatingHeaderContentOffset(insets.top),
          bottom: getFloatingBottomContentOffset(insets.bottom) + QUICK_ADD_CONTENT_INSET,
          left: spacing.pageMargin,
          right: spacing.pageMargin,
        }}
        layout={{ flex: 1 }}
      />

      <QuickAddFab />

      <FloatingHeader title="Plata" />
    </View>
  )
}

export function MovimientosYBolsillosScreen(props: MovimientosYBolsillosScreenProps) {
  return (
    <FocusedFinancialFreeze>
      <MovimientosYBolsillosScreenContent {...props} />
    </FocusedFinancialFreeze>
  )
}
