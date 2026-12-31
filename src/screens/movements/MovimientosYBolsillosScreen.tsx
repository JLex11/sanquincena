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
  useRootContext,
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
import { ShareBar } from '../../components/ShareBar'
import {
  Button,
  Card,
  EmptyStateCard,
  EnteringView,
  FloatingHeader,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  RecurrenceSuggestionRow,
  SegmentedControl,
  type SegmentedOption,
  useDisclosureChevron,
  useScrollingHeader,
} from '../../components/ui'
import { useAdaptiveContentInsets, useAdaptiveLayout } from '../../components/ui/Adaptive'
import {
  MagdalenaHero,
  useMagdalenaEnabled,
  useMagdalenaScroll,
} from '../../components/ui/Magdalena'
import { POCKET_ACTION_HEIGHT } from '../../components/ui/sidebarGesture'
import { ConnectedSurface, IconTile, movementIcon } from '../../components/ui/TabSurface'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { useAmountTransition } from '../../components/ui/useAmountTransition'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { buildBudgetOverview } from '../../domain/budgets'
import { formatCOP } from '../../domain/format'
import { describeRuleSchedule } from '../../domain/frequency'
import {
  activePockets,
  pocketDisplayLabelById,
  pocketName,
  totalPocketBalance,
} from '../../domain/pockets'
import { recurrenceCadenceLabel } from '../../domain/recurrence/cadence'
import { subscriptionImpact, subscriptionPatterns } from '../../domain/recurrence/subscriptions'
import type { MovementRule, PocketId } from '../../domain/types'
import { hapticSelection } from '../../native/haptics'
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
import { useProfileRegistry } from '../../state/ProfileStore'
import { useReceipts } from '../../state/ReceiptStore'
import { useRecurrence } from '../../state/RecurrenceStore'
import { useTheme } from '../../theme/tokens'
import { CaptureSection } from './CaptureSection'
import { PendingTransfersCard } from './PendingTransfersCard'
import { PocketCarousel } from './PocketCarousel'
import { canFilterMovements, spendingLimitSummary } from './plataSummary'
import { pocketColor } from './pocketColor'
import { pocketDistribution } from './pocketDistributionModel'
import { pocketAmountStyle } from './pocketSizing'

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
function pocketPanelWidth(layout: ReturnType<typeof useAdaptiveLayout>) {
  return layout.supportsColumns
    ? Math.min(440, Math.floor(layout.contentWidth * 0.48))
    : layout.contentWidth
}

// Extracted (like PocketCard) so the press/accessibility hooks remount with
// the recycled list cell instead of applying to a stale native view. Tapping
// the amount (pencil affordance included) opens the balance adjustment sheet.
function LiquidityHero({
  totalLiquidity,
  pocket,
  onPress,
}: {
  totalLiquidity: number
  pocket?: { name: string; color: string }
  onPress: () => void
}) {
  const scenic = useMagdalenaEnabled()
  const { colors, fonts, spacing, typography } = useTheme()
  const root = useRootContext()
  const panelWidth = pocketPanelWidth(useAdaptiveLayout()) || root.view.getFrame().width
  const amount = formatCOP(totalLiquidity)
  const amountRef = useRef<ViewRef | null>(null)
  useAmountTransition(amountRef, totalLiquidity)
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress })
  useAccessibility(
    viewRef,
    pocket ? `${pocket.name}. ${amount}. Ver saldo total` : `Saldo actual ${amount}. Ajustar saldo`,
    'button',
    true,
    false,
    onPress,
    pocket ? 'pocket-return-to-total' : 'pocket-adjust-balance',
  )
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{ alignItems: 'center', gap: spacing.xs, paddingTop: spacing.sm }}
    >
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
        {pocket ? (
          <View
            layout={{ width: spacing.sm, height: spacing.sm }}
            style={{ background: pocket.color, cornerRadius: spacing.sm }}
          />
        ) : null}
        <Text
          {...typography.labelLg}
          color={scenic ? colors.onSurface : colors.onSurfaceVariant}
          layout={{ flexShrink: 1 }}
          numberOfLines={1}
        >
          {pocket?.name ?? 'Saldo actual'}
        </Text>
        {pocket ? (
          <Text
            {...typography.labelMd}
            color={scenic ? colors.onSurface : colors.primary}
            numberOfLines={1}
            layout={{ marginLeft: spacing.xs }}
          >
            Ver total
          </Text>
        ) : null}
        <Icon
          name={pocket ? 'close' : 'edit'}
          layout={{ width: 14, height: 14 }}
          style={{ tintColor: pocket && scenic ? colors.onSurface : colors.primary }}
        />
      </View>
      <View
        ref={amountRef}
        layout={{
          alignItems: 'center',
          minHeight: typography.displayXl.lineHeight,
          justifyContent: 'center',
        }}
      >
        <Text
          {...pocketAmountStyle(amount, panelWidth - (spacing.lg + spacing.xs) * 2, [
            typography.displayXl,
            typography.displayLg,
            typography.displayLgMobile,
            typography.headlineLg,
            typography.headlineMd,
            typography.titleLg,
            typography.titleMd,
            typography.bodySm,
          ])}
          color={totalLiquidity < 0 ? colors.error : colors.onSurface}
          font={fonts.tabularBold}
          numberOfLines={1}
          textAlign="center"
        >
          {amount}
        </Text>
      </View>
    </View>
  )
}

