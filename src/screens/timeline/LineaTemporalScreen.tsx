import { SharedElement, useNavigation, useRoute } from 'nitro-ui-navigation'
import {
  AnimationCurve,
  createListDataSource,
  List,
  type ListRenderers,
  ScrollView,
  ScrollViewContent,
  TapGestureRecognizer,
  Text,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import {
  Badge,
  Button,
  EmptyStateCard,
  EnteringView,
  FloatingBackButton,
  FloatingHeader,
  type FloatingHeaderAction,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  SegmentedControl,
  useScrollingHeader,
} from '../../components/ui'
import {
  AdaptiveListDetail,
  useAdaptiveContentInsets,
  useAdaptiveLayout,
} from '../../components/ui/Adaptive'
import { movementIcon } from '../../components/ui/TabSurface'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { addDaysISO, formatSpanishDate } from '../../domain/format'
import { recordedBalances } from '../../domain/movementBalance'
import { pocketDisplayLabelById } from '../../domain/pockets'
import type { ProfileId } from '../../domain/profiles'
import type { PocketId } from '../../domain/types'
import { hapticImpact, hapticNotification } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
  TimelineStackParamList,
} from '../../navigation/types'
import {
  useFinancialActions,
  useFinancialFlags,
  useFinancialState,
  useProjection,
  useTodayISO,
} from '../../state/financialSelectors'
import { useActiveProfileId } from '../../state/ProfileStore'
import { getDeviceFontScale } from '../../theme/fontScale'
import {
  getScaledThemeTokens,
  getThemeTokens,
  hairlineBorderLayout,
  hairlineBorderStyle,
  type LayoutProps,
  type ResolvedColorScheme,
  radii,
  spacing,
  useTheme,
  type ViewStyleProps,
} from '../../theme/tokens'
import { TimelineCalendar } from './TimelineCalendar'
import {
  activityMonths,
  calendarItems,
  nearbyActivity,
  type TimelineCalendarProps,
} from './timelineCalendarModel'
import {
  type TimelineFilterCriteria,
  type TimelineFilterValue,
  timelineRouteParams,
} from './timelineFilter'
import { timelineHistory } from './timelineHistory'
import {
  buildTimelineItems,
  createTimelineBuildCache,
  type EventRowItemData,
  type MonthHeaderItemData,
  type TimelineListTypes,
  timelineRowText,
} from './timelineListItems'

export interface LineaTemporalScreenProps {
  onSelectEvent?: (key: string) => void
  selectedKey?: string
  navigation?: StackNavigationProp<TimelineStackParamList, 'LineaTemporalHome'>
  route?: ScreenRouteProp<TimelineStackParamList, 'LineaTemporalHome'>
}

interface FilterOption {
  id: TimelineFilterValue
  label: string
  icon: FloatingHeaderAction['icon']
}

const FILTER_OPTIONS: readonly FilterOption[] = [
  { id: 'all', label: 'Todos', icon: 'timeline' },
  { id: 'income', label: 'Ingresos', icon: 'arrowUp' },
  { id: 'expense', label: 'Gastos', icon: 'receipt' },
  { id: 'pending', label: 'Pendientes', icon: 'calendar' },
  { id: 'yield', label: 'Rendimientos', icon: 'sparkle' },
]

const PRIMARY_FILTERS = FILTER_OPTIONS.slice(0, 3).map(({ id, label }) => ({ value: id, label }))
type ScreenListTypes = TimelineListTypes & {
  dayHeader: { dateISO: string; label: string }
  dayRow: EventRowItemData
  filters: {
    calendar: TimelineCalendarProps
    monthSummary?: MonthHeaderItemData
    filter: TimelineFilterValue
    summary: string
    scheme: ResolvedColorScheme
    top: number
  }
}
const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function formatMonthKeyLabel(monthKey: string): string {
  if (!MONTH_KEY_RE.test(monthKey)) return monthKey
  try {
    return formatSpanishDate(`${monthKey}-01`, 'monthYear')
  } catch {
    return monthKey
  }
}

function formatDateRangeLabel(range: { startISO: string; endISO: string }): string {
  const formatDay = (dateISO: string): string => {
    if (!ISO_DATE_RE.test(dateISO)) return dateISO
    try {
      return formatSpanishDate(dateISO, 'short')
    } catch {
      return dateISO
    }
  }
  return `${formatDay(range.startISO)} – ${formatDay(range.endISO)}`
}

const MONTH_HEADER_ROW_LAYOUT: LayoutProps = {
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'space-between',
  paddingHorizontal: spacing.pageMargin,
  paddingTop: spacing.lg,
  paddingBottom: spacing.sm,
  gap: spacing.md,
}

const MONTH_HEADER_TITLE_LAYOUT: LayoutProps = {
  flex: 1,
  flexDirection: 'row',
  alignItems: 'center',
  gap: spacing.sm,
}

const ROW_CARD_LAYOUT: LayoutProps = {
  flexDirection: 'row',
  alignItems: 'center',
  paddingVertical: spacing.md,
  gap: spacing.sm,
  marginHorizontal: spacing.pageMargin,
}

const SLOT_SIZE = 44
const TILE_SIZE = 40
const LEADING_SLOT_LAYOUT: LayoutProps = {
  width: SLOT_SIZE,
  height: SLOT_SIZE,
  alignItems: 'center',
  justifyContent: 'center',
}

const TILE_LAYOUT: LayoutProps = {
  width: TILE_SIZE,
  height: TILE_SIZE,
  alignItems: 'center',
  justifyContent: 'center',
}
const TILE_ICON_LAYOUT: LayoutProps = { width: 20, height: 20 }
const STATIC_TILE_LAYOUT: LayoutProps = { ...TILE_LAYOUT, margin: (SLOT_SIZE - TILE_SIZE) / 2 }
const UNCHECKED_LAYOUT: LayoutProps = {
  position: 'absolute',
  right: 0,
  bottom: 0,
  width: 14,
  height: 14,
  ...hairlineBorderLayout(1),
}
const ROW_DETAIL_LAYOUT: LayoutProps = {
  flex: 1,
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: spacing.sm,
}

