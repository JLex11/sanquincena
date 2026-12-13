import { SharedElement, useNavigation, useRoute } from 'nitro-ui-navigation'
import {
  AnimationCurve,
  createListDataSource,
  List,
  type ListRenderers,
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
  EmptyStateCard,
  FloatingHeader,
  type FloatingHeaderMenuItem,
  FloatingPill,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  QUICK_ADD_CONTENT_INSET,
  QuickAddFab,
} from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { formatSpanishDate } from '../../domain/format'
import { pocketDisplayLabelById } from '../../domain/pockets'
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
} from '../../state/financialSelectors'
import { clearMovementRegistry } from '../../state/movementRegistry'
import { useReceipts } from '../../state/ReceiptStore'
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
import type { TimelineFilterCriteria, TimelineFilterValue } from './timelineFilter'
import {
  buildTimelineItems,
  createTimelineBuildCache,
  type EventRowItemData,
  type MonthHeaderItemData,
  type TimelineListTypes,
  timelineRowText,
} from './timelineListItems'

export interface LineaTemporalScreenProps {
  navigation?: StackNavigationProp<TimelineStackParamList, 'LineaTemporalHome'>
  route?: ScreenRouteProp<TimelineStackParamList, 'LineaTemporalHome'>
}

interface FilterOption {
  id: TimelineFilterValue
  label: string
  icon: FloatingHeaderMenuItem['icon']
}

const FILTER_OPTIONS: readonly FilterOption[] = [
  { id: 'all', label: 'Todos', icon: 'timeline' },
  { id: 'income', label: 'Ingresos', icon: 'arrowUp' },
  { id: 'expense', label: 'Gastos', icon: 'receipt' },
  { id: 'pending', label: 'Pendientes', icon: 'calendar' },
  { id: 'yield', label: 'Rendimientos', icon: 'sparkle' },
]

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

const MONTH_HEADER_TITLE_COL_LAYOUT: LayoutProps = {
  flex: 1,
  gap: spacing.xxs,
}

const ROW_CARD_LAYOUT: LayoutProps = {
  flexDirection: 'row',
  alignItems: 'center',
  paddingVertical: spacing.md,
  paddingHorizontal: spacing.md,
  gap: spacing.sm,
  // Margins instead of a wrapper View: one less native view to mount per cell.
  marginHorizontal: spacing.pageMargin,
  marginBottom: spacing.sm,
}

const LEADING_SLOT_LAYOUT: LayoutProps = {
  width: 44,
  height: 44,
  alignItems: 'center',
  justifyContent: 'center',
}

const CHECK_CIRCLE_PAID_LAYOUT: LayoutProps = {
  width: 28,
  height: 28,
  alignItems: 'center',
  justifyContent: 'center',
  borderWidth: 0,
}

const CHECK_CIRCLE_UNPAID_LAYOUT: LayoutProps = {
  width: 28,
  height: 28,
  alignItems: 'center',
  justifyContent: 'center',
  ...hairlineBorderLayout(1),
}

const NON_RULE_CIRCLE_LAYOUT: LayoutProps = {
  width: 30,
  height: 30,
  alignItems: 'center',
  justifyContent: 'center',
  borderWidth: 0,
}

const CHECK_ICON_LAYOUT: LayoutProps = {
  width: 14,
  height: 14,
}

const NON_RULE_ICON_LAYOUT: LayoutProps = {
  width: 15,
  height: 15,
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
  alignItems: 'flex-end',
  gap: spacing.xxs,
}

const ROW_BADGE_LAYOUT: LayoutProps = {
  marginTop: spacing.xxs,
}

const EMPTY_RECOGNIZERS: never[] = []

