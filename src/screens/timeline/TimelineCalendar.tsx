import {
  createListDataSource,
  List,
  type ListRenderers,
  PanGestureRecognizer,
  TapGestureRecognizer,
  Text,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { Button } from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { addDaysISO, daysBetweenISO, formatSpanishDate } from '../../domain/format'
import { hapticSelection } from '../../native/haptics'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../theme/tokens'
import { calendarDays, shiftCalendarMonth } from '../movements/calendarDates'
import { type TimelineCalendarProps, weekDates } from './timelineCalendarModel'

const weekdays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']

function CalendarDay({
  date,
  label,
  selected,
  today,
  active,
  enabled,
  onSelect,
}: {
  date: string
  label?: string
  selected: boolean
  today: boolean
  active: boolean
  enabled: boolean
  onSelect: (date: string, cell: ViewRef | null) => void
}) {
  const { colors, radii, spacing, typography } = useTheme()
  const viewRef = useRef<ViewRef | null>(null)
  const press = () => {
    if (enabled) onSelect(date, viewRef.current)
  }
  const pressRef = useRef(press)
  pressRef.current = press
  // Commit only a tap, never the end of a scroll.
  const [taps] = useState(() => {
    const tap = new TapGestureRecognizer()
    tap.onTap = () => pressRef.current()
    return [tap]
  })
  useEffect(() => () => taps[0]?.dispose(), [taps])
  useAccessibility(
    viewRef,
    [
      today ? 'Hoy' : '',
      formatSpanishDate(date),
      selected ? 'seleccionado' : '',
      active ? 'con movimientos' : 'sin movimientos',
    ]
      .filter(Boolean)
      .join(', '),
    'button',
    enabled,
    selected,
    press,
  )
  const outline = today && !selected
  return (
    <View
      ref={viewRef}
      gestureRecognizers={taps}
      isUserInteractionEnabled={enabled}
      layout={{
        flex: 1,
        minHeight: label ? 78 : 44,
        alignItems: 'center',
        justifyContent: 'center',
        gap: label ? spacing.xs : spacing.xxs,
      }}
      style={{ opacity: enabled ? 1 : 0.4 }}
    >
      <View
        isUserInteractionEnabled={false}
        layout={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: spacing.xxs,
          right: spacing.xxs,
          ...(outline ? hairlineBorderLayout() : {}),
        }}
        style={{
          cornerRadius: radii.xl,
          ...(selected ? { background: colors.primary } : {}),
          ...(outline ? hairlineBorderStyle(colors, colors.primary) : {}),
        }}
      />
      {label ? (
        <Text
          {...typography.labelMd}
          numberOfLines={1}
          color={selected ? colors.onPrimary : colors.onPrimaryContainer}
        >
          {label}
        </Text>
      ) : null}
      <Text
        {...(label ? typography.headlineMd : typography.titleMd)}
        color={selected ? colors.onPrimary : today ? colors.primary : colors.onSurface}
      >
        {String(Number(date.slice(8)))}
      </Text>
      <View
        layout={{ width: 5, height: 5 }}
        style={{
          cornerRadius: radii.full,
          background: selected ? colors.onPrimary : colors.primary,
          opacity: active ? 1 : 0,
        }}
      />
    </View>
  )
}

type StripRows = { day: { active: boolean; selected: boolean } }
type StripAnchor = { type: 'day'; key: string; alignment: number }

