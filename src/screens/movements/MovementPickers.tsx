import {
  createListDataSource,
  List,
  type ListItem,
  type ListRenderers,
  Text,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import {
  Button,
  Card,
  EnteringView,
  type FieldQuickAction,
  isValidISODateInput,
  QuickActionMenu,
  QuickActionTrigger,
  type SelectOption,
} from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { type CalendarEvent, calendarEventsForMonth } from '../../domain/calendarEvents'
import { formatSpanishDate } from '../../domain/format'
import type { MovementTemplate, MovementTemplateId } from '../../domain/movementTemplates'
import { hapticSelection } from '../../native/haptics'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../theme/tokens'
import { calendarDays, shiftCalendarMonth } from './calendarDates'
import { type CalendarSuggestion, calendarSuggestions } from './calendarSuggestions'

export function MovementDateField({
  label,
  value,
  placeholder,
  error,
  hint,
  dimmed = false,
  actions,
  open,
  onToggle,
  onCalendar,
  compactActions = false,
}: {
  label: string
  value: string
  placeholder?: string
  error?: string
  hint?: string
  dimmed?: boolean
  actions: ReadonlyArray<FieldQuickAction>
  open: boolean
  onToggle: () => void
  onCalendar: () => void
  compactActions?: boolean
}) {
  const { colors, spacing, radii, typography } = useTheme()
  const triggerRef = useRef<ViewRef | null>(null)
  const valid = isValidISODateInput(value)
  const display = valid ? formatSpanishDate(value).toLowerCase() : (placeholder ?? 'Elegir fecha')
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress: onCalendar })
  useAccessibility(
    viewRef,
    `${label}, ${display}. Abrir calendario`,
    'button',
    true,
    false,
    onCalendar,
  )
  return (
    <View layout={{ gap: spacing.xs }} style={{ opacity: dimmed ? 0.55 : 1 }}>
      <Text
        color={colors.onSurface}
        fontSize={typography.labelMd.fontSize}
        lineHeight={typography.labelMd.lineHeight}
        fontWeight={typography.labelMd.fontWeight}
      >
        {label}
      </Text>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: 48,
          paddingHorizontal: spacing.md,
          ...hairlineBorderLayout(1),
          ...(actions.length > 0 ? { gap: spacing.sm } : {}),
        }}
        style={{
          background: colors.surfaceContainerLow,
          cornerRadius: radii.md,
          ...hairlineBorderStyle(colors, error ? colors.error : colors.outlineVariant),
        }}
      >
        <View
          ref={viewRef}
          gestureRecognizers={gestureRecognizers}
          isUserInteractionEnabled
          layout={{ flex: 1, minHeight: 44, justifyContent: 'center' }}
        >
          <Text
            color={valid ? colors.onSurface : colors.onSurfaceVariant}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
            fontWeight={typography.bodyMd.fontWeight}
            numberOfLines={1}
          >
            {display}
          </Text>
        </View>
        {actions.length > 0 ? (
          <QuickActionTrigger
            actions={actions}
            open={open}
            onToggle={onToggle}
            triggerRef={triggerRef}
            inline
            accessibilityLabel={`${label}: abrir opciones rápidas`}
          />
        ) : null}
      </View>
      {actions.length > 0 ? (
        compactActions ? (
          open ? (
            <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
              {actions.map((action) => (
                <Button
                  key={action.label}
                  title={action.label}
                  size="sm"
                  variant={action.active ? 'tonal' : 'subtle'}
                  accessibilityLabel={`${action.label}${action.active ? ', seleccionado' : ''}`}
                  onPress={() => {
                    action.onPress()
                    onToggle()
                  }}
                />
              ))}
            </View>
          ) : null
        ) : (
          <QuickActionMenu
            actions={actions}
            open={open}
            anchorRef={triggerRef}
            onDismiss={onToggle}
            onSelect={(action) => {
              action.onPress()
              onToggle()
            }}
          />
        )
      ) : null}
      {error ? (
        <Text
          color={colors.error}
          fontSize={typography.bodySm.fontSize}
          fontWeight={typography.bodySm.fontWeight}
          lineHeight={typography.bodySm.lineHeight}
        >
          {error}
        </Text>
      ) : hint ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          fontWeight={typography.bodySm.fontWeight}
          lineHeight={typography.bodySm.lineHeight}
        >
          {hint}
        </Text>
      ) : null}
    </View>
  )
}

