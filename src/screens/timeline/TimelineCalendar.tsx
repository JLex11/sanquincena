import {
  createListDataSource,
  List,
  type ListRenderers,
  TapGestureRecognizer,
  Text,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { formatSpanishDate } from '../../domain/format'
import { hapticSelection } from '../../native/haptics'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../theme/tokens'
import { monthAnchor, monthKeys, type TimelineCalendarProps } from './timelineCalendarModel'

type MonthData = {
  month: string
  current: boolean
  selected: boolean
  showPill: boolean
  active: boolean
}

function MonthPill({ inset, offset = 0 }: { inset: number; offset?: number }) {
  const { colors, radii, isDark } = useTheme()
  return (
    <View
      isUserInteractionEnabled={false}
      layout={{
        position: 'absolute',
        top: 0,
        bottom: 0,
        left: inset + offset,
        right: inset - offset,
      }}
      style={{
        cornerRadius: radii.full,
        background: isDark ? colors.surface : colors.secondaryContainer,
      }}
    />
  )
}

function MonthCell({
  data,
  cells,
  onPress,
}: {
  data: MonthData
  cells: Map<ViewRef, string>
  onPress: () => void
}) {
  const { colors, radii, spacing, typography } = useTheme()
  const { month, current, selected, active } = data
  const ref = useRef<ViewRef | null>(null)
  useLayoutEffect(() => {
    const cell = ref.current
    if (!cell) return
    cells.set(cell, month)
    return () => {
      cells.delete(cell)
    }
  }, [cells, month])
  const press = useRef(onPress)
  press.current = onPress
  const [taps] = useState(() => {
    const tap = new TapGestureRecognizer()
    tap.onTap = () => press.current()
    return [tap]
  })
  useEffect(() => () => taps[0]?.dispose(), [taps])
  const name = formatSpanishDate(`${month}-01`, 'monthYear')
  useAccessibility(
    ref,
    [
      name,
      current ? 'mes actual' : '',
      selected ? 'seleccionado' : '',
      active ? 'con movimientos' : 'sin movimientos',
    ]
      .filter(Boolean)
      .join(', '),
    'button',
    true,
    selected,
    onPress,
  )
  const outline = current && !selected
  return (
    <View
      ref={ref}
      gestureRecognizers={taps}
      isUserInteractionEnabled
      layout={{
        flex: 1,
        marginHorizontal: spacing.xs,
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.xxs,
        ...(outline ? hairlineBorderLayout() : {}),
      }}
      style={{
        cornerRadius: radii.full,
        ...(outline ? hairlineBorderStyle(colors, colors.primary) : {}),
      }}
    >
      {data.showPill ? <MonthPill inset={spacing.xxs} /> : null}
      <Text
        {...typography.titleLg}
        numberOfLines={1}
        color={selected ? colors.primary : colors.onSurface}
      >
        {name.slice(0, 3)}
      </Text>
      <Text
        {...typography.labelMd}
        numberOfLines={1}
        color={selected ? colors.primary : colors.onPrimaryContainer}
      >
        {month.slice(0, 4)}
      </Text>
      <View
        layout={{ width: selected ? spacing.lg : 5, height: 5, marginTop: spacing.xxs }}
        style={{
          cornerRadius: radii.full,
          background: colors.primary,
          opacity: active ? 1 : 0,
        }}
      />
    </View>
  )
}

type StripRows = { month: MonthData; spacer: null }

export function TimelineCalendar({
  currentMonth,
  selected,
  mode,
  minMonth,
  maxMonth,
  activeMonths,
  onSelect,
}: TimelineCalendarProps) {
  const { spacing, motion, reducedMotion } = useTheme()
  const { contentWidth } = useAdaptiveLayout()
  const strip = useRef<ViewRef | null>(null)
  const [cells] = useState(() => new Map<ViewRef, string>())
  const estimatedWidth = contentWidth - 2 * spacing.pageMargin
  const [viewport, setViewport] = useState(estimatedWidth)
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => {
      const measured = strip.current?.getFrame().width
      setViewport(measured || estimatedWidth)
    })
    return () => cancelAnimationFrame(frame)
  }, [estimatedWidth])
  const width = Math.max(58, Math.min(84, Math.floor(viewport / 5)))
  const edge = Math.max(1, (viewport - width) / 2)
  const months = useMemo(() => monthKeys(minMonth, maxMonth), [minMonth, maxMonth])
  const [pill, setPill] = useState<{ key: string; offset?: number }>({ key: selected })
  const moving = pill.offset !== undefined
  const liveOffset = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    liveOffset.current = pill.offset
  }, [pill.offset])
  const [source] = useState(() =>
    createListDataSource<StripRows>({
      isContentEqualByType: {
        month: ({ data: a }, { data: b }) =>
          a.current === b.current &&
          a.active === b.active &&
          a.selected === b.selected &&
          a.showPill === b.showPill,
      },
    }),
  )
  useEffect(() => () => source.release(), [source])
  useLayoutEffect(() => {
    // Let the shortcut choose the pill position before rebinding the selected cell.
    if (pill.key !== selected) return
    source.replaceData(
      [
        { type: 'spacer', key: 'start', width: edge, data: null },
        ...months.map((month) => ({
          type: 'month' as const,
          key: month,
          width,
          data: {
            month,
            current: month === currentMonth,
            active: activeMonths.has(month),
            selected: mode === 'month' && month === selected,
            showPill: !moving && mode === 'month' && month === selected,
          },
        })),
        { type: 'spacer', key: 'end', width: edge, data: null },
      ],
      false,
    )
  }, [source, months, edge, activeMonths, currentMonth, mode, selected, width, pill.key, moving])
  const [anchor, setAnchor] = useState({ key: selected, alignment: 0.5 })
  const frame = useRef<number | null>(null)
  const stop = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    frame.current = null
  }, [])
  useLayoutEffect(() => stop, [stop])
  const lastSelection = useRef(selected)
  const center = useCallback(
    (key: string) => {
      stop()
      const bounds = strip.current?.getFrameInWindow()
      const destination = months.indexOf(key)
      let from = destination
      // A free swipe can leave both the selected and current months off-screen.
      if (bounds) {
        for (const [cell, month] of cells) {
          const item = cell.getFrameInWindow()
          const offset = item.x + item.width / 2 - bounds.x - bounds.width / 2
          if (Math.abs(offset) > width || Math.abs(item.y - bounds.y) > 1) continue
          from = months.indexOf(month) - offset / width
          break
        }
      }
      // The strip and pill share a clock. In viewport coordinates the pill
      // travels from the previous selection (or an interrupted move) to center.
      const limit = edge + width
      const previous = months.indexOf(lastSelection.current)
      const offset =
        liveOffset.current ?? Math.max(-limit, Math.min(limit, (previous - from) * width))
      if (
        (Math.abs(destination - from) * width < 1 && Math.abs(offset) < 1) ||
        reducedMotion ||
        motion.surfaceEnter <= 0
      ) {
        setPill({ key })
        setAnchor({ key, alignment: 0.5 })
        return
      }
      setPill({ key, offset })
      // Rendering the new month's movements can delay the first frame.
      let start: number | undefined
      const step = () => {
        const now = Date.now()
        start ??= now
        const t = Math.max(0, Math.min(1, (now - start) / (motion.surfaceEnter * 1000)))
        const progress = t * t * (3 - 2 * t)
        const position = from + (destination - from) * progress
        setAnchor(monthAnchor(months, position, width, edge))
        setPill(t < 1 ? { key, offset: offset * (1 - progress) } : { key })
        frame.current = t < 1 ? requestAnimationFrame(step) : null
      }
      frame.current = requestAnimationFrame(step)
    },
    [stop, cells, months, edge, width, motion.surfaceEnter, reducedMotion],
  )
  const renderers = useMemo<ListRenderers<StripRows>>(
    () => ({
      spacer: () => <View />,
      month: ({ item }) => (
        <MonthCell
          data={item.data}
          cells={cells}
          onPress={() => {
            if (!item.data.selected) hapticSelection()
            center(item.key)
            lastSelection.current = item.key
            onSelect(item.key)
          }}
        />
      ),
    }),
    [onSelect, center, cells],
  )
  useLayoutEffect(() => {
    if (lastSelection.current !== selected) {
      if (selected === currentMonth) center(selected)
      else {
        stop()
        setPill({ key: selected })
        setAnchor({ key: selected, alignment: 0.5 })
      }
      lastSelection.current = selected
    }
  }, [selected, currentMonth, center, stop])
  return (
    <View ref={strip} layout={{ overflow: 'hidden' }}>
      {mode === 'month' && moving ? (
        <MonthPill inset={edge + spacing.xs + spacing.xxs} offset={pill.offset} />
      ) : null}
      <List
        horizontal
        dataSource={source}
        renderers={renderers}
        estimatedItemSize={width}
        layout={{ height: 72, flex: 0 }}
        showsHorizontalScrollIndicator={false}
        anchorItem={{ type: 'month', ...anchor }}
      />
    </View>
  )
}
