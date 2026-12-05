import { SharedElement, useNavigation, useRoute } from 'nitro-ui-navigation'
import {
  AnimationCurve,
  createListDataSource,
  Image,
  List,
  type ListRenderers,
  TapGestureRecognizer,
  Text,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { icons } from '../../assets/icons'
import {
  Badge,
  EmptyStateCard,
  FloatingHeader,
  FloatingPill,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  QUICK_ADD_CONTENT_INSET,
  QuickAddFab,
} from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { TimelineEvent } from '../../domain/types'
import type {
  ScreenRouteProp,
  StackNavigationProp,
  TimelineStackParamList,
} from '../../navigation/types'
import { useFinancialStore } from '../../state/FinancialStore'
import { clearMovementRegistry } from '../../state/movementRegistry'
import { useReceipts } from '../../state/ReceiptStore'
import {
  getThemeTokens,
  hairlineBorderLayout,
  hairlineBorderStyle,
  type ResolvedColorScheme,
  safeBoxShadow,
  useTheme,
} from '../../theme/tokens'
import {
  matchesTimelineFilter,
  type TimelineFilterCriteria,
  type TimelineFilterValue,
} from './timelineFilter'

export interface LineaTemporalScreenProps {
  navigation?: StackNavigationProp<TimelineStackParamList, 'LineaTemporalHome'>
  route?: ScreenRouteProp<TimelineStackParamList, 'LineaTemporalHome'>
}

interface FilterOption {
  id: TimelineFilterValue
  label: string
}

const FILTER_OPTIONS: readonly FilterOption[] = [
  { id: 'all', label: 'Todos' },
  { id: 'income', label: 'Ingresos' },
  { id: 'expense', label: 'Gastos' },
  { id: 'pending', label: 'Pendientes' },
  { id: 'yield', label: 'Rendimientos' },
]

interface MonthHeaderItemData {
  monthKey: string
  monthLabel: string
  eventCountLabel: string
  formattedNet: string
  netTone: 'positive' | 'negative' | 'neutral'
  scheme: ResolvedColorScheme
}

interface EventRowItemData {
  eventKey: string
  ruleId?: string
  debtId?: string
  originalDateISO: string
  dateISO: string
  dateShort: string
  source: TimelineEvent['source']
  kind: TimelineEvent['kind']
  title: string
  subtitle: string
  dateAndSubtitle: string
  formattedAmount: string
  historicalAmountUnknown: boolean
  amountTone: 'income' | 'expense' | 'transfer'
  formattedBalanceAfter: string
  paid: boolean
  skipped: boolean
  isException: boolean
  canTogglePaid: boolean
  toggleA11yLabel?: string
  detailA11yLabel: string
  badgeText?: string
  badgeTone?: 'primary' | 'warning' | 'neutral'
  scheme: ResolvedColorScheme
}

interface EmptyFilterItemData {
  filterLabel: string
  scheme: ResolvedColorScheme
}

type TimelineListTypes = {
  monthHeader: MonthHeaderItemData
  eventRow: EventRowItemData
  emptyFilter: EmptyFilterItemData
}

function getSourceLabel(event: TimelineEvent): string {
  switch (event.source) {
    case 'yield':
      return 'Rendimiento estimado'
    case 'debt':
      return 'Cuota deuda'
    case 'receivable':
      return 'Por cobrar'
    case 'transfer':
      return event.toPocketId === 'remunerated' ? 'A bolsillo remunerado' : 'A cuenta operativa'
    default:
      return event.category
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

interface FilterChipProps {
  label: string
  selected: boolean
  onSelect: () => void
}

function FilterChip({ label, selected, onSelect }: FilterChipProps) {
  const { colors, isDark, radii, spacing, typography, motion } = useTheme()
  const viewRef = useRef<ViewRef | null>(null)
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect
  useAccessibility(
    viewRef,
    `${label}${selected ? ', seleccionado' : ''}`,
    'button',
    true,
    false,
    () => onSelectRef.current(),
  )

  const [tapGesture] = useState(() => new TapGestureRecognizer())
  const gestureRecognizers = useMemo(() => [tapGesture], [tapGesture])

  useEffect(() => {
    tapGesture.onTap = () => {
      const view = viewRef.current
      if (view) {
        view
          .animate(motion.stateChange * 0.5, AnimationCurve.EaseOut, () => {
            view.setScale(0.95, 0.95, 1)
          })
          .startAnimation()
        view
          .animateSpring(motion.stateChange, 0.82, () => {
            view.setScale(1, 1, 1)
          })
          .startAnimation(motion.stateChange * 0.45)
      }
      onSelectRef.current()
    }
  }, [tapGesture, motion.stateChange])

  useEffect(() => {
    return () => {
      tapGesture.dispose()
    }
  }, [tapGesture])

  const unselectedBg = isDark ? '#2A2A2AE8' : '#FFFFFFEB'
  const shadow = safeBoxShadow([
    {
      offsetX: 0,
      offsetY: 2,
      blurRadius: 8,
      color: isDark ? '#00000040' : '#00000010',
    },
  ])

  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        paddingHorizontal: spacing.md,
        paddingVertical: 6,
        minHeight: 38,
        justifyContent: 'center',
        alignItems: 'center',
        ...(selected ? { borderWidth: 0 } : hairlineBorderLayout(1)),
      }}
      style={{
        background: selected ? colors.primary : unselectedBg,
        cornerRadius: radii.full,
        ...(selected ? {} : hairlineBorderStyle(colors, colors.outlineVariant)),
        ...(shadow ? { boxShadow: shadow } : {}),
      }}
    >
      <Text
        color={selected ? colors.onPrimary : colors.onSurfaceVariant}
        fontSize={typography.labelMd.fontSize}
        lineHeight={typography.labelMd.lineHeight}
        fontWeight={selected ? 'semibold' : typography.labelMd.fontWeight}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  )
}