const ROW_TEXT_COL_LAYOUT: LayoutProps = {
  flex: 1,
  gap: spacing.xs,
}

const ROW_AMOUNT_COL_LAYOUT: LayoutProps = {
  maxWidth: '55%',
  alignItems: 'flex-end',
  gap: spacing.xxs,
}

const ROW_BADGE_LAYOUT: LayoutProps = {
  marginTop: spacing.xxs,
}

interface TimelineRowStyleSet {
  cardActive: ViewStyleProps
  cardDimmed: ViewStyleProps
  checkPaid: ViewStyleProps
  unchecked: ViewStyleProps
  checkIconVisible: { tintColor: string; opacity: number }
  nonRuleSkipped: ViewStyleProps
  nonRuleDebt: ViewStyleProps
  nonRulePrimary: ViewStyleProps
  iconSkipped: { tintColor: string; opacity: number }
  iconDebt: { tintColor: string; opacity: number }
  iconPrimary: { tintColor: string; opacity: number }
}

function buildRowStyleSet(scheme: ResolvedColorScheme, profile: ProfileId): TimelineRowStyleSet {
  const { colors } = getThemeTokens(scheme, profile)
  return {
    cardActive: { background: colors.canvas, opacity: 1 },
    cardDimmed: { background: colors.canvas, opacity: 0.62 },
    checkPaid: { background: colors.primary, cornerRadius: radii.md + spacing.xs },
    unchecked: {
      background: colors.surface,
      cornerRadius: radii.full,
      ...hairlineBorderStyle(colors, colors.outline),
    },
    checkIconVisible: { tintColor: colors.onPrimary, opacity: 1 },
    nonRuleSkipped: {
      background: colors.surfaceContainer,
      cornerRadius: radii.md + spacing.xs,
    },
    nonRuleDebt: { background: colors.tertiaryContainer, cornerRadius: radii.md + spacing.xs },
    nonRulePrimary: { background: colors.primaryContainer, cornerRadius: radii.md + spacing.xs },
    iconSkipped: {
      tintColor: colors.onSurfaceVariant,
      opacity: 1,
    },
    iconDebt: {
      tintColor: colors.tertiary,
      opacity: 1,
    },
    iconPrimary: {
      tintColor: colors.primary,
      opacity: 1,
    },
  }
}

const ROW_THEME_STYLES: Record<`${ResolvedColorScheme}:${ProfileId}`, TimelineRowStyleSet> = {
  'light:personal': buildRowStyleSet('light', 'personal'),
  'dark:personal': buildRowStyleSet('dark', 'personal'),
  'light:business': buildRowStyleSet('light', 'business'),
  'dark:business': buildRowStyleSet('dark', 'business'),
}

interface MonthHeaderRowProps {
  data: Pick<MonthHeaderItemData, 'monthLabel' | 'scheme'> &
    Partial<Pick<MonthHeaderItemData, 'formattedNet' | 'netTone' | 'eventCountLabel'>>
  profile: ProfileId
  onCurrentMonth?: () => void
  showCount?: boolean
  belowCalendar?: boolean
}