interface TimelineRowStyleSet {
  cardActive: ViewStyleProps
  cardDimmed: ViewStyleProps
  checkPaid: ViewStyleProps
  checkUnpaid: ViewStyleProps
  checkIconVisible: { tintColor: string; opacity: number }
  checkIconHidden: { tintColor: string; opacity: number }
  nonRuleSkipped: ViewStyleProps
  nonRuleDebt: ViewStyleProps
  nonRulePrimary: ViewStyleProps
  nonRuleNeutral: ViewStyleProps
  iconSkipped: { tintColor: string; opacity: number }
  iconDebt: { tintColor: string; opacity: number }
  iconPrimary: { tintColor: string; opacity: number }
  iconNeutral: { tintColor: string; opacity: number }
}

function buildRowStyleSet(scheme: ResolvedColorScheme): TimelineRowStyleSet {
  const { colors } = getThemeTokens(scheme)
  return {
    cardActive: {
      background: colors.surface,
      opacity: 1,
      cornerRadius: radii.md,
    },
    cardDimmed: {
      background: colors.surfaceContainerLow,
      opacity: 0.62,
      cornerRadius: radii.md,
    },
    checkPaid: {
      background: colors.primary,
      cornerRadius: radii.full,
    },
    checkUnpaid: {
      background: colors.surface,
      cornerRadius: radii.full,
      ...hairlineBorderStyle(colors, colors.outline),
    },
    checkIconVisible: {
      tintColor: colors.onPrimary,
      opacity: 1,
    },
    checkIconHidden: {
      tintColor: colors.onPrimary,
      opacity: 0,
    },
    nonRuleSkipped: {
      background: colors.surfaceContainer,
      cornerRadius: radii.full,
    },
    nonRuleDebt: {
      background: colors.tertiaryContainer,
      cornerRadius: radii.full,
    },
    nonRulePrimary: {
      background: colors.primaryContainer,
      cornerRadius: radii.full,
    },
    nonRuleNeutral: {
      background: colors.surfaceContainer,
      cornerRadius: radii.full,
    },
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
    iconNeutral: {
      tintColor: colors.onSurfaceVariant,
      opacity: 1,
    },
  }
}

const ROW_THEME_STYLES: Record<ResolvedColorScheme, TimelineRowStyleSet> = {
  light: buildRowStyleSet('light'),
  dark: buildRowStyleSet('dark'),
}

interface MonthHeaderRowProps {
  data: MonthHeaderItemData
}

const MonthHeaderRow = memo(function MonthHeaderRow({ data }: MonthHeaderRowProps) {
  const { colors, typography, fonts } = getThemeTokens(data.scheme)

  const netColor =
    data.netTone === 'positive'
      ? colors.primary
      : data.netTone === 'negative'
        ? colors.error
        : colors.onSurfaceVariant

  return (
    <View layout={MONTH_HEADER_ROW_LAYOUT}>
      <View layout={MONTH_HEADER_TITLE_COL_LAYOUT}>
        <Text
          color={colors.onSurface}
          fontSize={typography.titleLg.fontSize}
          lineHeight={typography.titleLg.lineHeight}
          fontWeight={typography.titleLg.fontWeight}
          numberOfLines={1}
        >
          {data.monthLabel}
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={1}
        >
          {data.eventCountLabel}
        </Text>
      </View>

      <Text
        color={netColor}
        font={fonts.tabularBold}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        numberOfLines={1}
      >
        {data.formattedNet}
      </Text>
    </View>
  )
})

interface TimelineEventRowProps {
  data: EventRowItemData
  onTogglePaid: (item: EventRowItemData) => void
  onOpenDetail: (occurrenceKey: string) => void
}