function useStripAnchor(date: string) {
  const { motion } = useTheme()
  const viewport = useRef<ViewRef | null>(null)
  const frame = useRef<number | null>(null)
  const [anchor, setAnchor] = useState<StripAnchor | undefined>({
    type: 'day',
    key: date,
    alignment: 0.5,
  })
  const cancel = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    frame.current = null
  }, [])
  const center = useCallback(
    (key: string, cell?: ViewRef | null) => {
      cancel()
      const strip = viewport.current?.getFrameInWindow()
      const day = cell?.getFrameInWindow()
      if (
        !strip ||
        !day ||
        strip.width <= day.width ||
        !day.width ||
        Math.abs(day.x + day.width / 2 - strip.x - strip.width / 2) < 0.5
      ) {
        setAnchor({ type: 'day', key, alignment: 0.5 })
        return
      }
      // Alignment is relative to the space left after subtracting the cell width.
      // For a clipped cell use its fully visible neighbor until the final frame.
      const span = strip.width - day.width
      const x = day.x - strip.x
      const neighbor = x < 0 ? 1 : x > span ? -1 : 0
      const movingKey = neighbor ? addDaysISO(key, neighbor) : key
      const start = Date.now()
      const duration = Math.max(1, motion.selectionSlide * 1000)
      const tick = () => {
        const progress = Math.min(1, Math.max(0, (Date.now() - start) / duration))
        if (progress === 1) {
          frame.current = null
          setAnchor({ type: 'day', key, alignment: 0.5 })
          return
        }
        const position = span / 2 + (x - span / 2) * (1 - progress) ** 3
        const alignment = Math.max(0, Math.min(1, (position + neighbor * day.width) / span))
        setAnchor({ type: 'day', key: movingKey, alignment })
        frame.current = requestAnimationFrame(tick)
      }
      tick()
    },
    [cancel, motion.selectionSlide],
  )
  const [gestures] = useState(() => {
    const pan = new PanGestureRecognizer()
    pan.gestureRecognizerShouldBegin = () => {
      cancel()
      setAnchor(undefined)
      // The native horizontal list owns the drag.
      return false
    }
    return [pan]
  })
  useEffect(
    () => () => {
      cancel()
      gestures[0]?.dispose()
    },
    [cancel, gestures],
  )
  return { viewport, anchor, center, gestures, cancel }
}