const MonthHeaderRow = memo(function MonthHeaderRow({
  data,
  profile,
  onCurrentMonth,
  showCount,
  belowCalendar,
}: MonthHeaderRowProps) {
  const { colors, typography, fonts } = getThemeTokens(data.scheme, profile)

  const netColor =
    data.netTone === 'positive'
      ? colors.positive
      : data.netTone === 'negative'
        ? colors.error
        : colors.onSurfaceVariant

  return (
    <View
      layout={
        belowCalendar ? { ...MONTH_HEADER_ROW_LAYOUT, paddingTop: 0 } : MONTH_HEADER_ROW_LAYOUT
      }
    >
      <View
        layout={
          showCount ? { ...MONTH_HEADER_TITLE_LAYOUT, minHeight: 44 } : MONTH_HEADER_TITLE_LAYOUT
        }
      >
        <View layout={{ flexShrink: 1 }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight={typography.titleLg.fontWeight}
            numberOfLines={showCount ? 2 : 1}
          >
            {data.monthLabel.charAt(0).toUpperCase() + data.monthLabel.slice(1)}
          </Text>
          {showCount && data.eventCountLabel ? (
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              {data.eventCountLabel}
            </Text>
          ) : null}
        </View>
        {onCurrentMonth ? (
          <Button
            variant="ghost"
            title="Este mes"
            layout={{ paddingHorizontal: spacing.xs }}
            onPress={onCurrentMonth}
          />
        ) : null}
      </View>

      {data.formattedNet ? (
        <Text
          color={netColor}
          font={fonts.tabularBold}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          numberOfLines={1}
        >
          {data.formattedNet}
        </Text>
      ) : null}
    </View>
  )
})

interface TimelineEventRowProps {
  daily?: boolean
  embedded?: boolean
  selected?: boolean
  data: EventRowItemData
  profile: ProfileId
  onTogglePaid: (item: EventRowItemData) => void
  onOpenDetail: (occurrenceKey: string) => void
}

const TimelineEventRow = memo(function TimelineEventRow({
  daily,
  embedded,
  selected,
  data,
  profile,
  onTogglePaid,
  onOpenDetail,
}: TimelineEventRowProps) {
  const { colors, typography, fonts, motion } = getThemeTokens(data.scheme, profile)
  const rowStyles = ROW_THEME_STYLES[`${data.scheme}:${profile}`]
  const text = timelineRowText(data)
  const cardRef = useRef<ViewRef | null>(null)
  const checkCircleRef = useRef<ViewRef | null>(null)
  const toggleRef = useRef<ViewRef | null>(null)
  const detailRef = useRef<ViewRef | null>(null)

  const dataRef = useRef(data)
  const onTogglePaidRef = useRef(onTogglePaid)
  const onOpenDetailRef = useRef(onOpenDetail)
  const motionRef = useRef(motion)
  dataRef.current = data
  onTogglePaidRef.current = onTogglePaid
  onOpenDetailRef.current = onOpenDetail
  motionRef.current = motion

  const [activateToggle] = useState(() => () => onTogglePaidRef.current(dataRef.current))
  const [activateDetail] = useState(() => () => onOpenDetailRef.current(dataRef.current.eventKey))
  const { viewRef: detailViewRef, gestureRecognizers: detailRecognizers } = usePressFeedback({
    onPress: activateDetail,
    viewRef: detailRef,
    pressedScale: 0.985,
  })

  useAccessibility(
    toggleRef,
    data.paid ? text.detailA11yLabel : text.toggleA11yLabel,
    'button',
    data.canTogglePaid,
    false,
    activateToggle,
  )
  useAccessibility(
    detailRef,
    selected ? `${text.detailA11yLabel}, seleccionado` : text.detailA11yLabel,
    'button',
    true,
    false,
    activateDetail,
  )

  const prevIdentityRef = useRef<{
    key: string
    paid: boolean
    skipped: boolean
    dimmed: boolean
  } | null>(null)
  const animatedScaleRef = useRef(false)

  // A recycled cell may switch between read-only and payable events. Only
  // attach the gesture to a payment control, but reuse it for the cell's life.
  const [toggleRecognizers] = useState(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      const current = dataRef.current
      if (!current.canTogglePaid) return
      const circle = checkCircleRef.current
      const m = motionRef.current
      if (circle) {
        animatedScaleRef.current = true
        circle
          .animate(m.stateChange * 0.5, AnimationCurve.EaseOut, () => {
            circle.setScale(0.84, 0.84, 1)
          })
          .startAnimation()
        circle
          .animateSpring(m.stateChange, 0.78, () => {
            circle.setScale(1, 1, 1)
          })
          .startAnimation(m.stateChange * 0.45)
      }
      onTogglePaidRef.current(current)
    }
    return [recognizer]
  })

  useEffect(() => {
    return () => {
      toggleRecognizers[0]?.dispose()
    }
  }, [toggleRecognizers])

  const dimmed = data.skipped || (data.paid && !daily)
  const targetOpacity = dimmed ? 0.62 : 1

  useLayoutEffect(() => {
    const card = cardRef.current
    const prev = prevIdentityRef.current
    if (card && prev !== null) {
      if (
        prev.key === data.eventKey &&
        (prev.paid !== data.paid || prev.skipped !== data.skipped)
      ) {
        card
          .animate(motion.stateChange, motion.curve, () => {
            card.opacity = targetOpacity
          })
          .startAnimation()
      } else {
        if (prev.dimmed !== dimmed) {
          card.opacity = targetOpacity
        }
        if (animatedScaleRef.current) {
          checkCircleRef.current?.setScale(1, 1, 1)
          animatedScaleRef.current = false
        }
      }
    }
    prevIdentityRef.current = {
      key: data.eventKey,
      paid: data.paid,
      skipped: data.skipped,
      dimmed,
    }
  }, [
    data.eventKey,
    data.paid,
    data.skipped,
    dimmed,
    targetOpacity,
    motion.stateChange,
    motion.curve,
  ])

  const amountColor = dimmed
    ? colors.onSurfaceVariant
    : text.amountTone === 'income'
      ? colors.positive
      : text.amountTone === 'expense'
        ? colors.onSurface
        : colors.onSurfaceVariant

  const checked = data.canTogglePaid && data.paid
  const tileIcon = checked
    ? 'check'
    : data.source === 'debt' || data.source === 'card_purchase'
      ? 'debts'
      : data.source === 'transfer'
        ? 'transfer'
        : data.source === 'yield'
          ? 'trendUp'
          : movementIcon(data.title, data.category, data.kind === 'income' ? 'in' : 'out')
  const pending =
    data.source === 'rule' && !data.paid && !data.skipped && data.scheduledDateISO === data.dateISO
  const status = data.partialPending
    ? 'Pago parcial'
    : data.kind === 'income'
      ? 'Por cobrar'
      : 'Pendiente'
  const subtitle = pending
    ? daily
      ? status
      : `${text.dateShort} · ${status}`
    : daily && (data.paid || data.dateISO === data.scheduledDateISO) && text.subtitle
      ? text.subtitle
      : text.dateAndSubtitle
  const tile = (
    <View
      ref={checkCircleRef}
      layout={data.canTogglePaid ? TILE_LAYOUT : STATIC_TILE_LAYOUT}
      style={
        checked
          ? rowStyles.checkPaid
          : data.skipped
            ? rowStyles.nonRuleSkipped
            : data.source === 'debt'
              ? rowStyles.nonRuleDebt
              : rowStyles.nonRulePrimary
      }
    >
      <Icon
        name={tileIcon}
        resizeMode="contain"
        layout={TILE_ICON_LAYOUT}
        style={
          checked
            ? rowStyles.checkIconVisible
            : data.skipped
              ? rowStyles.iconSkipped
              : data.source === 'debt'
                ? rowStyles.iconDebt
                : rowStyles.iconPrimary
        }
      />
    </View>
  )
  return (
    <SharedElement id={`${embedded ? 'list-' : ''}event-${data.eventKey}`}>
      <View
        ref={cardRef}
        layout={ROW_CARD_LAYOUT}
        style={
          selected
            ? {
                background: colors.primaryContainer,
                cornerRadius: radii.md,
                opacity: targetOpacity,
              }
            : dimmed
              ? rowStyles.cardDimmed
              : rowStyles.cardActive
        }
      >
        {data.canTogglePaid ? (
          <View
            key="payment-toggle"
            ref={toggleRef}
            gestureRecognizers={toggleRecognizers}
            isUserInteractionEnabled
            layout={LEADING_SLOT_LAYOUT}
          >
            {tile}
            {!checked ? (
              <View
                isUserInteractionEnabled={false}
                layout={UNCHECKED_LAYOUT}
                style={rowStyles.unchecked}
              />
            ) : null}
          </View>
        ) : (
          tile
        )}
        <View
          isUserInteractionEnabled={false}
          layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1 }}
          style={{ background: colors.outlineVariant }}
        />
        <View
          ref={detailViewRef}
          gestureRecognizers={detailRecognizers}
          isUserInteractionEnabled
          layout={ROW_DETAIL_LAYOUT}
        >
          <View layout={ROW_TEXT_COL_LAYOUT}>
            <Text
              color={dimmed ? colors.onSurfaceVariant : colors.onSurface}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              fontWeight={typography.titleMd.fontWeight}
              numberOfLines={1}
            >
              {data.title}
            </Text>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
              numberOfLines={1}
            >
              {subtitle}
            </Text>
            {text.badgeText ? (
              <Badge
                label={text.badgeText}
                tone={text.badgeTone ?? 'neutral'}
                size="sm"
                layout={ROW_BADGE_LAYOUT}
                tokens={getScaledThemeTokens(data.scheme, getDeviceFontScale(), false, profile)}
              />
            ) : null}
          </View>

          <View layout={ROW_AMOUNT_COL_LAYOUT}>
            <Text
              color={amountColor}
              font={data.historicalAmountUnknown ? undefined : fonts.tabularBold}
              fontSize={
                data.historicalAmountUnknown
                  ? typography.bodySm.fontSize
                  : typography.titleMd.fontSize
              }
              lineHeight={
                data.historicalAmountUnknown
                  ? typography.bodySm.lineHeight
                  : typography.titleMd.lineHeight
              }
              textAlign="end"
              numberOfLines={data.historicalAmountUnknown ? 2 : 1}
            >
              {text.formattedAmount}
            </Text>
            {text.formattedBalanceAfter ? (
              <Text
                color={colors.onSurfaceVariant}
                font={fonts.tabularRegular}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                numberOfLines={1}
              >
                {text.formattedBalanceAfter}
              </Text>
            ) : null}
          </View>
        </View>
      </View>
    </SharedElement>
  )
})