function ControlRow({
  summary,
  summaryLines,
  tabular = false,
  title,
  icon,
  over = 0,
  onPress,
}: {
  summary?: string
  /** Amount captions that split into two lines when the text would wrap. */
  summaryLines?: readonly string[]
  tabular?: boolean
  title: string
  icon: 'calendar' | 'chart'
  over?: number
  onPress: () => void
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress })
  useAccessibility(
    viewRef,
    [title, summary ?? summaryLines?.join(' ')].filter(Boolean).join('. '),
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
      <IconTile icon={icon} />
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text {...typography.titleLg} color={colors.onSurface}>
          {title}
        </Text>
        {summaryLines ? (
          summaryLines.map((line) => (
            <Text
              key={line}
              {...typography.bodySm}
              font={tabular ? fonts.tabularRegular : undefined}
              color={over ? colors.error : colors.onSurfaceVariant}
            >
              {line}
            </Text>
          ))
        ) : summary ? (
          <Text
            {...typography.bodySm}
            font={tabular ? fonts.tabularRegular : undefined}
            color={over ? colors.error : colors.onSurfaceVariant}
          >
            {summary}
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
  const { isBusiness } = useProfileRegistry()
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
  const { colors, spacing, typography, fontScale } = useTheme()
  const inset = spacing.lg + spacing.xs
  const insets = useSafeAreaInsets()
  const layout = useAdaptiveLayout()
  const contentInsets = useAdaptiveContentInsets()
  const split = layout.supportsColumns
  const scenic = useMagdalenaEnabled() && !split
  const panelWidth = pocketPanelWidth(layout)
  const topOffset = getFloatingHeaderContentOffset(
    insets.top,
    false,
    layout.headerMode === 'compact',
  )
  const bottomOffset = getFloatingBottomContentOffset(insets.bottom, layout.adaptive)
  const header = useScrollingHeader(useMagdalenaScroll('plata', scenic))
  const contentRef = useRef<ViewRef | null>(null)
  const pocketScrollYRef = useRef(0)
  const rulesScrollYRef = useRef(0)
  const handleSplitScroll = useCallback(
    (column: 'pockets' | 'rules', event: { contentOffset: { x: number; y: number } }) => {
      const y = Math.max(0, event.contentOffset.y)
      if (column === 'pockets') pocketScrollYRef.current = y
      else rulesScrollYRef.current = y
      const maxY = Math.max(pocketScrollYRef.current, rulesScrollYRef.current)
      header.onScroll(maxY === y ? event : { contentOffset: { ...event.contentOffset, y: maxY } })
    },
    [header],
  )

  const [selectedFilter, setRuleFilter] = useState<RuleFilter>('all')
  const showFilters = canFilterMovements(state.rules)
  const ruleFilter = showFilters ? selectedFilter : 'all'
  useEffect(() => {
    if (!showFilters) setRuleFilter('all')
  }, [showFilters])
  const [captureExpanded, setCaptureExpanded] = useState(false)
  const needsReview = receiptOpenCount > 0 || pendingCount > 0
  const [recurrenceExpanded, setRecurrenceExpanded] = useState(false)
  const suggestionsChevronRef = useRef<ViewRef | null>(null)
  useDisclosureChevron(suggestionsChevronRef, recurrenceExpanded)
  const animateNextReplaceRef = useRef(false)
  const prevRuleIdsRef = useRef<Set<string> | null>(null)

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
    if (state.rules.some((rule) => rule.kind === 'expense')) {
      items.push({ type: 'section', key: 'control', data: { key: 'control' } })
    }
    if (!needsReview) items.push({ type: 'section', key: 'capture', data: { key: 'capture' } })
    return items
  }, [filteredRules, state, suggestions, split, needsReview])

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
    const previousRuleIds = prevRuleIdsRef.current
    prevRuleIdsRef.current = new Set(state.rules.map((rule) => rule.id))
    const ruleAdded =
      previousRuleIds !== null && state.rules.some((rule) => !previousRuleIds.has(rule.id))
    if (renderedItems.current === listItems) return
    const animate = animateNextReplaceRef.current || ruleAdded
    animateNextReplaceRef.current = false
    renderedItems.current = listItems
    dataSource.replaceData(listItems, animate)
  }, [dataSource, listItems, state.rules])
  useEffect(() => {
    return () => {
      dataSource.release()
    }
  }, [dataSource])

  const openRuleDetail = useCallback(
    (ruleId: string) => {
      const rule = state.rules.find((item) => item.id === ruleId)
      if (rule?.frequency === 'once') {
        const occurrenceKey = `${ruleId}:${rule.startDateISO}`
        if (state.paidOccurrenceKeys[occurrenceKey]) {
          navigation.navigate('MovimientoDetalle', { occurrenceKey })
          return
        }
      }
      navigation.navigate('ReglaDetalle', { ruleId, filter: ruleFilter })
    },
    [navigation, ruleFilter, state.rules, state.paidOccurrenceKeys],
  )
  const createPocket = useCallback(
    () => navigation.navigate('ConfigurarBolsilloSheet', undefined),
    [navigation],
  )
  const openPocketEditor = useCallback(
    (pocketId: PocketId) => navigation.navigate('BolsilloDetalle', { pocketId }),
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

  const handleConfirmTransfer = useCallback(
    (transferId: string) => {
      const result = confirmPocketTransfer(transferId)
      if (result.ok) animateNextReplaceRef.current = true
      return result
    },
    [confirmPocketTransfer],
  )

  const totalLiquidity = totalPocketBalance(state)
  // A hidden tab keeps the last focused overview instead of sweeping the
  // ledger on every commit; focusing re-derives it in the same render.
  const budgetOverviewRef = useRef<ReturnType<typeof buildBudgetOverview> | null>(null)
  const budgetOverview = useMemo(() => {
    if (!budgets.length) return null
    if (!screenFocused && budgetOverviewRef.current !== null) return budgetOverviewRef.current
    const overview = buildBudgetOverview(state, budgets, todayISO)
    budgetOverviewRef.current = overview
    return overview
  }, [screenFocused, state, budgets, todayISO])
  const subscriptions = useMemo(
    () => subscriptionPatterns(patterns, suggestions, state.rules, todayISO),
    [patterns, suggestions, state.rules, todayISO],
  )
  const annualSubscriptions = subscriptions
    .filter((item) => item.confirmed)
    .reduce((sum, item) => sum + subscriptionImpact(item), 0)
  // Same criterion as the subscriptions sheet: two lines when the year figure
  // would wrap at the system font scale.
  const subscriptionsStacked = fontScale > 1.2 || formatCOP(annualSubscriptions).length > 12
  const pocketNameFor = useCallback((id: PocketId) => pocketDisplayLabelById(state, id), [state])

  const openSaldoInicial = useCallback(
    () => rootNavigation.navigate('AjustarSaldoSheet'),
    [rootNavigation],
  )

  const openControl = () => navigation.navigate('ControlSheet')
  const active = activePockets(state)
  const [focusedPocket, setFocusedPocket] = useState<{ id: PocketId; fromCarousel: boolean }>()
  const distribution = pocketDistribution(active, focusedPocket?.id)
  const selected = distribution?.selected
  const focusPocket = (id?: PocketId, fromCarousel = false) => {
    if (selected?.id === id) return
    hapticSelection()
    setFocusedPocket(id ? { id, fromCarousel } : undefined)
  }
  const pockets = (
    <View
      style={{
        background: scenic ? colors.canvas : colors.primaryContainer,
        ...(split ? { cornerRadius: spacing.lg } : {}),
      }}
    >
      <MagdalenaHero tab="plata" enabled={scenic}>
        <View layout={{ paddingHorizontal: inset, paddingTop: split ? spacing.lg : topOffset }}>
          {selected ? (
            <LiquidityHero
              totalLiquidity={selected.balance}
              pocket={{
                name: selected.name,
                color: pocketColor(colors, state.pockets, selected.id),
              }}
              onPress={() => focusPocket()}
            />
          ) : (
            <LiquidityHero totalLiquidity={totalLiquidity} onPress={openSaldoInicial} />
          )}
          {distribution ? (
            <Text
              {...typography.bodySm}
              color={scenic ? colors.onSurface : colors.onSurfaceVariant}
              textAlign="center"
            >
              {selected ? `${selected.share} ${selected.basis}` : 'Reparto de los saldos positivos'}
            </Text>
          ) : null}
        </View>
      </MagdalenaHero>
      <View
        layout={{
          gap: distribution ? spacing.sm : spacing.lg,
          paddingTop: scenic || distribution ? 0 : spacing.lg,
          paddingHorizontal: inset,
          paddingBottom: spacing.md,
        }}
      >
        {distribution ? (
          <ShareBar
            idPrefix="pocket-share"
            resetLabel="Ver saldo total"
            segments={distribution.segments.map(({ id, name, balance, share, basis }) => ({
              id,
              balance,
              color: pocketColor(colors, state.pockets, id),
              label: `Mostrar ${name}. ${formatCOP(balance)}. ${share} ${basis}.`,
            }))}
            selectedId={distribution.selected?.id}
            onSelect={focusPocket}
          />
        ) : null}
        <View layout={{ flexDirection: 'row', gap: spacing.md }}>
          {active.length > 1 ? (
            <Button
              title="Transferir"
              size={fontScale > 1.2 ? 'sm' : 'md'}
              accessibilityLabel="Registrar transferencia"
              layout={{
                flex: 1,
                minHeight: POCKET_ACTION_HEIGHT,
                paddingHorizontal: spacing.sm,
              }}
              onPress={() =>
                selected
                  ? rootNavigation.navigate('TransferirBolsillosSheet', {
                      prefill: { from: selected.id },
                    })
                  : rootNavigation.navigate('TransferirBolsillosSheet')
              }
            />
          ) : null}
          <Button
            title={fontScale > 1.2 ? '+ Bolsillo' : 'Nuevo bolsillo'}
            size={fontScale > 1.2 ? 'sm' : 'md'}
            accessibilityLabel="Nuevo bolsillo"
            variant="tonal"
            layout={{
              flex: 1,
              minHeight: POCKET_ACTION_HEIGHT,
              paddingHorizontal: spacing.sm,
            }}
            style={{ background: colors.secondaryContainer }}
            onPress={createPocket}
          />
        </View>
        <PocketCarousel
          focus={selected && !focusedPocket?.fromCarousel ? focusedPocket : undefined}
          selectedId={selected?.id}
          onFocus={distribution ? (id) => focusPocket(id, true) : undefined}
          panelWidth={layout.adaptive ? panelWidth : undefined}
          pockets={state.pockets}
          onSelect={openPocketEditor}
          showRate={experience === 'advanced'}
        />
      </View>
    </View>
  )
  const capture = (
    <CaptureSection
      expanded={captureExpanded}
      onToggle={() => setCaptureExpanded((value) => !value)}
      receiptOpenCount={receiptOpenCount}
      inboxPendingCount={pendingCount}
      onOpenComprobantes={openComprobantes}
      onOpenAnalizarMensaje={openAnalizarMensaje}
      onOpenBandeja={openBandeja}
    />
  )
  const renderers: ListRenderers<MovementListTypes> = {
    section: ({ item }) => {
      switch (item.data.key) {
        case 'bolsillos':
          return pockets
        case 'rulesHeader':
          return (
            <ConnectedSurface
              detached={split}
              backdropColor={scenic ? colors.canvas : colors.primaryContainer}
            >
              <View
                layout={{
                  gap: spacing.sm,
                  paddingBottom: spacing.sm,
                  paddingHorizontal: split ? inset : 0,
                }}
              >
                {needsReview ? capture : null}
                {pendingTransfers.length > 0 ? (
                  <PendingTransfersCard
                    transfers={pendingTransfers}
                    onConfirm={handleConfirmTransfer}
                    pocketNameFor={pocketNameFor}
                  />
                ) : null}
                <ControlRow
                  icon="chart"
                  title={
                    spendingLimitSummary(budgetOverview)
                      ? 'Límites de gasto'
                      : 'Definir límites de gasto'
                  }
                  summary={spendingLimitSummary(budgetOverview)}
                  over={budgetOverview?.overCount ?? 0}
                  onPress={openControl}
                />
                <ControlRow
                  icon="calendar"
                  title="Suscripciones"
                  summary={
                    annualSubscriptions
                      ? subscriptionsStacked
                        ? undefined
                        : `${formatCOP(annualSubscriptions / 12)}/mes · ${formatCOP(annualSubscriptions)}/año estimados`
                      : subscriptions.length
                        ? 'Revisar posibles suscripciones'
                        : 'Ver calendario y añadir cobros'
                  }
                  summaryLines={
                    annualSubscriptions && subscriptionsStacked
                      ? [
                          `${formatCOP(annualSubscriptions / 12)}/mes`,
                          `${formatCOP(annualSubscriptions)}/año estimados`,
                        ]
                      : undefined
                  }
                  tabular={annualSubscriptions > 0}
                  onPress={() => navigation.navigate('ControlSheet', { section: 'subscriptions' })}
                />
                <Text
                  {...typography.headlineMd}
                  color={colors.onSurface}
                  layout={{ paddingVertical: spacing.xs }}
                >
                  Ingresos y gastos
                </Text>
                {showFilters ? (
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
                title="Todavía no tienes ingresos ni gastos"
                description={
                  isBusiness
                    ? 'Puedes empezar con una venta o un gasto fijo como el arriendo del local.'
                    : 'Puedes empezar con tu sueldo o un pago fijo como el arriendo.'
                }
                icon={
                  <Icon
                    name="movements"
                    layout={{ width: 22, height: 22 }}
                    style={{ tintColor: colors.primary }}
                  />
                }
                primaryAction={{
                  label: 'Programar gasto o ingreso',
                  onPress: () => rootNavigation.navigate('MovimientoFormSheet', {}),
                }}
                secondaryAction={{
                  label: 'Ver un ejemplo',
                  onPress: () => rootNavigation.navigate('EjemploSheet'),
                }}
              />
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
                  title="Sugerencias para programar"
                  accessibilityLabel={`${recurrenceExpanded ? 'Ocultar' : 'Ver'} sugerencias para programar (${suggestions.length})`}
                  leftIcon={
                    <Icon
                      name="sparkle"
                      resizeMode="contain"
                      layout={{ width: 16, height: 16 }}
                      style={{ tintColor: colors.primary }}
                    />
                  }
                  rightIcon={
                    <View ref={suggestionsChevronRef} layout={{ width: 14, height: 14 }}>
                      <Icon
                        name="arrow"
                        resizeMode="contain"
                        layout={{ width: 14, height: 14 }}
                        style={{ tintColor: colors.onSurfaceVariant }}
                      />
                    </View>
                  }
                  onPress={() => setRecurrenceExpanded((prev) => !prev)}
                  layout={{
                    justifyContent: 'space-between',
                    paddingHorizontal: spacing.md,
                  }}
                />
              </Card>

              {recurrenceExpanded ? (
                <EnteringView layout={{ gap: spacing.sm }}>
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
                </EnteringView>
              ) : null}
            </View>
          )

        case 'control': {
          return (
            <View layout={{ gap: spacing.sm, paddingTop: spacing.xl, paddingHorizontal: inset }}>
              {state.rules.some((rule) => rule.kind === 'expense') ? (
                <AssistantLink query="expenses" />
              ) : null}
            </View>
          )
        }
        case 'capture':
          return <View layout={{ paddingHorizontal: inset, gap: spacing.lg }}>{capture}</View>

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
      }}
      style={{ background: colors.canvas }}
    >
      <View ref={contentRef} layout={{ flex: 1, flexDirection: split ? 'row' : 'column' }}>
        {split ? (
          <ScrollView
            onScroll={(event) => handleSplitScroll('pockets', event)}
            layout={{ width: panelWidth, marginLeft: contentInsets.left + spacing.pageMargin }}
            contentInsetAdjustmentBehavior="never"
            showsVerticalScrollIndicator={false}
          >
            <ScrollViewContent layout={{ paddingTop: topOffset, paddingBottom: bottomOffset }}>
              {pockets}
            </ScrollViewContent>
          </ScrollView>
        ) : null}
        <List
          onScroll={split ? (event) => handleSplitScroll('rules', event) : header.onScroll}
          dataSource={dataSource}
          renderers={renderers}
          estimatedItemSize={96}
          showsVerticalScrollIndicator={false}
          contentPadding={{
            top: split ? topOffset : 0,
            bottom: bottomOffset,
            left: 0,
            right: contentInsets.right,
          }}
          layout={{ flex: 1 }}
        />
      </View>

      <FloatingHeader
        title="Plata"
        scroll={header}
        blurSourceRef={contentRef}
        actions={
          state.rules.length > 0
            ? {
                items: [
                  {
                    id: 'programar',
                    label: 'Programar gasto o ingreso',
                    icon: 'plus',
                    onPress: () => rootNavigation.navigate('MovimientoFormSheet', {}),
                  },
                ],
              }
            : undefined
        }
      />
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