export function BackToMovement({
  onPress,
  label = 'Volver al movimiento',
}: {
  onPress: () => void
  label?: string
}) {
  const { colors } = useTheme()
  return (
    <Button
      variant="icon"
      accessibilityLabel={label}
      onPress={onPress}
      leftIcon={
        <Icon
          name="arrow"
          resizeMode="contain"
          layout={{ width: 16, height: 16 }}
          style={{ tintColor: colors.onSurface, rotate: 180 }}
        />
      }
    />
  )
}

export function MovementContextRow({
  label,
  value,
  icon,
  onPress,
  labelColor,
}: {
  label: string
  value: string
  icon: IconName
  onPress: () => void
  labelColor?: string
}) {
  const { colors, spacing, typography } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress })
  useAccessibility(viewRef, `${label}, ${value}. Abrir opciones`, 'button', true, false, onPress)
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: spacing.sm }}
    >
      <Icon
        name={icon}
        resizeMode="contain"
        layout={{ width: 18, height: 18 }}
        style={{ tintColor: colors.onSurfaceVariant }}
      />
      <Text
        color={labelColor ?? colors.onSurface}
        fontSize={typography.labelMd.fontSize}
        lineHeight={typography.labelMd.lineHeight}
        fontWeight="semibold"
      >
        {label}
      </Text>
      <View
        layout={{
          flex: 1,
          flexDirection: 'row',
          justifyContent: 'flex-end',
          alignItems: 'center',
          gap: spacing.xs,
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
          {value}
        </Text>
        <Icon
          name="arrow"
          resizeMode="contain"
          layout={{ width: 14, height: 14 }}
          style={{ tintColor: colors.onSurfaceVariant }}
        />
      </View>
    </View>
  )
}

/**
 * Column variant of MovementContextRow: label on top, value below, inside a
 * tappable low card. Used side by side (flex: 1 in a row) for the paired
 * "Medio de pago" / "Repetición" triggers of the movement form.
 */
export function MovementContextCard({
  label,
  value,
  icon,
  onPress,
}: {
  label: string
  value: string
  icon: IconName
  onPress: () => void
}) {
  const { colors, spacing, typography } = useTheme()
  return (
    <Card
      variant="low"
      padding={spacing.md}
      layout={{ flex: 1, flexDirection: 'column', minHeight: 44, gap: spacing.xxs }}
      accessibilityLabel={`${label}, ${value}. Abrir opciones`}
      onPress={onPress}
    >
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon
          name={icon}
          resizeMode="contain"
          layout={{ width: 18, height: 18 }}
          style={{ tintColor: colors.onSurfaceVariant }}
        />
        <Text
          color={colors.onSurface}
          fontSize={typography.labelMd.fontSize}
          lineHeight={typography.labelMd.lineHeight}
          fontWeight="semibold"
          numberOfLines={1}
          layout={{ flexShrink: 1 }}
        >
          {label}
        </Text>
      </View>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.labelMd.fontSize}
          lineHeight={typography.labelMd.lineHeight}
          fontWeight={typography.labelMd.fontWeight}
          numberOfLines={1}
          layout={{ flex: 1, flexShrink: 1 }}
        >
          {value}
        </Text>
        <Icon
          name="arrow"
          resizeMode="contain"
          layout={{ width: 14, height: 14 }}
          style={{ tintColor: colors.onSurfaceVariant }}
        />
      </View>
    </Card>
  )
}

function Choice({
  label,
  detail,
  selected,
  onPress,
}: {
  label: string
  detail?: string
  selected?: boolean
  onPress: () => void
}) {
  const { colors, spacing, typography } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress })
  useAccessibility(
    viewRef,
    `${label}${selected ? ', seleccionado' : ''}${detail ? `, ${detail}` : ''}`,
    'button',
    true,
    selected ?? false,
    onPress,
  )
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, gap: spacing.sm }}
    >
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.labelLg.fontSize}
          lineHeight={typography.labelLg.lineHeight}
          fontWeight="semibold"
        >
          {label}
        </Text>
        {detail ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
          >
            {detail}
          </Text>
        ) : null}
      </View>
      {selected ? (
        <Icon
          name="check"
          resizeMode="contain"
          layout={{ width: 18, height: 18 }}
          style={{ tintColor: colors.primary }}
        />
      ) : null}
    </View>
  )
}