export function LineaTemporalScreen({
  onSelectEvent,
  selectedKey,
  navigation: propNavigation,
  route: propRoute,
}: LineaTemporalScreenProps) {
  const hookNavigation =
    useNavigation<StackNavigationProp<TimelineStackParamList, 'LineaTemporalHome'>>()
  const hookRoute = useRoute<ScreenRouteProp<TimelineStackParamList, 'LineaTemporalHome'>>()
  const navigation = propNavigation ?? hookNavigation
  const route = propRoute ?? hookRoute

  const insets = useSafeAreaInsets()
  const { scheme, colors, spacing, typography } = useTheme()
  const activeProfile = useActiveProfileId()
  const header = useScrollingHeader()
  const contentRef = useRef<ViewRef | null>(null)
  const layout = useAdaptiveLayout()
  const contentInsets = useAdaptiveContentInsets()
  const contentTopOffset = getFloatingHeaderContentOffset(
    insets.top,
    false,
    layout.headerMode === 'compact',
  )
  const state = useFinancialState()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { recoveryRawJson } = useFinancialFlags()
  const fullYearProjection = useProjection('year')
  const today = useTodayISO()
  const { toggleOccurrencePaid, payDebtInstallment } = useFinancialActions()

  const initialLinkId = route.params?.linkId
  const initialFilter = route.params?.initialFilter
  const initialRecordStatus = route.params?.initialRecordStatus
  const initialOverdueBeforeISO = route.params?.initialOverdueBeforeISO
  const [overdueBeforeISO, setOverdueBeforeISO] = useState(initialOverdueBeforeISO)
  const initialMonthKey = route.params?.initialMonthKey
  const initialCategory = route.params?.initialCategory
  const initialSearch = route.params?.initialSearch
  const initialPocketId = route.params?.initialPocketId
  const initialRange = route.params?.initialRange

  const [filter, setFilter] = useState<TimelineFilterValue>(() => initialFilter ?? 'all')
  const [recordStatus, setRecordStatus] = useState<'paid' | 'pending' | undefined>(
    () => initialRecordStatus,
  )
  const [monthKey, setMonthKey] = useState<string | undefined>(() => initialMonthKey)
  const [category, setCategory] = useState<string | undefined>(() => initialCategory)
  const [search, setSearch] = useState<string | undefined>(() => initialSearch)
  const [pocketId, setPocketId] = useState<PocketId | undefined>(() => initialPocketId)
  const [range, setRange] = useState(initialRange)
  const [paymentError, setPaymentError] = useState<string | null>(null)

  // A filter/status/month change comes from the header menu or a deep link, so the
  // resulting row diff is structural and user initiated: it may animate. Data ticks
  // (marking an occurrence paid) and theme repaints also replace the whole snapshot;
  // animating those would replay every row, so the data effect only animates when a
  // handler armed this flag right before the change.
  const animateNextReplaceRef = useRef(false)
  const hasPublishedListRef = useRef(false)
  // Latest committed criteria: the deep-link effects compare against it without
  // pulling the whole filter state into their dependency lists.
  const latestCriteriaRef = useRef({
    filter,
    recordStatus,
    monthKey,
    category,
    search,
    pocketId,
    range,
    overdueBeforeISO,
  })
  latestCriteriaRef.current = {
    filter,
    recordStatus,
    monthKey,
    category,
    search,
    pocketId,
    range,
    overdueBeforeISO,
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: A repeated link restores a cleared filter.
  useEffect(() => {
    setOverdueBeforeISO(initialOverdueBeforeISO)
  }, [initialOverdueBeforeISO, initialLinkId])

  // biome-ignore lint/correctness/useExhaustiveDependencies: initialLinkId re-applies the route filter when a new link arrives
  useEffect(() => {
    const next = initialFilter ?? 'all'
    if (next === latestCriteriaRef.current.filter) return
    animateNextReplaceRef.current = true
    setFilter(next)
  }, [initialFilter, initialLinkId])

  // biome-ignore lint/correctness/useExhaustiveDependencies: initialLinkId re-applies the route filter when a new link arrives
  useEffect(() => {
    if (initialRecordStatus === latestCriteriaRef.current.recordStatus) return
    animateNextReplaceRef.current = true
    setRecordStatus(initialRecordStatus)
  }, [initialRecordStatus, initialLinkId])

  // biome-ignore lint/correctness/useExhaustiveDependencies: initialLinkId re-applies the route filter when a new link arrives
  useEffect(() => {
    if (initialMonthKey === latestCriteriaRef.current.monthKey) return
    animateNextReplaceRef.current = true
    setMonthKey(initialMonthKey)
  }, [initialMonthKey, initialLinkId])

  // biome-ignore lint/correctness/useExhaustiveDependencies: initialLinkId re-applies the route filter when a new link arrives
  useEffect(() => {
    if (initialCategory === latestCriteriaRef.current.category) return
    animateNextReplaceRef.current = true
    setCategory(initialCategory)
  }, [initialCategory, initialLinkId])

  // biome-ignore lint/correctness/useExhaustiveDependencies: initialLinkId re-applies the route filter when a new link arrives
  useEffect(() => {
    if (initialSearch === latestCriteriaRef.current.search) return
    animateNextReplaceRef.current = true
    setSearch(initialSearch)
  }, [initialSearch, initialLinkId])

  // biome-ignore lint/correctness/useExhaustiveDependencies: initialLinkId re-applies the route filter when a new link arrives
  useEffect(() => {
    if (initialPocketId === latestCriteriaRef.current.pocketId) return
    animateNextReplaceRef.current = true
    setPocketId(initialPocketId)
  }, [initialPocketId, initialLinkId])

  // biome-ignore lint/correctness/useExhaustiveDependencies: initialLinkId re-applies the route filter when a new link arrives
  useEffect(() => {
    const currentRange = latestCriteriaRef.current.range
    if (
      currentRange?.startISO === initialRange?.startISO &&
      currentRange?.endISO === initialRange?.endISO &&
      currentRange?.scheduled === initialRange?.scheduled
    )
      return
    animateNextReplaceRef.current = true
    setRange(initialRange)
  }, [initialRange, initialLinkId])

  const filterCriteria = useMemo<TimelineFilterCriteria>(
    () => ({ filter, recordStatus, monthKey, category, search, pocketId, range, overdueBeforeISO }),
    [filter, recordStatus, monthKey, category, search, pocketId, range, overdueBeforeISO],
  )
  // The embedded copy edits the original timeline route, never the active detail's params.
  const updateOrigin = useCallback(
    (next: TimelineFilterCriteria) => {
      if (!onSelectEvent) return
      navigation.dispatch({
        type: 'SET_PARAMS',
        source: route.key,
        payload: { params: timelineRouteParams(next) },
      })
    },
    [navigation, onSelectEvent, route.key],
  )

  // Extra criteria from a deep link can be cleared without losing the selected segment.
  const activeFilterParts = useMemo(() => {
    const parts: string[] = []
    if (overdueBeforeISO) parts.push('Pagos atrasados')
    if (recordStatus === 'paid') parts.push('Pagado')
    if (recordStatus === 'pending') parts.push('Pendiente')
    if (monthKey) parts.push(formatMonthKeyLabel(monthKey))
    if (category?.trim()) parts.push(category.trim())
    if (search?.trim()) parts.push(search.trim())
    if (pocketId) parts.push(pocketDisplayLabelById(state, pocketId))
    if (range) parts.push(formatDateRangeLabel(range))
    return parts
  }, [recordStatus, monthKey, category, search, pocketId, state, range, overdueBeforeISO])

  const activeFilterSummary = activeFilterParts.join(' · ')

  const selectedFilterLabel = useMemo(
    () => FILTER_OPTIONS.find((opt) => opt.id === filter)?.label ?? 'Todos',
    [filter],
  )

  const handleSelectFilterById = useCallback(
    (id: string) => {
      const next = FILTER_OPTIONS.find((opt) => opt.id === id)
      if (!next || next.id === latestCriteriaRef.current.filter) return
      animateNextReplaceRef.current = true
      setFilter(next.id)
      updateOrigin({ ...latestCriteriaRef.current, filter: next.id })
    },
    [updateOrigin],
  )

  const headerActions = useMemo<FloatingHeaderAction[]>(
    () =>
      FILTER_OPTIONS.map((opt) => ({
        id: opt.id,
        label: opt.label,
        icon: opt.icon,
        selected: filter === opt.id,
        onPress: () => handleSelectFilterById(opt.id),
      })),
    [filter, handleSelectFilterById],
  )

  const handleOpenDetail = useCallback(
    (occurrenceKey: string) => {
      hapticImpact('light')
      if (occurrenceKey.startsWith('bpayroll:') || occurrenceKey.startsWith('bpila:')) {
        rootNavigation.navigate('CorridaNominaSheet')
        return
      }
      if (onSelectEvent) {
        onSelectEvent(occurrenceKey)
        return
      }
      navigation.setParams(timelineRouteParams(latestCriteriaRef.current))
      navigation.navigate('MovimientoDetalle', { occurrenceKey })
    },
    [navigation, onSelectEvent, rootNavigation],
  )
  const handleTogglePaid = useCallback(
    (item: EventRowItemData) => {
      if (!item.canTogglePaid) return
      if (item.paid) {
        handleOpenDetail(item.eventKey)
        return
      }
      if (item.source === 'debt' && item.debtId) {
        const result = payDebtInstallment(item.debtId, item.originalDateISO)
        if (!result.ok) {
          hapticNotification('error')
          setPaymentError(result.error ?? 'No se pudo registrar la cuota.')
          return
        }
        hapticImpact('medium')
        setPaymentError(null)
        return
      }
      if (!item.ruleId) return
      const origKey = `${item.ruleId}:${item.originalDateISO}`
      const event = fullYearProjection.timelineEvents.find(
        (timelineEvent) => timelineEvent.key === item.eventKey,
      )
      if (item.partialPending === true || event?.remainingAmount !== undefined) {
        handleOpenDetail(item.eventKey)
        return
      }
      if (event && event.kind === 'expense') {
        hapticImpact('light')
        rootNavigation.navigate('MarcarPagoSheet', {
          occurrenceKey: origKey,
          fallbackTitle: event.title,
          fallbackAmount: Math.abs(event.amount),
          fallbackDateISO: event.scheduledDateISO,
        })
        return
      }
      const result = toggleOccurrencePaid(origKey, true)
      if (!result.ok) {
        hapticNotification('error')
        setPaymentError(result.error ?? 'No se pudo marcar como pagado.')
        return
      }
      hapticImpact('medium')
      setPaymentError(null)
    },
    [
      toggleOccurrencePaid,
      payDebtInstallment,
      fullYearProjection,
      handleOpenDetail,
      rootNavigation,
    ],
  )

  // The pill only lists the extra criteria, so «Limpiar» keeps the chosen filter.
  const handleClearCriteria = useCallback(() => {
    const current = latestCriteriaRef.current
    if (
      !current.recordStatus &&
      !current.monthKey &&
      !current.category &&
      !current.search &&
      !current.pocketId &&
      !current.range &&
      !current.overdueBeforeISO
    )
      return
    setOverdueBeforeISO(undefined)
    animateNextReplaceRef.current = true
    setRecordStatus(undefined)
    setMonthKey(undefined)
    setCategory(undefined)
    setSearch(undefined)
    setPocketId(undefined)
    setRange(undefined)
    updateOrigin({ filter: current.filter })
  }, [updateOrigin])

  const handleResetFilter = useCallback(() => {
    const current = latestCriteriaRef.current
    if (
      current.filter === 'all' &&
      !current.overdueBeforeISO &&
      !current.recordStatus &&
      !current.monthKey &&
      !current.category &&
      !current.search &&
      !current.pocketId &&
      !current.range
    ) {
      return
    }
    animateNextReplaceRef.current = true
    setFilter('all')
    setOverdueBeforeISO(undefined)
    setRecordStatus(undefined)
    setMonthKey(undefined)
    setCategory(undefined)
    setSearch(undefined)
    setPocketId(undefined)
    setRange(undefined)
    updateOrigin({ filter: 'all' })
  }, [updateOrigin])

  const projected = fullYearProjection.timelineEvents
  const allEvents = useMemo(
    () => timelineHistory(state, projected, today),
    [state, projected, today],
  )

  const resolvePocketName = useCallback(
    (id: PocketId) => pocketDisplayLabelById(state, id),
    [state],
  )

  const [buildCache] = useState(() => createTimelineBuildCache())
  const balances = useMemo(() => recordedBalances(state), [state])

  const filteredItems = useMemo(() => {
    return buildTimelineItems(allEvents, {
      recordedBalances: balances,
      criteria: filterCriteria,
      selectedFilterLabel,
      activeFilterSummary,
      scheme,
      cache: buildCache,
      resolvePocketName,
    })
  }, [
    allEvents,
    balances,
    activeFilterSummary,
    buildCache,
    filterCriteria,
    resolvePocketName,
    scheme,
    selectedFilterLabel,
  ])

  // Slice the already filtered rows so a later debt installment never becomes payable
  // just because the first installment falls outside the selected month.
  const activeMonths = useMemo(() => activityMonths(filteredItems), [filteredItems])
  const [chosenMonth, setChosenMonth] = useState<string>()
  // Sidebar opens also carry a linkId. Only criteria require the full result set.
  const linked = Boolean(
    (initialFilter && initialFilter !== 'all') ||
      initialCategory ||
      initialSearch ||
      initialPocketId ||
      initialMonthKey ||
      initialRange ||
      initialRecordStatus ||
      initialOverdueBeforeISO,
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: a repeated link restores the full result set
  useEffect(() => {
    setChosenMonth(undefined)
  }, [initialLinkId])
  const mode = !chosenMonth && (linked || onSelectEvent) ? 'all' : 'month'
  const previousYear = addDaysISO(today, -365)
  const minDate =
    allEvents[0] && allEvents[0].dateISO < previousYear ? allEvents[0].dateISO : previousYear
  const maxDate = fullYearProjection.points.at(-1)?.dateISO ?? projected.at(-1)?.dateISO ?? today
  const minMonth = minDate.slice(0, 7)
  const maxMonth = maxDate.slice(0, 7)
  const currentMonth = today.slice(0, 7)
  const focusMonth =
    chosenMonth ?? (mode === 'all' ? activeMonths.values().next().value : undefined) ?? currentMonth
  const selected = focusMonth < minMonth || focusMonth > maxMonth ? currentMonth : focusMonth
  const calendar = useMemo<TimelineCalendarProps>(
    () => ({
      mode,
      selected,
      activeMonths,
      minMonth,
      maxMonth,
      currentMonth,
      onSelect: setChosenMonth,
    }),
    [mode, selected, activeMonths, currentMonth, minMonth, maxMonth],
  )
  const listItems = useMemo(
    () => calendarItems(filteredItems, mode, selected, today),
    [filteredItems, mode, selected, today],
  )
  const monthSummary = useMemo(() => {
    if (mode === 'all') return
    const header = filteredItems.find(
      (item) => item.type === 'monthHeader' && item.data.monthKey === selected,
    )
    return header?.type === 'monthHeader' ? header.data : undefined
  }, [mode, filteredItems, selected])

  const months = useMemo(
    () =>
      layout.supportsTwoPanes && !onSelectEvent
        ? filteredItems.filter((item) => item.type === 'monthHeader')
        : [],
    [layout.supportsTwoPanes, filteredItems, onSelectEvent],
  )
  const bottom = getFloatingBottomContentOffset(insets.bottom, layout.adaptive)
  const filtersTop = layout.adaptive ? 0 : contentTopOffset

  const [dataSource] = useState(() =>
    createListDataSource<ScreenListTypes>({
      isContentEqualByType: {
        filters: ({ data: a }, { data: b }) =>
          a.calendar === b.calendar &&
          a.monthSummary === b.monthSummary &&
          a.top === b.top &&
          a.scheme === b.scheme &&
          a.filter === b.filter &&
          a.summary === b.summary,
        monthHeader: (oldItem, newItem) => {
          if (oldItem.data === newItem.data) return true
          const a = oldItem.data
          const b = newItem.data
          return (
            a.monthKey === b.monthKey &&
            a.monthLabel === b.monthLabel &&
            a.eventCountLabel === b.eventCountLabel &&
            a.formattedNet === b.formattedNet &&
            a.netTone === b.netTone &&
            a.scheme === b.scheme
          )
        },
        dayHeader: (a, b) => a.data.label === b.data.label,
        dayRow: (a, b) => a.data === b.data,
        eventRow: (oldItem, newItem) => {
          if (oldItem.data === newItem.data) return true
          const a = oldItem.data
          const b = newItem.data
          return (
            a.eventKey === b.eventKey &&
            a.ruleId === b.ruleId &&
            a.debtId === b.debtId &&
            a.originalDateISO === b.originalDateISO &&
            a.dateISO === b.dateISO &&
            a.scheduledDateISO === b.scheduledDateISO &&
            a.source === b.source &&
            a.kind === b.kind &&
            a.title === b.title &&
            a.category === b.category &&
            a.toPocketId === b.toPocketId &&
            a.toPocketName === b.toPocketName &&
            a.amount === b.amount &&
            a.balanceAfter === b.balanceAfter &&
            a.historicalAmountUnknown === b.historicalAmountUnknown &&
            a.historicalDetailsUnknown === b.historicalDetailsUnknown &&
            a.estimatedDate === b.estimatedDate &&
            a.paid === b.paid &&
            a.skipped === b.skipped &&
            a.isException === b.isException &&
            a.partialPending === b.partialPending &&
            a.canTogglePaid === b.canTogglePaid &&
            a.scheme === b.scheme
          )
        },
        emptyFilter: (oldItem, newItem) =>
          oldItem.data === newItem.data ||
          (oldItem.data.filterLabel === newItem.data.filterLabel &&
            oldItem.data.scheme === newItem.data.scheme),
      },
    }),
  )

  useLayoutEffect(() => {
    // Consume the flag: only the replace right after a filter/status/month change
    // animates. The first publish snaps so the list does not replay its entrance.
    const animate = animateNextReplaceRef.current && hasPublishedListRef.current
    animateNextReplaceRef.current = false
    hasPublishedListRef.current = true
    dataSource.replaceData(
      [
        {
          key: 'filters',
          type: 'filters',
          data: {
            filter,
            summary: activeFilterSummary,
            scheme,
            top: filtersTop,
            calendar,
            monthSummary,
          },
        },
        ...listItems,
      ],
      animate,
    )
  }, [
    dataSource,
    listItems,
    filter,
    activeFilterSummary,
    scheme,
    filtersTop,
    calendar,
    monthSummary,
  ])

  useEffect(() => {
    return () => {
      dataSource.release()
    }
  }, [dataSource])

  const emptyFilterNode = useMemo(
    () => (filterLabel: string) => (
      <View
        layout={{
          paddingHorizontal: spacing.pageMargin,
          paddingTop: spacing.xl,
        }}
      >
        <EmptyStateCard
          title={`Sin movimientos en ${filterLabel}`}
          description="No hay movimientos registrados ni proyectados que coincidan con este filtro."
          primaryAction={{
            label: 'Ver todos',
            onPress: handleResetFilter,
          }}
        />
      </View>
    ),
    [handleResetFilter, spacing.pageMargin, spacing.xl],
  )

  const renderers = useMemo<ListRenderers<ScreenListTypes>>(
    () => ({
      filters: ({ item: { data } }) => {
        const expanded = data.filter === 'pending' || data.filter === 'yield'
        const { mode, selected, currentMonth, activeMonths, onSelect } = data.calendar
        const nearby =
          mode === 'month' && !data.monthSummary
            ? nearbyActivity(activeMonths, selected)
            : undefined
        return (
          <View style={{ background: colors.canvas }}>
            <View style={{ background: layout.adaptive ? colors.canvas : colors.primaryContainer }}>
              <View
                layout={{
                  paddingHorizontal: spacing.pageMargin,
                  paddingTop: data.top,
                  paddingBottom: layout.adaptive ? 0 : spacing.lg,
                  gap: expanded || data.summary ? spacing.xs : spacing.md,
                }}
              >
                {expanded ? (
                  <Button
                    title={`${selectedFilterLabel} · Ver todos`}
                    variant="tonal"
                    onPress={() => handleSelectFilterById('all')}
                  />
                ) : (
                  <SegmentedControl
                    fullWidth
                    variant="tonal"
                    options={PRIMARY_FILTERS}
                    value={data.filter}
                    onChange={handleSelectFilterById}
                  />
                )}
                {data.summary ? (
                  <Button
                    title={`${data.summary} · Limpiar`}
                    accessibilityLabel={`Filtros activos: ${data.summary}. Limpiar filtros`}
                    variant="ghost"
                    onPress={handleClearCriteria}
                  />
                ) : null}
                <TimelineCalendar {...data.calendar} />
              </View>
              {!layout.adaptive ? (
                <View layout={{ height: mode === 'month' ? spacing.lg : radii.xl }}>
                  <View
                    layout={{ height: radii.xl * 2 }}
                    style={{ background: colors.canvas, cornerRadius: radii.xl }}
                  />
                </View>
              ) : null}
            </View>
            {mode === 'month' ? (
              <>
                <MonthHeaderRow
                  data={
                    data.monthSummary ?? {
                      monthLabel: formatMonthKeyLabel(selected),
                      scheme: data.scheme,
                    }
                  }
                  profile={activeProfile}
                  onCurrentMonth={
                    selected !== currentMonth ? () => onSelect(currentMonth) : undefined
                  }
                  showCount
                  belowCalendar={!layout.adaptive}
                />
                {!data.monthSummary ? (
                  <View layout={{ paddingHorizontal: spacing.pageMargin, paddingTop: spacing.md }}>
                    <EmptyStateCard
                      title="Sin movimientos"
                      icon={
                        <Icon
                          name="calendar"
                          resizeMode="contain"
                          layout={TILE_ICON_LAYOUT}
                          style={{ tintColor: colors.primary }}
                        />
                      }
                      description={
                        nearby
                          ? 'Los meses con un punto tienen movimientos.'
                          : 'No hay movimientos que coincidan con los filtros seleccionados.'
                      }
                      primaryAction={
                        nearby
                          ? {
                              label: `Ver ${formatMonthKeyLabel(nearby).toLowerCase()}`,
                              onPress: () => onSelect(nearby),
                            }
                          : { label: 'Limpiar filtros', onPress: handleResetFilter }
                      }
                    />
                  </View>
                ) : null}
              </>
            ) : null}
          </View>
        )
      },
      monthHeader: ({ item }) => <MonthHeaderRow data={item.data} profile={activeProfile} />,
      dayHeader: ({ item }) => (
        <View
          layout={{
            paddingHorizontal: spacing.pageMargin,
            paddingTop: spacing.lg,
            paddingBottom: spacing.xs,
          }}
          style={{ background: colors.canvas }}
        >
          <Text
            {...typography.titleMd}
            color={item.data.dateISO === today ? colors.primary : colors.onSurfaceVariant}
          >
            {item.data.label}
          </Text>
        </View>
      ),
      dayRow: ({ item }) => (
        <TimelineEventRow
          daily
          embedded={Boolean(onSelectEvent)}
          selected={selectedKey === item.data.eventKey}
          data={item.data}
          profile={activeProfile}
          onTogglePaid={handleTogglePaid}
          onOpenDetail={handleOpenDetail}
        />
      ),
      eventRow: ({ item }) => (
        <TimelineEventRow
          embedded={Boolean(onSelectEvent)}
          selected={selectedKey === item.data.eventKey}
          data={item.data}
          profile={activeProfile}
          onTogglePaid={handleTogglePaid}
          onOpenDetail={handleOpenDetail}
        />
      ),
      emptyFilter: ({ item }) => emptyFilterNode(item.data.filterLabel),
    }),
    [
      activeProfile,
      emptyFilterNode,
      layout.adaptive,
      selectedKey,
      onSelectEvent,
      handleOpenDetail,
      handleTogglePaid,
      colors,
      spacing,
      handleSelectFilterById,
      handleClearCriteria,
      handleResetFilter,
      typography,
      today,
      selectedFilterLabel,
    ],
  )
  return (
    <AdaptiveListDetail
      enabled={months.length > 0}
      detail={
        <ScrollView
          layout={{ flex: 1, marginTop: insets.top }}
          contentInsetAdjustmentBehavior="never"
          showsVerticalScrollIndicator={false}
          style={{ background: colors.canvas }}
        >
          <ScrollViewContent
            layout={{
              paddingBottom: bottom,
              paddingRight: contentInsets.right,
            }}
          >
            <View
              layout={{
                paddingHorizontal: spacing.pageMargin,
                paddingTop: layout.headerMode === 'compact' ? spacing.md : spacing.lg,
                gap: spacing.sm,
              }}
            >
              <Text {...typography.titleLg} color={colors.onSurface}>
                Resumen mensual
              </Text>
              <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
                Selecciona un movimiento para ver el detalle.
              </Text>
            </View>
            {months.map((month) => (
              <MonthHeaderRow key={month.key} data={month.data} profile={activeProfile} showCount />
            ))}
          </ScrollViewContent>
        </ScrollView>
      }
      list={
        <View layout={{ flex: 1 }} style={{ background: colors.canvas }}>
          <View ref={contentRef} layout={{ flex: 1 }}>
            {allEvents.length === 0 ? (
              <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
                <ScrollViewContent
                  layout={{
                    paddingLeft: contentInsets.left + spacing.pageMargin,
                    paddingRight:
                      (months.length > 0 && layout.supportsTwoPanes ? 0 : contentInsets.right) +
                      spacing.pageMargin,
                    paddingTop: contentTopOffset + spacing.md,
                    paddingBottom: bottom,
                    ...(layout.adaptive
                      ? { width: '100%', alignSelf: 'center', maxWidth: 560 }
                      : {}),
                  }}
                >
                  <EmptyStateCard
                    title="Sin movimientos proyectados"
                    description={
                      state.initialized || recoveryRawJson !== undefined
                        ? 'Agrega ingresos, gastos o deudas para ver tu cronograma de caja a 12 meses.'
                        : 'Agrega ingresos y pagos para ver cómo cambia tu saldo.'
                    }
                    icon={
                      <Icon
                        name="timeline"
                        resizeMode="contain"
                        layout={{ width: 22, height: 22 }}
                        style={{ tintColor: colors.primary }}
                      />
                    }
                    primaryAction={
                      !state.initialized && recoveryRawJson === undefined
                        ? {
                            label: 'Ver un ejemplo',
                            onPress: () => rootNavigation.navigate('EjemploSheet'),
                          }
                        : undefined
                    }
                  />
                </ScrollViewContent>
              </ScrollView>
            ) : (
              <List
                dataSource={dataSource}
                onScroll={header.onScroll}
                anchorItem={
                  selectedKey
                    ? {
                        type: mode === 'month' ? 'dayRow' : 'eventRow',
                        key: `event:${selectedKey}`,
                        alignment: 0.5,
                      }
                    : undefined
                }
                renderers={renderers}
                estimatedItemSize={80}
                contentPadding={{
                  top: layout.adaptive ? contentTopOffset : 0,
                  bottom,
                  right: months.length > 0 && layout.supportsTwoPanes ? 0 : contentInsets.right,
                }}
                layout={{ flex: 1 }}
              />
            )}
          </View>

          <FloatingHeader
            title="Línea temporal"
            scroll={header}
            blurSourceRef={contentRef}
            showSidebarButton={false}
            leftContent={
              onSelectEvent ? undefined : (
                <FloatingBackButton label="Volver" onPress={() => navigation.goBack()} />
              )
            }
            actions={{
              items: headerActions,
              menuAccessibilityLabel: `Filtro de la línea temporal: ${selectedFilterLabel}`,
              menuSectionLabel: 'Filtrar por',
              menuActive: filter !== 'all',
              menuActiveKey: filter,
            }}
          />
          {paymentError ? (
            <EnteringView
              key={paymentError}
              layout={{
                position: 'absolute',
                bottom: getFloatingBottomContentOffset(insets.bottom, layout.adaptive),
                left: contentInsets.left + spacing.pageMargin,
                right:
                  (months.length > 0 && layout.supportsTwoPanes ? 0 : contentInsets.right) +
                  spacing.pageMargin,
              }}
            >
              <View
                layout={{ padding: spacing.md, gap: spacing.sm }}
                style={{ background: colors.errorContainer, cornerRadius: radii.md }}
              >
                <Text color={colors.onErrorContainer} {...typography.bodyMd}>
                  {paymentError}
                </Text>
                <Button title="Cerrar" onPress={() => setPaymentError(null)} variant="secondary" />
              </View>
            </EnteringView>
          ) : null}
        </View>
      }
    />
  )
}