interface MonthHeaderRowProps {
  data: MonthHeaderItemData
}

const MonthHeaderRow = memo(function MonthHeaderRow({ data }: MonthHeaderRowProps) {
  const { colors, spacing, typography, fonts } = getThemeTokens(data.scheme)

  const netColor =
    data.netTone === 'positive'
      ? colors.primary
      : data.netTone === 'negative'
        ? colors.error
        : colors.onSurfaceVariant

  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: spacing.pageMargin,
        paddingTop: spacing.lg,
        paddingBottom: spacing.sm,
        gap: spacing.md,
      }}
    >
      <View layout={{ flex: 1, gap: 2 }}>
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
  const { colors, radii, spacing, typography, fonts, motion } = getThemeTokens(data.scheme)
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

  useAccessibility(toggleRef, data.toggleA11yLabel, 'button', true, false, () =>
    onTogglePaidRef.current(dataRef.current),
  )
  useAccessibility(detailRef, data.detailA11yLabel, 'button', true, false, () =>
    onOpenDetailRef.current(dataRef.current.eventKey),
  )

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
    : data.amountTone === 'income'
      ? colors.primary
      : data.amountTone === 'expense'
        ? colors.onSurface
        : colors.onSurfaceVariant

  const nonRuleIcon =
    data.source === 'debt' ? icons.debts : data.source === 'transfer' ? icons.arrow : icons.plus

  const nonRuleTint =
    data.source === 'debt'
      ? colors.tertiary
      : data.source === 'receivable' || data.source === 'yield'
        ? colors.primary
        : colors.onSurfaceVariant

  const nonRuleBg =
    data.source === 'debt'
      ? colors.tertiaryContainer
      : data.source === 'receivable' || data.source === 'yield'
        ? colors.primaryContainer
        : colors.surfaceContainer

  return (
    <View
      layout={{
        paddingHorizontal: spacing.pageMargin,
        paddingBottom: spacing.xs + 2,
      }}
    >
      <SharedElement id={`event-${data.eventKey}`}>
        <View
          ref={cardRef}
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingVertical: spacing.md,
            paddingHorizontal: spacing.md,
            gap: spacing.sm,
          }}
          style={{
            background: dimmed ? colors.surfaceContainerLow : colors.surface,
            opacity: targetOpacity,
            cornerRadius: radii.md,
          }}
        >
          {data.canTogglePaid ? (
            <View
              ref={toggleRef}
              gestureRecognizers={toggleRecognizers}
              isUserInteractionEnabled
              layout={{
                width: 44,
                height: 44,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <View
                ref={checkCircleRef}
                layout={{
                  width: 28,
                  height: 28,
                  alignItems: 'center',
                  justifyContent: 'center',
                  ...hairlineBorderLayout(data.paid ? 0 : 1),
                }}
                style={{
                  background: data.paid ? colors.primary : colors.surface,
                  cornerRadius: radii.full,
                  ...(data.paid ? {} : hairlineBorderStyle(colors, colors.outline)),
                }}
              >
                {data.paid ? (
                  <Image
                    image={icons.check}
                    resizeMode="contain"
                    layout={{ width: 14, height: 14 }}
                    style={{ tintColor: colors.onPrimary }}
                  />
                ) : null}
              </View>
            </View>
          ) : (
            <View
              layout={{
                width: 44,
                height: 44,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <View
                layout={{
                  width: 30,
                  height: 30,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                style={{
                  background: data.skipped ? colors.surfaceContainer : nonRuleBg,
                  cornerRadius: radii.full,
                }}
              >
                <Image
                  image={nonRuleIcon}
                  resizeMode="contain"
                  layout={{ width: 15, height: 15 }}
                  style={{
                    tintColor: data.skipped ? colors.onSurfaceVariant : nonRuleTint,
                  }}
                />
              </View>
            </View>
          )}

          <View
            ref={detailRef}
            gestureRecognizers={rowRecognizers}
            isUserInteractionEnabled
            layout={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: spacing.sm,
            }}
          >
            <View layout={{ flex: 1, gap: 3 }}>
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
                {data.dateAndSubtitle}
              </Text>
              {data.badgeText ? (
                <Badge
                  label={data.badgeText}
                  tone={data.badgeTone ?? 'neutral'}
                  size="sm"
                  layout={{ marginTop: 2 }}
                />
              ) : null}
            </View>

            <View layout={{ alignItems: 'flex-end', gap: 2 }}>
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
                {data.formattedAmount}
              </Text>
              <Text
                color={colors.onSurfaceVariant}
                font={fonts.tabularRegular}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                numberOfLines={1}
              >
                {data.formattedBalanceAfter}
              </Text>
            </View>
          </View>
        </View>
      </SharedElement>
    </View>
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
  const {
    state,
    recoveryRawJson,
    fullYearProjection,
    toggleOccurrencePaid,
    payDebtInstallment,
    loadSampleData,
  } = useFinancialStore()
  const { clearAll: clearReceipts } = useReceipts()

  const initialLinkId = route.params?.linkId
  const initialFilter = route.params?.initialFilter
  const initialRecordStatus = route.params?.initialRecordStatus
  const initialMonthKey = route.params?.initialMonthKey
  const initialCategory = route.params?.initialCategory
  const initialRangeStart = route.params?.initialRange?.startISO
  const initialRangeEnd = route.params?.initialRange?.endISO

  const [filter, setFilter] = useState<TimelineFilterValue>(() => initialFilter ?? 'all')
  const [filterFromRoute, setFilterFromRoute] = useState(Boolean(initialFilter))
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

  // biome-ignore lint/correctness/useExhaustiveDependencies: initialLinkId re-applies the route filter when a new link arrives
  useEffect(() => {
    setFilter(initialFilter ?? 'all')
    setFilterFromRoute(initialFilter !== undefined)
  }, [initialFilter, initialLinkId])

  // biome-ignore lint/correctness/useExhaustiveDependencies: initialLinkId re-applies the route filter when a new link arrives
  useEffect(() => {
    setRecordStatus(initialRecordStatus)
  }, [initialRecordStatus, initialLinkId])

  // biome-ignore lint/correctness/useExhaustiveDependencies: initialLinkId re-applies the route filter when a new link arrives
  useEffect(() => {
    setMonthKey(initialMonthKey)
  }, [initialMonthKey, initialLinkId])

  // biome-ignore lint/correctness/useExhaustiveDependencies: initialLinkId re-applies the route filter when a new link arrives
  useEffect(() => {
    setCategory(initialCategory)
  }, [initialCategory, initialLinkId])

  // biome-ignore lint/correctness/useExhaustiveDependencies: initialLinkId re-applies the route filter when a new link arrives
  useEffect(() => {
    if (initialRangeStart && initialRangeEnd) {
      setRange({ startISO: initialRangeStart, endISO: initialRangeEnd })
    } else {
      setRange(undefined)
    }
  }, [initialRangeStart, initialRangeEnd, initialLinkId])

  const filterCriteria = useMemo<TimelineFilterCriteria>(
    () => ({ filter, recordStatus, monthKey, category, range }),
    [filter, recordStatus, monthKey, category, range],
  )

  const activeFilterParts = useMemo(() => {
    const parts: string[] = []
    if (filter === 'yield') parts.push('Rendimientos')
    if (recordStatus === 'paid') parts.push('Pagado')
    if (recordStatus === 'pending') parts.push('Pendiente')
    if (monthKey) parts.push(formatMonthKeyLabel(monthKey))
    if (category?.trim()) parts.push(category.trim())
    if (range) parts.push(formatDateRangeLabel(range))
    return parts
  }, [filter, recordStatus, monthKey, category, range])

  const activeFilterSummary = activeFilterParts.join(' · ')

  const handleTogglePaid = useCallback(
    (item: EventRowItemData) => {
      if (!item.canTogglePaid) return
      if (item.source === 'debt' && item.debtId) {
        const result = payDebtInstallment(item.debtId, item.originalDateISO)
        setPaymentError(result.ok ? null : (result.error ?? 'No se pudo registrar la cuota.'))
        return
      }
      if (!item.ruleId) return
      const origKey = `${item.ruleId}:${item.originalDateISO}`
      toggleOccurrencePaid(origKey, !item.paid)
    },
    [toggleOccurrencePaid, payDebtInstallment],
  )

  const handleOpenDetail = useCallback(
    (occurrenceKey: string) => {
      navigation.navigate('MovimientoDetalle', { occurrenceKey })
    },
    [navigation],
  )

  const handleSelectFilter = useCallback((nextFilter: TimelineFilterValue) => {
    setFilter(nextFilter)
    setFilterFromRoute(false)
  }, [])

  const handleClearCriteria = useCallback(() => {
    setRecordStatus(undefined)
    setMonthKey(undefined)
    setCategory(undefined)
    setRange(undefined)
    if (filterFromRoute || filter === 'yield') {
      setFilter('all')
      setFilterFromRoute(false)
    }
  }, [filter, filterFromRoute])

  const handleResetFilter = useCallback(() => {
    setFilter('all')
    setFilterFromRoute(false)
    setRecordStatus(undefined)
    setMonthKey(undefined)
    setCategory(undefined)
    setRange(undefined)
  }, [])

  const allEvents = fullYearProjection.timelineEvents

  const listItems = useMemo(() => {
    if (allEvents.length === 0) {
      return []
    }

    const firstDebtDates = new Map<string, string>()
    for (const ev of allEvents) {
      if (ev.source === 'debt' && ev.debtId && !firstDebtDates.has(ev.debtId)) {
        firstDebtDates.set(ev.debtId, ev.originalDateISO)
      }
    }
    const filtered = allEvents.filter((ev) => matchesTimelineFilter(ev, filterCriteria))

    if (filtered.length === 0) {
      const selectedOption = FILTER_OPTIONS.find((opt) => opt.id === filter)?.label ?? 'Filtro'
      const emptyFilterLabel = activeFilterSummary
        ? `${selectedOption} · ${activeFilterSummary}`
        : selectedOption
      return [
        {
          key: 'empty-filter',
          type: 'emptyFilter' as const,
          data: {
            filterLabel: emptyFilterLabel,
            scheme,
          },
        },
      ]
    }

    const monthBuckets: Array<{ monthKey: string; events: TimelineEvent[] }> = []
    const bucketIndexByMonth = new Map<string, number>()

    for (const ev of filtered) {
      const monthKey = ev.dateISO.slice(0, 7)
      const existingIdx = bucketIndexByMonth.get(monthKey)
      if (existingIdx !== undefined) {
        monthBuckets[existingIdx]!.events.push(ev)
      } else {
        bucketIndexByMonth.set(monthKey, monthBuckets.length)
        monthBuckets.push({ monthKey, events: [ev] })
      }
    }

    const items: Array<
      | { key: string; type: 'monthHeader'; data: MonthHeaderItemData }
      | { key: string; type: 'eventRow'; data: EventRowItemData }
    > = []

    for (const bucket of monthBuckets) {
      let netAmount = 0
      let hasUnknownAmount = false
      for (const ev of bucket.events) {
        if (ev.kind !== 'transfer' && (!ev.skipped || ev.paid)) {
          if (ev.historicalAmountUnknown) hasUnknownAmount = true
          else netAmount += ev.amount
        }
      }

      const monthLabelRaw = formatSpanishDate(`${bucket.monthKey}-01`, 'monthYear')
      const eventCountLabel = `${bucket.events.length} ${
        bucket.events.length === 1 ? 'movimiento' : 'movimientos'
      }`

      items.push({
        key: `month:${bucket.monthKey}`,
        type: 'monthHeader',
        data: {
          monthKey: bucket.monthKey,
          monthLabel: monthLabelRaw,
          eventCountLabel,
          formattedNet: hasUnknownAmount
            ? 'Total no disponible'
            : formatCOP(netAmount, { signed: netAmount !== 0 }),
          netTone: hasUnknownAmount
            ? 'neutral'
            : netAmount > 0
              ? 'positive'
              : netAmount < 0
                ? 'negative'
                : 'neutral',
          scheme,
        },
      })

      for (const ev of bucket.events) {
        const isTransfer = ev.kind === 'transfer'
        const isDeferred = ev.scheduledDateISO !== ev.dateISO
        const formattedAmount = ev.historicalAmountUnknown
          ? 'Monto anterior\nno disponible'
          : isTransfer
            ? formatCOP(ev.amount)
            : formatCOP(ev.amount, { signed: true })

        let badgeText: string | undefined
        let badgeTone: 'primary' | 'warning' | 'neutral' | undefined
        if (ev.skipped) {
          badgeText = ev.paid ? 'Omitido · Pagado' : 'Omitido'
          badgeTone = ev.paid ? 'warning' : 'neutral'
        } else if (ev.paid) {
          badgeText = ev.historicalDetailsUnknown ? 'Pagado · Datos parciales' : 'Pagado'
          badgeTone = ev.historicalDetailsUnknown ? 'warning' : 'primary'
        } else if (ev.isException) {
          badgeText = 'Excepción'
          badgeTone = 'warning'
        }

        const dateShort = formatSpanishDate(ev.scheduledDateISO, 'short')
        const subtitle = `${isDeferred ? (ev.paid ? 'Previsto · ' : 'Vencido · ') : ''}${getSourceLabel(ev)}`
        const dateAndSubtitle = `${dateShort} · ${subtitle}`
        const formattedBalanceAfter = `${isDeferred ? 'Saldo proyectado hoy' : 'Saldo'} ${formatCOP(ev.balanceAfter)}`
        const canTogglePaid =
          (ev.source === 'rule' && (!ev.skipped || ev.paid)) ||
          (ev.source === 'debt' &&
            !!ev.debtId &&
            firstDebtDates.get(ev.debtId) === ev.originalDateISO)

        items.push({
          key: `event:${ev.key}`,
          type: 'eventRow',
          data: {
            eventKey: ev.key,
            ruleId: ev.ruleId,
            debtId: ev.debtId,
            originalDateISO: ev.originalDateISO,
            dateISO: ev.dateISO,
            dateShort,
            source: ev.source,
            kind: ev.kind,
            title: ev.title,
            subtitle,
            dateAndSubtitle,
            formattedAmount,
            historicalAmountUnknown: Boolean(ev.historicalAmountUnknown),
            amountTone: isTransfer ? 'transfer' : ev.kind,
            formattedBalanceAfter,
            paid: ev.paid,
            skipped: ev.skipped,
            isException: ev.isException,
            canTogglePaid,
            toggleA11yLabel: canTogglePaid
              ? `${ev.paid ? 'Marcar como pendiente' : 'Marcar como pagado'}: ${ev.title}, ${dateShort}`
              : undefined,
            detailA11yLabel: `Ver detalle: ${ev.title}, ${dateShort}, ${formattedAmount}, ${formattedBalanceAfter}${badgeText ? `, ${badgeText}` : ''}`,
            badgeText,
            badgeTone,
            scheme,
          },
        })
      }
    }

    return items
  }, [allEvents, filter, filterCriteria, activeFilterSummary, scheme])

  const [dataSource] = useState(() =>
    createListDataSource<TimelineListTypes>({
      isContentEqualByType: {
        monthHeader: (oldItem, newItem) => {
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
          const a = oldItem.data
          const b = newItem.data
          return (
            a.eventKey === b.eventKey &&
            a.ruleId === b.ruleId &&
            a.debtId === b.debtId &&
            a.originalDateISO === b.originalDateISO &&
            a.dateISO === b.dateISO &&
            a.title === b.title &&
            a.subtitle === b.subtitle &&
            a.formattedAmount === b.formattedAmount &&
            a.historicalAmountUnknown === b.historicalAmountUnknown &&
            a.amountTone === b.amountTone &&
            a.formattedBalanceAfter === b.formattedBalanceAfter &&
            a.paid === b.paid &&
            a.skipped === b.skipped &&
            a.isException === b.isException &&
            a.canTogglePaid === b.canTogglePaid &&
            a.badgeText === b.badgeText &&
            a.badgeTone === b.badgeTone &&
            a.scheme === b.scheme
          )
        },
        emptyFilter: (oldItem, newItem) =>
          oldItem.data.filterLabel === newItem.data.filterLabel &&
          oldItem.data.scheme === newItem.data.scheme,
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

  const contentTopOffset =
    getFloatingHeaderContentOffset(insets.top, true) + (activeFilterSummary ? 42 : 0)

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
              <Image
                image={icons.timeline}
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
        subtitle="12 meses"
        secondaryRow={
          <View layout={{ gap: spacing.xs }}>
            <View
              layout={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                gap: spacing.sm,
              }}
            >
              {FILTER_OPTIONS.map((opt) => (
                <FilterChip
                  key={opt.id}
                  label={opt.label}
                  selected={filter === opt.id}
                  onSelect={() => handleSelectFilter(opt.id)}
                />
              ))}
            </View>
            {activeFilterSummary ? (
              <View layout={{ flexDirection: 'row' }}>
                <FloatingPill
                  onPress={handleClearCriteria}
                  accessibilityLabel={`Filtros activos: ${activeFilterSummary}. Limpiar filtros`}
                  layout={{ height: 38, maxWidth: '100%' }}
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
              <Text color={colors.error} fontSize={typography.bodySm.fontSize}>
                {paymentError}
              </Text>
            ) : null}
          </View>
        }
      />
    </View>
  )
}