export function FrequencyPicker<T extends string>({
  options,
  value,
  onSelect,
}: {
  options: ReadonlyArray<SelectOption<T>>
  value: T
  onSelect: (value: T) => void
}) {
  const [selected, setSelected] = useState(value)
  const { spacing } = useTheme()
  return (
    <View layout={{ gap: spacing.lg }}>
      {options.map((option) => (
        <Choice
          key={option.value}
          label={option.label}
          detail={option.detail}
          selected={selected === option.value}
          onPress={() => setSelected(option.value)}
        />
      ))}
      <Button title="Aplicar" fullWidth onPress={() => onSelect(selected)} />
    </View>
  )
}

const TEMPLATE_ICONS: Record<MovementTemplateId, IconName> = {
  salary: 'wallet',
  extra_income: 'sparkle',
  rent_income: 'receivable',
  rent: 'resumen',
  utilities: 'system',
  subscriptions: 'repeat',
  groceries: 'movements',
  health: 'check',
  education: 'edit',
}

const TEMPLATE_GROUPS = [
  { id: 'income' as const, label: 'Ingresos' },
  { id: 'expense' as const, label: 'Gastos' },
]

function TemplateRow({ template, onPress }: { template: MovementTemplate; onPress: () => void }) {
  const { colors, radii, spacing, typography } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress })
  useAccessibility(
    viewRef,
    `${template.label}. ${template.detail}. Abrir formulario`,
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
        alignItems: 'center',
        gap: spacing.md,
        minHeight: 56,
        paddingHorizontal: spacing.sm,
        paddingVertical: 8,
      }}
      style={{ cornerRadius: radii.md }}
    >
      <View
        layout={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}
        style={{ background: colors.surfaceContainer, cornerRadius: radii.full }}
      >
        <Icon
          name={TEMPLATE_ICONS[template.id]}
          resizeMode="contain"
          layout={{ width: 18, height: 18 }}
          style={{ tintColor: colors.onSurface }}
        />
      </View>
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          numberOfLines={1}
        >
          {template.label}
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={1}
        >
          {template.detail}
        </Text>
      </View>
      <Icon
        name="arrow"
        resizeMode="contain"
        layout={{ width: 14, height: 14 }}
        style={{ tintColor: colors.onSurfaceVariant }}
      />
    </View>
  )
}

/**
 * First step of the movement form: pick the contextual template. Everything
 * that the template already knows (kind, category, frequency) stops being a
 * decision inside the form.
 */
export function TemplatePicker({
  templates,
  onSelect,
  onOther,
}: {
  templates: ReadonlyArray<MovementTemplate>
  onSelect: (template: MovementTemplate) => void
  onOther: () => void
}) {
  const { colors, spacing, typography } = useTheme()
  const [showMore, setShowMore] = useState(false)
  const primary = templates.filter((template) => template.primary)
  const secondary = templates.filter((template) => !template.primary)

  const renderRow = (template: MovementTemplate) => (
    <TemplateRow key={template.id} template={template} onPress={() => onSelect(template)} />
  )

  return (
    <View layout={{ gap: spacing.lg }}>
      {TEMPLATE_GROUPS.map((group) => {
        const items = primary.filter((template) => template.group === group.id)
        if (items.length === 0) return null
        return (
          <View key={group.id} layout={{ gap: spacing.xs }}>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelSm.fontSize}
              lineHeight={typography.labelSm.lineHeight}
              fontWeight="semibold"
            >
              {group.label.toUpperCase()}
            </Text>
            <View layout={{ gap: spacing.xxs }}>{items.map(renderRow)}</View>
          </View>
        )
      })}

      {secondary.length > 0 ? (
        showMore ? (
          <EnteringView layout={{ gap: spacing.xs }}>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelSm.fontSize}
              lineHeight={typography.labelSm.lineHeight}
              fontWeight="semibold"
            >
              MÁS TIPOS
            </Text>
            <View layout={{ gap: spacing.xxs }}>{secondary.map(renderRow)}</View>
            <Button
              title="Ver menos"
              variant="ghost"
              size="sm"
              accessibilityLabel="Ocultar tipos adicionales"
              onPress={() => setShowMore(false)}
            />
          </EnteringView>
        ) : (
          <Button
            title="Más tipos"
            variant="ghost"
            size="sm"
            accessibilityLabel={`Ver ${secondary.length} tipos más`}
            onPress={() => setShowMore(true)}
          />
        )
      ) : null}

      <Button
        title="Otro movimiento"
        variant="secondary"
        fullWidth
        accessibilityLabel="Otro movimiento, formulario completo"
        onPress={onOther}
      />
    </View>
  )
}

