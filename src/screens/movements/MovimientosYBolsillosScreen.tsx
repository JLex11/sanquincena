import { useNavigation } from 'nitro-ui-navigation'
import {
  AnimationCurve,
  createListDataSource,
  List,
  type ListItem,
  type ListRenderers,
  ScrollView,
  ScrollViewContent,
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
import { AssistantLink } from '../../components/AssistantLink'
import {
  Button,
  Card,
  EmptyStateCard,
  FloatingHeader,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  RecurrenceSuggestionRow,
  SegmentedControl,
  type SegmentedOption,
  useScrollingHeader,
} from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import { POCKET_ACTION_HEIGHT } from '../../components/ui/sidebarGesture'
import { ConnectedSurface, IconTile, movementIcon } from '../../components/ui/TabSurface'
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
import { useTheme } from '../../theme/tokens'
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
  onOpen: (ruleId: string) => void
}

export const RuleRow = memo(function RuleRow({ rule, pocketLabel, onOpen }: RuleRowProps) {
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

  const income = rule.kind === 'income'
  const signedAmount = formatCOP(income ? rule.amount : -rule.amount, { signed: true })
  const description = `${describeRuleSchedule(rule)} · ${pocketLabel}`
  useAccessibility(
    rowRef,
    `${rule.title}. ${description}. ${signedAmount}. Ver detalle`,
    'button',
    true,
    false,
    () => onOpen(rule.id),
  )
  return (
    <View layout={{ paddingHorizontal: spacing.lg + spacing.xs }}>
      <View
        ref={rowRef}
        gestureRecognizers={gestureRecognizers}
        isUserInteractionEnabled
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingVertical: spacing.md,
          gap: spacing.md,
          minHeight: 68,
        }}
      >
        <IconTile icon={movementIcon(rule.title, rule.category, income ? 'in' : 'out')} />
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text {...typography.titleLg} color={colors.onSurface} numberOfLines={2}>
            {rule.title}
          </Text>
          <Text {...typography.bodySm} color={colors.onSurfaceVariant} numberOfLines={2}>
            {description}
          </Text>
        </View>
        <Text
          {...(signedAmount.length > 13 ? typography.bodySm : typography.titleMd)}
          color={income ? colors.primary : colors.onSurface}
          font={fonts.tabularBold}
          numberOfLines={1}
        >
          {signedAmount}
        </Text>
      </View>
      <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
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
  const { colors, fonts, spacing, typography, fontScale } = useTheme()
  const amount = formatCOP(totalLiquidity)
  const length = amount.length * fontScale
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress })
  useAccessibility(
    viewRef,
    `Dinero en tus cuentas ${amount}. Ajustar saldo inicial`,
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
      layout={{ alignItems: 'center', gap: spacing.xs, paddingTop: spacing.sm }}
    >
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
        <Text {...typography.labelLg} color={colors.onSurfaceVariant}>
          Dinero en tus cuentas
        </Text>
        <Icon
          name="edit"
          layout={{ width: 14, height: 14 }}
          style={{ tintColor: colors.primary }}
        />
      </View>
      <Text
        {...(length > 15
          ? typography.headlineLg
          : length > 12
            ? typography.displayLgMobile
            : length > 10
              ? typography.displayLg
              : typography.displayXl)}
        color={totalLiquidity < 0 ? colors.error : colors.onSurface}
        font={fonts.tabularBold}
        numberOfLines={1}
        textAlign="center"
      >
        {amount}
      </Text>
    </View>
  )
}