const TimelineEventRow = memo(function TimelineEventRow({
  data,
  onTogglePaid,
  onOpenDetail,
}: TimelineEventRowProps) {
  const { colors, typography, fonts, motion } = getThemeTokens(data.scheme)
  const badgeTokens = getScaledThemeTokens(data.scheme, getDeviceFontScale())
  const rowStyles = ROW_THEME_STYLES[data.scheme]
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

  useAccessibility(
    toggleRef,
    text.toggleA11yLabel,
    'button',
    data.canTogglePaid,
    false,
    activateToggle,
  )
  useAccessibility(detailRef, text.detailA11yLabel, 'button', true, false, activateDetail)

  const prevIdentityRef = useRef<{
    key: string
    paid: boolean
    skipped: boolean
    dimmed: boolean
  } | null>(null)
  const animatedScaleRef = useRef(false)

  const [toggleTap] = useState(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.isEnabled = data.canTogglePaid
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
      hapticImpact('medium')
      onTogglePaidRef.current(current)
    }
    return recognizer
  })

  const [rowTap] = useState(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      onOpenDetailRef.current(dataRef.current.eventKey)
    }
    return recognizer
  })

  const toggleRecognizers = useMemo(() => [toggleTap], [toggleTap])
  const rowRecognizers = useMemo(() => [rowTap], [rowTap])

  useEffect(() => {
    return () => {
      toggleTap.dispose()
      rowTap.dispose()
    }
  }, [toggleTap, rowTap])

  const dimmed = data.paid || data.skipped
  const targetOpacity = dimmed ? 0.62 : 1

  useLayoutEffect(() => {
    if (toggleTap.isEnabled !== data.canTogglePaid) {
      toggleTap.isEnabled = data.canTogglePaid
    }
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
    toggleTap,
    data.canTogglePaid,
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
      ? colors.primary
      : text.amountTone === 'expense'
        ? colors.onSurface
        : colors.onSurfaceVariant

  const nonRuleIcon =
    data.source === 'debt' ? 'debts' : data.source === 'transfer' ? 'arrow' : 'plus'

  const nonRuleCircleStyle = data.skipped
    ? rowStyles.nonRuleSkipped
    : data.source === 'debt'
      ? rowStyles.nonRuleDebt
      : data.source === 'receivable' || data.source === 'yield'
        ? rowStyles.nonRulePrimary
        : rowStyles.nonRuleNeutral

  const nonRuleIconStyle = data.skipped
    ? rowStyles.iconSkipped
    : data.source === 'debt'
      ? rowStyles.iconDebt
      : data.source === 'receivable' || data.source === 'yield'
        ? rowStyles.iconPrimary
        : rowStyles.iconNeutral

  return (
    <SharedElement id={`event-${data.eventKey}`}>
      <View
        ref={cardRef}
        layout={ROW_CARD_LAYOUT}
        style={dimmed ? rowStyles.cardDimmed : rowStyles.cardActive}
      >
        <View
          ref={toggleRef}
          gestureRecognizers={data.canTogglePaid ? toggleRecognizers : EMPTY_RECOGNIZERS}
          isUserInteractionEnabled={data.canTogglePaid}
          layout={LEADING_SLOT_LAYOUT}
        >
          <View
            ref={checkCircleRef}
            layout={
              data.canTogglePaid
                ? data.paid
                  ? CHECK_CIRCLE_PAID_LAYOUT
                  : CHECK_CIRCLE_UNPAID_LAYOUT
                : NON_RULE_CIRCLE_LAYOUT
            }
            style={
              data.canTogglePaid
                ? data.paid
                  ? rowStyles.checkPaid
                  : rowStyles.checkUnpaid
                : nonRuleCircleStyle
            }
          >
            <Icon
              name={data.canTogglePaid ? 'check' : nonRuleIcon}
              resizeMode="contain"
              layout={data.canTogglePaid ? CHECK_ICON_LAYOUT : NON_RULE_ICON_LAYOUT}
              style={
                data.canTogglePaid
                  ? data.paid
                    ? rowStyles.checkIconVisible
                    : rowStyles.checkIconHidden
                  : nonRuleIconStyle
              }
            />
          </View>
        </View>

        <View
          ref={detailRef}
          gestureRecognizers={rowRecognizers}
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
              {text.dateAndSubtitle}
            </Text>
            {text.badgeText ? (
              <Badge
                label={text.badgeText}
                tone={text.badgeTone ?? 'neutral'}
                size="sm"
                layout={ROW_BADGE_LAYOUT}
                tokens={badgeTokens}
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
            <Text
              color={colors.onSurfaceVariant}
              font={fonts.tabularRegular}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              numberOfLines={1}
            >
              {text.formattedBalanceAfter}
            </Text>
          </View>
        </View>
      </View>
    </SharedElement>
  )
})

export function LineaTemporalScreen({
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
  const state = useFinancialState()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { recoveryRawJson } = useFinancialFlags()
  const fullYearProjection = useProjection('year')
  const { toggleOccurrencePaid, payDebtInstallment, loadSampleData } = useFinancialActions()
  const { clearAll: clearReceipts } = useReceipts()

  const initialLinkId = route.params?.linkId
  const initialFilter = route.params?.initialFilter
  const initialRecordStatus = route.params?.initialRecordStatus
  const initialMonthKey = route.params?.initialMonthKey
  const initialCategory = route.params?.initialCategory
  const initialRangeStart = route.params?.initialRange?.startISO
  const initialRangeEnd = route.params?.initialRange?.endISO

  const [filter, setFilter] = useState<TimelineFilterValue>(() => initialFilter ?? 'all')
  const [recordStatus, setRecordStatus] = useState<'paid' | 'pending' | undefined>(
    () => initialRecordStatus,
  )
  const [monthKey, setMonthKey] = useState<string | undefined>(() => initialMonthKey)
  const [category, setCategory] = useState<string | undefined>(() => initialCategory)
  const [range, setRange] = useState<{ startISO: string; endISO: string } | undefined>(() =>
    initialRangeStart && initialRangeEnd
      ? { startISO: initialRangeStart, endISO: initialRangeEnd }
      : undefined,
  )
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
  const latestCriteriaRef = useRef({ filter, recordStatus, monthKey, category, range })
  latestCriteriaRef.current = { filter, recordStatus, monthKey, category, range }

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
    const currentRange = latestCriteriaRef.current.range
    if (initialRangeStart && initialRangeEnd) {
      if (
        currentRange !== undefined &&
        currentRange.startISO === initialRangeStart &&
        currentRange.endISO === initialRangeEnd
      ) {
        return
      }
      animateNextReplaceRef.current = true
      setRange({ startISO: initialRangeStart, endISO: initialRangeEnd })
    } else {
      if (currentRange === undefined) return
      animateNextReplaceRef.current = true
      setRange(undefined)
    }
  }, [initialRangeStart, initialRangeEnd, initialLinkId])

  const filterCriteria = useMemo<TimelineFilterCriteria>(
    () => ({ filter, recordStatus, monthKey, category, range }),
    [filter, recordStatus, monthKey, category, range],
  )

  // The active filter lives in the header subtitle; this summary only covers the
  // extra criteria a deep link can add on top of it.
  const activeFilterParts = useMemo(() => {
    const parts: string[] = []
    if (recordStatus === 'paid') parts.push('Pagado')
    if (recordStatus === 'pending') parts.push('Pendiente')
    if (monthKey) parts.push(formatMonthKeyLabel(monthKey))
    if (category?.trim()) parts.push(category.trim())
    if (range) parts.push(formatDateRangeLabel(range))
    return parts
  }, [recordStatus, monthKey, category, range])

  const activeFilterSummary = activeFilterParts.join(' · ')

  const selectedFilterLabel = useMemo(
    () => FILTER_OPTIONS.find((opt) => opt.id === filter)?.label ?? 'Todos',
    [filter],
  )

  const titleMenuItems = useMemo<FloatingHeaderMenuItem[]>(
    () =>
      FILTER_OPTIONS.map((opt) => ({
        id: opt.id,
        label: opt.label,
        icon: opt.icon,
        selected: filter === opt.id,
      })),
    [filter],
  )

  const handleSelectFilterById = useCallback((id: string) => {
    const next = FILTER_OPTIONS.find((opt) => opt.id === id)
    if (!next || next.id === latestCriteriaRef.current.filter) return
    animateNextReplaceRef.current = true
    setFilter(next.id)
  }, [])

  const handleTogglePaid = useCallback(
    (item: EventRowItemData) => {
      if (!item.canTogglePaid) return
      if (item.source === 'debt' && item.debtId) {
        const result = payDebtInstallment(item.debtId, item.originalDateISO)
        if (!result.ok) hapticNotification('error')
        setPaymentError(result.ok ? null : (result.error ?? 'No se pudo registrar la cuota.'))
        return
      }
      if (!item.ruleId) return
      const origKey = `${item.ruleId}:${item.originalDateISO}`
      const event = fullYearProjection.timelineEvents.find(
        (timelineEvent) => timelineEvent.key === item.eventKey,
      )
      if (!item.paid && (item.partialPending === true || event?.remainingAmount !== undefined)) {
        navigation.navigate('MovimientoDetalle', { occurrenceKey: item.eventKey })
        return
      }
      if (
        !item.paid &&
        event &&
        state.goals?.some((goal) => goal.status === 'active' && goal.vehicleRuleId === item.ruleId)
      ) {
        rootNavigation.navigate('MarcarPagoSheet', {
          occurrenceKey: origKey,
          fallbackTitle: event.title,
          fallbackAmount: Math.abs(event.amount),
          fallbackDateISO: event.scheduledDateISO,
        })
        return
      }
      toggleOccurrencePaid(origKey, !item.paid)
    },
    [
      toggleOccurrencePaid,
      payDebtInstallment,
      fullYearProjection,
      navigation,
      state.goals,
      rootNavigation,
    ],
  )

  const handleOpenDetail = useCallback(
    (occurrenceKey: string) => {
      navigation.navigate('MovimientoDetalle', { occurrenceKey })
    },
    [navigation],
  )

  // The pill only lists the extra criteria, so «Limpiar» keeps the chosen filter.
  const handleClearCriteria = useCallback(() => {
    const current = latestCriteriaRef.current
    if (!current.recordStatus && !current.monthKey && !current.category && !current.range) return
    animateNextReplaceRef.current = true
    setRecordStatus(undefined)
    setMonthKey(undefined)
    setCategory(undefined)
    setRange(undefined)
  }, [])

  const handleResetFilter = useCallback(() => {
    const current = latestCriteriaRef.current
    if (
      current.filter === 'all' &&
      !current.recordStatus &&
      !current.monthKey &&
      !current.category &&
      !current.range
    ) {
      return
    }
    animateNextReplaceRef.current = true
    setFilter('all')
    setRecordStatus(undefined)
    setMonthKey(undefined)
    setCategory(undefined)
    setRange(undefined)
  }, [])

  const allEvents = fullYearProjection.timelineEvents

  const resolvePocketName = useCallback(
    (id: PocketId) => pocketDisplayLabelById(state, id),
    [state],
  )

  const [buildCache] = useState(() => createTimelineBuildCache())

  const listItems = useMemo(() => {
    return buildTimelineItems(allEvents, {
      criteria: filterCriteria,
      selectedFilterLabel,
      activeFilterSummary,
      scheme,
      cache: buildCache,
      resolvePocketName,
    })
  }, [
    allEvents,
    activeFilterSummary,
    buildCache,
    filterCriteria,
    resolvePocketName,
    scheme,
    selectedFilterLabel,
  ])

  const [dataSource] = useState(() =>
    createListDataSource<TimelineListTypes>({
      isContentEqualByType: {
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
            a.paid === b.paid &&
            a.skipped === b.skipped &&
            a.isException === b.isException &&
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
    dataSource.replaceData(listItems, animate)
  }, [dataSource, listItems])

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
          description="No hay ocurrencias proyectadas que coincidan con este filtro en los próximos 12 meses."
          primaryAction={{
            label: 'Ver todos',
            onPress: handleResetFilter,
          }}
        />
      </View>
    ),
    [handleResetFilter, spacing.pageMargin, spacing.xl],
  )

  const renderers = useMemo<ListRenderers<TimelineListTypes>>(
    () => ({
      monthHeader: ({ item }) => <MonthHeaderRow data={item.data} />,
      eventRow: ({ item }) => (
        <TimelineEventRow
          data={item.data}
          onTogglePaid={handleTogglePaid}
          onOpenDetail={handleOpenDetail}
        />
      ),
      emptyFilter: ({ item }) => emptyFilterNode(item.data.filterLabel),
    }),
    [emptyFilterNode, handleOpenDetail, handleTogglePaid],
  )

  const hasSecondaryRow = Boolean(activeFilterSummary) || paymentError !== null

  const contentTopOffset = getFloatingHeaderContentOffset(insets.top, hasSecondaryRow)

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      {allEvents.length === 0 ? (
        <View
          layout={{
            flex: 1,
            paddingHorizontal: spacing.pageMargin,
            paddingTop: contentTopOffset + spacing.md,
          }}
        >
          <EmptyStateCard
            title="Sin movimientos proyectados"
            description={
              state.initialized || recoveryRawJson !== undefined
                ? 'Agrega ingresos, gastos o deudas para ver tu cronograma de caja a 12 meses.'
                : 'Agrega ingresos, gastos o deudas para ver tu cronograma de caja a 12 meses, o carga datos de ejemplo.'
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
                    label: 'Cargar datos de ejemplo',
                    onPress: () => {
                      loadSampleData()
                      clearReceipts()
                      clearMovementRegistry()
                    },
                  }
                : undefined
            }
          />
        </View>
      ) : (
        <List
          dataSource={dataSource}
          renderers={renderers}
          estimatedItemSize={80}
          contentPadding={{
            top: contentTopOffset,
            bottom: getFloatingBottomContentOffset(insets.bottom) + QUICK_ADD_CONTENT_INSET,
          }}
          layout={{ flex: 1 }}
        />
      )}

      <QuickAddFab />

      <FloatingHeader
        title="Línea temporal"
        titleMenu={{
          accessibilityLabel: `Filtro de la línea temporal: ${selectedFilterLabel}`,
          sectionLabel: 'Filtrar por',
          items: titleMenuItems,
          onSelect: handleSelectFilterById,
        }}
        secondaryRow={
          hasSecondaryRow ? (
            <View layout={{ gap: spacing.xs }}>
              {activeFilterSummary ? (
                <View layout={{ flexDirection: 'row' }}>
                  <FloatingPill
                    onPress={handleClearCriteria}
                    accessibilityLabel={`Filtros activos: ${activeFilterSummary}. Limpiar filtros`}
                    layout={{ maxWidth: '100%' }}
                  >
                    <View
                      layout={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        paddingHorizontal: spacing.md,
                        gap: spacing.sm,
                        maxWidth: '100%',
                      }}
                    >
                      <Text
                        color={colors.onSurfaceVariant}
                        fontSize={typography.labelMd.fontSize}
                        lineHeight={typography.labelMd.lineHeight}
                        fontWeight={typography.labelMd.fontWeight}
                        numberOfLines={1}
                        layout={{ flexShrink: 1 }}
                      >
                        {activeFilterSummary}
                      </Text>
                      <Text
                        color={colors.primary}
                        fontSize={typography.labelMd.fontSize}
                        lineHeight={typography.labelMd.lineHeight}
                        fontWeight="semibold"
                        numberOfLines={1}
                      >
                        Limpiar
                      </Text>
                    </View>
                  </FloatingPill>
                </View>
              ) : null}
              {paymentError ? (
                <Text
                  color={colors.error}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight={typography.bodySm.fontWeight}
                >
                  {paymentError}
                </Text>
              ) : null}
            </View>
          ) : undefined
        }
      />
    </View>
  )
}