function CalendarDay({
  date,
  selected,
  currentMonth,
  events,
  onSelect,
}: {
  date: string | null
  selected: boolean
  currentMonth: boolean
  events?: readonly CalendarEvent[]
  onSelect: (date: string) => void
}) {
  const { colors, radii, typography } = useTheme()
  const press = () => {
    if (date) onSelect(date)
  }
  const { viewRef, gestureRecognizers } = usePressFeedback({
    enabled: date !== null,
    onPress: press,
  })
  const eventNames = events?.map((event) => event.name).join(' y ')
  useAccessibility(
    viewRef,
    date
      ? `${formatSpanishDate(date)}${eventNames ? `, ${eventNames}` : ''}, ${selected ? 'seleccionado' : 'elegir fecha'}`
      : undefined,
    'button',
    date !== null,
    selected,
    press,
  )
  const hasEvent = eventNames !== undefined && eventNames.length > 0
  const eventDotColor = selected ? colors.onPrimary : currentMonth ? colors.primary : colors.outline
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled={date !== null}
      layout={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
    >
      {date ? (
        <View
          layout={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center' }}
          style={{
            cornerRadius: radii.full,
            background: selected ? colors.primary : colors.background,
          }}
        >
          <Text
            color={selected ? colors.onPrimary : currentMonth ? colors.onSurface : colors.outline}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
            fontWeight={selected ? 'semibold' : 'regular'}
          >
            {String(Number(date.slice(8, 10)))}
          </Text>
          {hasEvent ? (
            <View
              layout={{
                position: 'absolute',
                bottom: 4,
                left: 0,
                right: 0,
                alignItems: 'center',
              }}
            >
              <View
                layout={{ width: 5, height: 5 }}
                style={{ background: eventDotColor, cornerRadius: radii.full }}
              />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

type SuggestionListTypes = { chip: CalendarSuggestion }

/** Alto fijo del rail: el Button sm ya mide 44 y así el sheet no crece con la fuente. */
const SUGGESTION_RAIL_HEIGHT = 44

function CalendarSuggestionRail({
  month,
  selected,
  onSelect,
}: {
  month: string
  selected: string
  onSelect: (date: string) => void
}) {
  const { spacing } = useTheme()
  const suggestions = useMemo(() => calendarSuggestions(month), [month])
  const [dataSource] = useState(() => createListDataSource<SuggestionListTypes>())

  const items = useMemo<ListItem<SuggestionListTypes, 'chip'>[]>(
    () =>
      suggestions.map((chip) => ({
        key: chip.key,
        type: 'chip',
        height: SUGGESTION_RAIL_HEIGHT,
        data: chip,
      })),
    [suggestions],
  )

  useLayoutEffect(() => {
    dataSource.replaceData(items, false)
  }, [dataSource, items])

  const renderers = useMemo<ListRenderers<SuggestionListTypes>>(
    () => ({
      chip: ({ item }) => {
        const active = item.data.dateISO === selected
        return (
          <View
            layout={{
              paddingRight: spacing.sm,
              justifyContent: 'center',
              alignItems: 'flex-start',
            }}
          >
            <Button
              title={item.data.label}
              size="sm"
              variant={active ? 'tonal' : 'secondary'}
              accessibilityLabel={`${item.data.accessibilityLabel}, ${formatSpanishDate(item.data.dateISO)}${active ? ', seleccionado' : ''}. Elegir fecha`}
              onPress={() => onSelect(item.data.dateISO)}
            />
          </View>
        )
      },
    }),
    [onSelect, selected, spacing.sm],
  )

  return (
    <List
      horizontal
      estimatedItemSize={140}
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      dataSource={dataSource}
      renderers={renderers}
      layout={{ flex: 0, flexShrink: 0, width: '100%', height: SUGGESTION_RAIL_HEIGHT }}
    />
  )
}

export function MovementCalendar({
  value,
  today,
  onSelect,
  onMonthChange,
  showQuickDays = true,
}: {
  value: string
  today: string
  onSelect: (date: string) => void
  onMonthChange: () => void
  showQuickDays?: boolean
}) {
  const { colors, spacing, typography, radii } = useTheme()
  const [selected, setSelected] = useState(value)
  const [month, setMonth] = useState(value.slice(0, 7))
  const dates = calendarDays(month)
  const eventsByDate = useMemo(() => {
    if (!showQuickDays) return new Map<string, CalendarEvent[]>()
    const map = new Map<string, CalendarEvent[]>()
    for (const monthISO of [shiftCalendarMonth(month, -1), month, shiftCalendarMonth(month, 1)]) {
      for (const event of calendarEventsForMonth(monthISO)) {
        const current = map.get(event.dateISO)
        if (current === undefined) map.set(event.dateISO, [event])
        else current.push(event)
      }
    }
    return map
  }, [month, showQuickDays])
  const choose = (date: string) => {
    // Discrete value change: retapping the selected day stays silent.
    if (date !== selected) hapticSelection()
    setSelected(date)
    const selectedMonth = date.slice(0, 7)
    if (selectedMonth !== month) {
      setMonth(selectedMonth)
      onMonthChange()
    }
  }
  const monthLabel = formatSpanishDate(`${month}-01`, 'monthYear')
  const selectedEvents = eventsByDate.get(selected) ?? []
  return (
    <View layout={{ gap: spacing.lg }}>
      <View
        layout={{ gap: spacing.xs, padding: spacing.md }}
        style={{ background: colors.primaryContainer, cornerRadius: radii.md }}
      >
        <Text
          color={colors.onPrimaryContainer}
          fontSize={typography.labelSm.fontSize}
          lineHeight={typography.labelSm.lineHeight}
          fontWeight="semibold"
        >
          FECHA SELECCIONADA
        </Text>
        <Text
          color={colors.onPrimaryContainer}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight="semibold"
        >
          {formatSpanishDate(selected)}
        </Text>
        {selectedEvents.length > 0 ? (
          <Text
            color={colors.onPrimaryContainer}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
            numberOfLines={2}
          >
            {selectedEvents.map((event) => event.name).join(' y ')}
          </Text>
        ) : null}
      </View>
      <View
        layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
      >
        <Button
          variant="icon"
          accessibilityLabel="Mes anterior"
          onPress={() => {
            setMonth(shiftCalendarMonth(month, -1))
            onMonthChange()
          }}
          leftIcon={
            <Icon
              name="arrow"
              resizeMode="contain"
              layout={{ width: 16, height: 16 }}
              style={{ tintColor: colors.onSurface, rotate: 180 }}
            />
          }
        />
        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight="semibold"
        >
          {monthLabel}
        </Text>
        <Button
          variant="icon"
          accessibilityLabel="Mes siguiente"
          onPress={() => {
            setMonth(shiftCalendarMonth(month, 1))
            onMonthChange()
          }}
          leftIcon={
            <Icon
              name="arrow"
              resizeMode="contain"
              layout={{ width: 16, height: 16 }}
              style={{ tintColor: colors.onSurface }}
            />
          }
        />
      </View>
      <View layout={{ gap: 0 }}>
        <View layout={{ flexDirection: 'row' }}>
          {['L', 'Ma', 'X', 'J', 'V', 'S', 'D'].map((label) => (
            <View key={label} layout={{ flex: 1, alignItems: 'center', minHeight: 28 }}>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelSm.fontSize}
                lineHeight={typography.labelSm.lineHeight}
                fontWeight={typography.labelSm.fontWeight}
              >
                {label}
              </Text>
            </View>
          ))}
        </View>
        {Array.from({ length: dates.length / 7 }, (_, week) => (
          <View key={`${month}-${dates[week * 7] ?? 'inicio'}`} layout={{ flexDirection: 'row' }}>
            {dates.slice(week * 7, week * 7 + 7).map((date, index) => (
              <CalendarDay
                key={date ?? `empty-${index}`}
                date={date}
                selected={date === selected}
                currentMonth={date?.slice(0, 7) === month}
                events={date ? eventsByDate.get(date) : undefined}
                onSelect={choose}
              />
            ))}
          </View>
        ))}
      </View>
      {showQuickDays ? (
        <CalendarSuggestionRail key={month} month={month} selected={selected} onSelect={choose} />
      ) : null}
      <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
        <Button
          title="Hoy"
          variant="secondary"
          layout={{ flex: 2 }}
          onPress={() => choose(today)}
        />
        <Button title="Usar esta fecha" layout={{ flex: 3 }} onPress={() => onSelect(selected)} />
      </View>
    </View>
  )
}