function ControlRow({
  remaining,
  subscriptions,
  over,
  onPress,
}: {
  remaining: string
  subscriptions: string
  over: number
  onPress: () => void
}) {
  const { colors, spacing, typography } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress })
  const warning =
    over > 0 ? `${over} sobre${over === 1 ? '' : 's'} excedido${over === 1 ? '' : 's'}` : undefined
  useAccessibility(
    viewRef,
    ['Configurar sobres y suscripciones', remaining, subscriptions, warning]
      .filter(Boolean)
      .join('. '),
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
        gap: spacing.md,
        alignItems: 'center',
        paddingVertical: spacing.md,
      }}
    >
      <IconTile icon="chart" />
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text {...typography.titleLg} color={colors.onSurface}>
          Sobres y suscripciones
        </Text>
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          {remaining}
        </Text>
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          {subscriptions}
        </Text>
        {warning ? (
          <Text {...typography.labelMd} color={colors.error}>
            {warning}
          </Text>
        ) : null}
      </View>
      <Icon
        name="arrow"
        layout={{ width: 16, height: 16 }}
        style={{ tintColor: colors.onSurfaceVariant }}
      />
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
  const { colors, spacing, typography } = useTheme()
  const inset = spacing.lg + spacing.xs
  const insets = useSafeAreaInsets()
  const layout = useAdaptiveLayout()
  const split = layout.supportsColumns
  const panelWidth = split
    ? Math.min(440, Math.floor(layout.contentWidth * 0.48))
    : layout.contentWidth
  const topOffset = getFloatingHeaderContentOffset(
    insets.top,
    false,
    layout.headerMode === 'compact',
  )
  const bottomOffset = getFloatingBottomContentOffset(insets.bottom, layout.adaptive)
  const header = useScrollingHeader()

  const [ruleFilter, setRuleFilter] = useState<RuleFilter>('all')
  const [recurrenceExpanded, setRecurrenceExpanded] = useState(false)

  const filteredRules = useMemo(() => {
    if (ruleFilter === 'all') return state.rules
    return state.rules.filter((rule) => rule.kind === ruleFilter)
  }, [state.rules, ruleFilter])

  const listItems = useMemo<ListItem<MovementListTypes>[]>(() => {
    const items: ListItem<MovementListTypes>[] = [
      { type: 'section', key: 'rulesHeader', data: { key: 'rulesHeader' } },
    ]
    if (!split) items.unshift({ type: 'section', key: 'bolsillos', data: { key: 'bolsillos' } })
    if (state.rules.length === 0) {
      items.push({ type: 'section', key: 'rulesEmpty', data: { key: 'rulesEmpty' } })
    } else if (filteredRules.length === 0) {
      items.push({
        type: 'section',
        key: 'rulesFilteredEmpty',
        data: { key: 'rulesFilteredEmpty' },
      })
    } else {
      filteredRules.forEach((rule) => {
        items.push({
          type: 'rule',
          key: `rule-${rule.id}`,
          data: {
            rule,
            pocketLabel: pocketName(state, rule.pocketId),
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
  }, [filteredRules, state, suggestions, split])

  // List applies the current snapshot on attachment. Seed it before that
  // first commit so the native host never has to apply an empty list first.
  const [dataSource] = useState(() => {
    const source = createListDataSource<MovementListTypes>({
      isContentEqualByType: {
        section: () => false,
        rule: (oldItem, newItem) =>
          oldItem.data === newItem.data ||
          (oldItem.data.rule === newItem.data.rule &&
            oldItem.data.pocketLabel === newItem.data.pocketLabel),
      },
    })
    source.replaceData(listItems)
    return source
  })
  const renderedItems = useRef(listItems)
  useLayoutEffect(() => {
    if (renderedItems.current === listItems) return
    renderedItems.current = listItems
    dataSource.replaceData(listItems, false)
  }, [dataSource, listItems])
  useEffect(() => {
    return () => {
      dataSource.release()
    }
  }, [dataSource])

  const openRuleDetail = useCallback(
    (ruleId: string) => navigation.navigate('ReglaDetalle', { ruleId, filter: ruleFilter }),
    [navigation, ruleFilter],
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

  const openControl = () => navigation.navigate('ControlSheet')
  const pockets = (
    <View
      layout={{
        gap: spacing.lg,
        paddingTop: split ? spacing.lg : topOffset,
        paddingHorizontal: inset,
        paddingBottom: spacing.md,
      }}
      style={{
        background: colors.primaryContainer,
        ...(split ? { cornerRadius: spacing.lg } : {}),
      }}
    >
      <LiquidityHero totalLiquidity={totalLiquidity} onPress={openSaldoInicial} />
      <View layout={{ flexDirection: 'row', gap: spacing.md }}>
        <Button
          title="Transferir"
          layout={{
            flex: 1,
            minHeight: POCKET_ACTION_HEIGHT,
            paddingHorizontal: spacing.sm,
          }}
          leftIcon={
            <Icon
              name="movements"
              layout={{ width: 18, height: 18 }}
              style={{ tintColor: colors.onPrimary }}
            />
          }
          onPress={() => rootNavigation.navigate('TransferirBolsillosSheet')}
        />
        <Button
          title="Bolsillo"
          accessibilityLabel="Nuevo bolsillo"
          variant="tonal"
          layout={{
            flex: 1,
            minHeight: POCKET_ACTION_HEIGHT,
            paddingHorizontal: spacing.sm,
          }}
          style={{ background: colors.secondaryContainer }}
          leftIcon={
            <Icon
              name="plus"
              layout={{ width: 18, height: 18 }}
              style={{ tintColor: colors.onPrimaryContainer }}
            />
          }
          onPress={createPocket}
        />
      </View>
      <PocketCarousel
        panelWidth={layout.adaptive ? panelWidth : undefined}
        pockets={state.pockets}
        onSelect={openPocketEditor}
        onCreate={createPocket}
        showRate={experience === 'advanced'}
      />
    </View>
  )
  const renderers: ListRenderers<MovementListTypes> = {
    section: ({ item }) => {
      switch (item.data.key) {
        case 'bolsillos':
          return pockets
        case 'rulesHeader':
          return (
            <ConnectedSurface detached={split} backdropColor={colors.primaryContainer}>
              <View
                layout={{
                  gap: spacing.sm,
                  paddingBottom: spacing.sm,
                  paddingHorizontal: split ? inset : 0,
                }}
              >
                {pendingTransfers.length > 0 ? (
                  <PendingTransfersCard
                    transfers={pendingTransfers}
                    onConfirm={confirmPocketTransfer}
                    pocketNameFor={pocketNameFor}
                  />
                ) : null}
                <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                  <Text {...typography.headlineMd} color={colors.onSurface} layout={{ flex: 1 }}>
                    Ingresos y gastos
                  </Text>
                  <Button
                    title="Nuevo"
                    variant="ghost"
                    accessibilityLabel="Nuevo movimiento"
                    layout={{ paddingHorizontal: 0, gap: spacing.xs }}
                    leftIcon={
                      <Icon
                        name="plus"
                        layout={{ width: 16, height: 16 }}
                        style={{ tintColor: colors.primary }}
                      />
                    }
                    onPress={() => rootNavigation.navigate('MovimientoFormSheet', {})}
                  />
                </View>
                {state.rules.length > 0 ? (
                  <SegmentedControl<RuleFilter>
                    options={FILTER_OPTIONS}
                    value={ruleFilter}
                    onChange={setRuleFilter}
                    variant="tonal"
                    fullWidth
                  />
                ) : null}
              </View>
            </ConnectedSurface>
          )

        case 'rulesEmpty':
          return (
            <View layout={{ paddingBottom: spacing.lg, paddingHorizontal: inset }}>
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
            <View layout={{ paddingVertical: spacing.xl, paddingHorizontal: inset }}>
              <Text {...typography.bodyMd} color={colors.onSurfaceVariant} textAlign="center">
                No hay movimientos en esta categoría.
              </Text>
            </View>
          )

        case 'suggestions':
          return (
            <View
              layout={{ paddingVertical: spacing.md, paddingHorizontal: inset, gap: spacing.sm }}
            >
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
          )

        case 'control': {
          const remaining =
            budgetOverview === null
              ? 'Define cuánto gastar por categoría'
              : `${formatCOP(budgetOverview.totalRemaining)} disponibles de ${formatCOP(budgetOverview.totalLimit)}`
          const over = budgetOverview?.overCount ?? 0
          const subscriptionsSummary = subscriptions.length
            ? `${subscriptions.length} suscripci${subscriptions.length === 1 ? 'ón' : 'ones'} · ${formatCOP(monthlySubscriptions)}/mes`
            : 'Sin suscripciones detectadas'
          return (
            <View layout={{ gap: spacing.sm, paddingTop: spacing.xl, paddingHorizontal: inset }}>
              <Text color={colors.onSurface} {...typography.headlineMd}>
                Control de gastos
              </Text>
              <ControlRow
                remaining={remaining}
                subscriptions={subscriptionsSummary}
                over={over}
                onPress={openControl}
              />
              <AssistantLink query="expenses" />
            </View>
          )
        }
        case 'capture':
          return (
            <View layout={{ paddingHorizontal: inset, gap: spacing.lg }}>
              <CaptureSection
                receiptOpenCount={receiptOpenCount}
                inboxPendingCount={pendingCount}
                onOpenComprobantes={openComprobantes}
                onOpenAnalizarMensaje={openAnalizarMensaje}
                onOpenBandeja={openBandeja}
              />
              <PayrollSummaryCard compact />
            </View>
          )

        default:
          return null
      }
    },
    rule: ({ item }) => (
      <RuleRow rule={item.data.rule} pocketLabel={item.data.pocketLabel} onOpen={openRuleDetail} />
    ),
  }

  return (
    <View
      layout={{
        flex: 1,
        flexDirection: split ? 'row' : 'column',
        paddingTop: split ? topOffset : 0,
      }}
      style={{ background: colors.surface }}
    >
      {split ? (
        <ScrollView
          layout={{ width: panelWidth, marginLeft: spacing.pageMargin }}
          contentInsetAdjustmentBehavior="never"
          showsVerticalScrollIndicator={false}
        >
          <ScrollViewContent layout={{ paddingBottom: bottomOffset }}>{pockets}</ScrollViewContent>
        </ScrollView>
      ) : null}
      <List
        onScroll={split ? undefined : header.onScroll}
        dataSource={dataSource}
        renderers={renderers}
        estimatedItemSize={96}
        showsVerticalScrollIndicator={false}
        contentPadding={{
          top: 0,
          bottom: bottomOffset,
          left: 0,
          right: 0,
        }}
        layout={{ flex: 1 }}
      />

      <FloatingHeader title="Plata" scroll={header} />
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