export function TimelineCalendar({
  today,
  selected,
  mode,
  minDate,
  maxDate,
  activeDates,
  onSelect,
}: TimelineCalendarProps) {
  const { colors, spacing, typography } = useTheme()
  const [expandedMonth, setExpandedMonth] = useState<string | null>(null)
  const expanded = expandedMonth !== null
  const { contentWidth } = useAdaptiveLayout()
  const width = Math.max(44, Math.min(56, Math.floor((contentWidth - 2 * spacing.pageMargin) / 7)))
  const { dates, firstWeekday } = useMemo(() => {
    // Three empty slots at either end let even the boundary dates reach the center.
    const start = addDaysISO(minDate, -3)
    return {
      dates: Array.from({ length: daysBetweenISO(start, maxDate) + 4 }, (_, i) =>
        addDaysISO(start, i),
      ),
      firstWeekday: weekDates(start).indexOf(start),
    }
  }, [minDate, maxDate])
  const [source] = useState(() =>
    createListDataSource<StripRows>({
      isContentEqualByType: {
        day: (a, b) => a.data.active === b.data.active && a.data.selected === b.data.selected,
      },
    }),
  )
  useEffect(() => () => source.release(), [source])
  useLayoutEffect(() => {
    source.replaceData(
      dates.map((date) => ({
        type: 'day' as const,
        key: date,
        width,
        data: { active: activeDates.has(date), selected: mode === 'day' && date === selected },
      })),
      false,
    )
  }, [dates, width, source, mode, selected, activeDates])
  const lastStart = Math.max(0, dates.length - 7)
  const selectedIndex = dates.indexOf(selected)
  const selectionStart = Math.min(lastStart, Math.max(0, selectedIndex - 3))
  const [first, setFirst] = useState(selectionStart)
  const { viewport, anchor, center, gestures, cancel } = useStripAnchor(selected)
  const moveTo = (index: number) => {
    setFirst(index)
    center(dates[index + 3]!)
  }
  const tapped = useRef<string | null>(null)
  const renderers = useMemo<ListRenderers<StripRows>>(
    () => ({
      day: ({ item, index }) =>
        item.key < minDate || item.key > maxDate ? (
          <View layout={{ flex: 1 }} />
        ) : (
          <CalendarDay
            date={item.key}
            label={weekdays[(firstWeekday + index) % 7]}
            enabled
            active={item.data.active}
            selected={item.data.selected}
            today={item.key === today}
            onSelect={(date, cell) => {
              if (!item.data.selected) hapticSelection()
              center(date, cell)
              tapped.current = date
              onSelect(date)
            }}
          />
        ),
    }),
    [minDate, maxDate, today, onSelect, center, firstWeekday],
  )
  // External selections jump directly. A tap already started its own animation.
  useLayoutEffect(() => {
    if (tapped.current !== selected) {
      setExpandedMonth(null)
      setFirst(selectionStart)
      center(selected)
    }
    tapped.current = null
  }, [selected, selectionStart, center])
  const selectedVisible = selectedIndex >= first && selectedIndex < first + 7
  const month =
    expandedMonth ?? (selectedVisible ? selected : (dates[first + 3] ?? selected)).slice(0, 7)
  const canBack = expanded ? month > minDate.slice(0, 7) : first > 0
  const canForward = expanded ? month < maxDate.slice(0, 7) : first < lastStart
  const choose = (date: string) => {
    setExpandedMonth(null)
    moveTo(Math.min(lastStart, Math.max(0, dates.indexOf(date) - 3)))
    if (date !== selected || mode !== 'day') hapticSelection()
    onSelect(date)
  }
  const step = (direction: 1 | -1) => {
    if (direction === 1 ? !canForward : !canBack) return
    if (expanded) {
      setExpandedMonth(shiftCalendarMonth(month, direction))
      return
    }
    moveTo(Math.min(lastStart, Math.max(0, first + direction * 7)))
  }

  const monthLabel = formatSpanishDate(`${month}-01`, 'monthYear')
  const days = expanded ? calendarDays(month) : []
  const arrow = (rotate: number) => (
    <Icon
      name="arrow"
      resizeMode="contain"
      layout={{ width: 16, height: 16 }}
      style={{ tintColor: colors.onPrimaryContainer, rotate }}
    />
  )
  return (
    <View layout={{ gap: spacing.sm }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
        <Button
          variant="ghost"
          accessibilityLabel={monthLabel + (expanded ? ', cerrar calendario' : ', elegir fecha')}
          layout={{ flex: 1, justifyContent: 'flex-start', paddingHorizontal: 0 }}
          onPress={() => {
            cancel()
            if (expanded) moveTo(first)
            setExpandedMonth(expanded ? null : month)
          }}
          leftIcon={
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: spacing.xs,
                flexShrink: 1,
              }}
            >
              <Text
                {...typography.titleLg}
                numberOfLines={1}
                layout={{ flexShrink: 1 }}
                color={colors.onSurface}
              >
                {monthLabel}
              </Text>
              {arrow(expanded ? -90 : 90)}
            </View>
          }
        />
        <Button
          variant="ghost"
          layout={{ width: 44, paddingHorizontal: 0 }}
          accessibilityLabel={expanded ? 'Mes anterior' : 'Semana anterior'}
          leftIcon={arrow(180)}
          disabled={!canBack}
          onPress={() => step(-1)}
        />
        <Button
          variant="ghost"
          title="Hoy"
          layout={{ minWidth: 44, paddingHorizontal: spacing.xs }}
          disabled={today < minDate || today > maxDate}
          onPress={() => choose(today)}
        />
        <Button
          variant="ghost"
          layout={{ width: 44, paddingHorizontal: 0 }}
          accessibilityLabel={expanded ? 'Mes siguiente' : 'Semana siguiente'}
          leftIcon={arrow(0)}
          disabled={!canForward}
          onPress={() => step(1)}
        />
      </View>
      {!expanded ? (
        <View
          ref={viewport}
          layout={{ width: '100%', maxWidth: width * 7, alignSelf: 'center' }}
          gestureRecognizers={gestures}
          isUserInteractionEnabled
        >
          <List
            horizontal
            layout={{ height: 78, flex: 0 }}
            showsHorizontalScrollIndicator={false}
            dataSource={source}
            renderers={renderers}
            estimatedItemSize={width}
            anchorItem={anchor}
            onScroll={(event) => {
              const index = Math.min(
                lastStart,
                Math.max(0, Math.round(event.contentOffset.x / width)),
              )
              if (index !== first) {
                setFirst(index)
              }
            }}
          />
        </View>
      ) : (
        <View>
          <View layout={{ flexDirection: 'row' }}>
            {weekdays.map((label) => (
              <Text
                key={label}
                {...typography.labelMd}
                layout={{ flex: 1 }}
                textAlign="center"
                color={colors.onPrimaryContainer}
              >
                {label}
              </Text>
            ))}
          </View>
          {Array.from({ length: days.length / 7 }, (_, row) => (
            <View key={days[row * 7] ?? 'first'} layout={{ flexDirection: 'row' }}>
              {days
                .slice(row * 7, row * 7 + 7)
                .map((date, column) =>
                  date?.startsWith(month) ? (
                    <CalendarDay
                      key={date}
                      date={date}
                      enabled={date >= minDate && date <= maxDate}
                      active={activeDates.has(date)}
                      selected={mode === 'day' && selected === date}
                      today={today === date}
                      onSelect={choose}
                    />
                  ) : (
                    <View key={weekdays[column]} layout={{ flex: 1 }} />
                  ),
                )}
            </View>
          ))}
        </View>
      )}
    </View>
  )
}
