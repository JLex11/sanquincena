import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { Fragment, memo, useCallback, useRef, useState } from 'react'
import { Icon } from '../../../../assets/icons'
import { Badge, Button } from '../../../../components/ui'
import { IconTile, movementIcon } from '../../../../components/ui/TabSurface'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../../components/ui/usePressFeedback'
import type { AnswerEvent, AnswerFilter, ChatAnswer } from '../../../../domain/chat/query/types'
import { formatCOP, formatSpanishDate } from '../../../../domain/format'
import type { LayoutProps } from '../../../../theme/tokens'
import { useTheme } from '../../../../theme/tokens'
import { ExpandableRows } from '../ExpandableRows'
import { eventsQuickChips } from './answerChips'
import {
  canMarkEventPaid,
  EVENT_PREVIEW_COUNT,
  eventAmountLabel,
  eventDateLabel,
  eventFilter,
  eventScheduledLabel,
  eventStatusBadgeTone,
  eventStatusLabel,
  scopeLabel,
} from './answerLabels'
import { AnswerAmount, AnswerDivider, ScopeBadge } from './answerParts'
import { useAnswerPulseEnabled } from './MetricAnswer'
import type { AnswerFilterHandler, AnswerHandlers, AnswerMarkPaidHandler } from './types'

type EventsAnswerData = Extract<ChatAnswer, { kind: 'events' }>

export interface EventsAnswerProps extends AnswerHandlers {
  answer: EventsAnswerData
  todayISO?: string
}

interface EventRowProps {
  event: AnswerEvent
  baseFilter: AnswerFilter
  onOpenFilter?: AnswerFilterHandler
  onMarkPaid?: AnswerMarkPaidHandler
  inlinePaid: boolean
  reserveMarkPaidSlot: boolean
}

const MARK_PAID_SLOT_SIZE = 44
const MARK_PAID_BUTTON_LAYOUT: LayoutProps = {
  width: MARK_PAID_SLOT_SIZE,
  height: MARK_PAID_SLOT_SIZE,
  paddingHorizontal: 0,
  paddingVertical: 0,
  flexShrink: 0,
}
const MARK_PAID_SPACER_LAYOUT: LayoutProps = {
  width: MARK_PAID_SLOT_SIZE,
  height: MARK_PAID_SLOT_SIZE,
  flexShrink: 0,
}
const TRAILING_BADGE_LAYOUT: LayoutProps = { alignSelf: 'flex-end' }

const EventRow = memo(function EventRow({
  event,
  baseFilter,
  onOpenFilter,
  onMarkPaid,
  inlinePaid,
  reserveMarkPaidSlot,
}: EventRowProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const amountLabel = eventAmountLabel(event)
  const statusLabel = eventStatusLabel(event)
  const scheduledLabel = eventScheduledLabel(event)
  const isChecked = inlinePaid && event.recordStatus === 'paid'
  const canTogglePaid = onMarkPaid !== undefined && (canMarkEventPaid(event) || isChecked)
  const handlePress = useCallback(() => {
    onOpenFilter?.(eventFilter(event, baseFilter))
  }, [baseFilter, event, onOpenFilter])
  const handleMarkPaid = useCallback(() => {
    onMarkPaid?.(event)
  }, [event, onMarkPaid])
  const { viewRef, gestureRecognizers } = usePressFeedback({
    enabled: Boolean(onOpenFilter),
    onPress: handlePress,
    pressedScale: 0.985,
  })

  const amountColor = event.unknownAmount
    ? colors.onSurfaceVariant
    : event.kind === 'income'
      ? colors.primary
      : colors.onSurface
  const accessibleAmount = event.unknownAmount ? 'Monto desconocido' : amountLabel

  useAccessibility(
    viewRef,
    [
      event.title,
      formatSpanishDate(event.dateISO),
      scheduledLabel,
      event.category,
      accessibleAmount,
      statusLabel,
    ]
      .filter((part): part is string => Boolean(part))
      .join('. '),
    onOpenFilter ? 'button' : 'text',
    Boolean(onOpenFilter),
    false,
    handlePress,
  )

  const metaLabel = event.category
    ? `${eventDateLabel(event)} · ${event.category}`
    : eventDateLabel(event)

  return (
    <View
      ref={viewRef}
      isUserInteractionEnabled={Boolean(onOpenFilter)}
      layout={{
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: reserveMarkPaidSlot ? spacing.sm : spacing.md,
        paddingVertical: spacing.xs,
      }}
    >
      {/* El gesto de abrir el filtro vive solo en el área de texto: si cubre
          toda la fila, gana sobre el botón de marcar pagado anidado y pagar
          navega al filtro en vez de pagar. */}
      <View
        gestureRecognizers={gestureRecognizers}
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          flex: 1,
          flexShrink: 1,
          gap: spacing.sm,
          minHeight: 44,
        }}
      >
        <IconTile
          icon={movementIcon(event.title, event.category, event.kind === 'income' ? 'in' : 'out')}
        />
        <View layout={{ flex: 1, flexShrink: 1, gap: spacing.xxs }}>
          <Text {...typography.titleMd} color={colors.onSurface} numberOfLines={2}>
            {event.title}
          </Text>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            fontWeight={typography.labelSm.fontWeight}
            numberOfLines={1}
          >
            {metaLabel}
          </Text>
          {scheduledLabel ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelSm.fontSize}
              lineHeight={typography.labelSm.lineHeight}
              fontWeight={typography.labelSm.fontWeight}
              numberOfLines={1}
            >
              {scheduledLabel}
            </Text>
          ) : null}
        </View>
      </View>

      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 0 }}>
        <View layout={{ alignItems: 'flex-end', gap: spacing.xs, flexShrink: 0 }}>
          <Text
            color={amountColor}
            font={fonts.tabularBold}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
            numberOfLines={1}
          >
            {amountLabel}
          </Text>
          <Badge
            label={statusLabel}
            tone={eventStatusBadgeTone(event)}
            size="sm"
            layout={TRAILING_BADGE_LAYOUT}
          />
        </View>

        {reserveMarkPaidSlot ? (
          canTogglePaid ? (
            <Button
              variant="ghost"
              accessibilityLabel={
                isChecked
                  ? `Deshacer pago: ${event.title}, ${formatSpanishDate(event.dateISO, 'short')}`
                  : `Marcar como pagado: ${event.title}, ${formatSpanishDate(event.dateISO, 'short')}`
              }
              onPress={handleMarkPaid}
              leftIcon={
                <Icon
                  name="checkCircle"
                  filled={isChecked}
                  resizeMode="contain"
                  layout={{ width: 22, height: 22 }}
                  style={{
                    tintColor: isChecked ? colors.primary : colors.onSurfaceVariant,
                    opacity: isChecked ? 1 : 0.45,
                  }}
                />
              }
              layout={MARK_PAID_BUTTON_LAYOUT}
            />
          ) : (
            <View isUserInteractionEnabled={false} layout={MARK_PAID_SPACER_LAYOUT} />
          )
        ) : null}
      </View>
    </View>
  )
})

export function EventsAnswer({
  answer,
  todayISO,
  onSuggestion,
  onOpenFilter,
  onMarkPaid,
  inlinePaidKeys,
}: EventsAnswerProps) {
  const { colors, spacing, typography } = useTheme()
  const [expanded, setExpanded] = useState(false)
  const headerRef = useRef<ViewRef | null>(null)
  const amountRef = useRef<ViewRef | null>(null)
  const pulseEnabled = useAnswerPulseEnabled()
  const quickChips = eventsQuickChips(answer, todayISO)
  const heading = answer.periodLabel ? `${answer.title} · ${answer.periodLabel}` : answer.title

  const totalLabel = answer.total === undefined ? undefined : formatCOP(answer.total)
  const canExpand = answer.events.length > EVENT_PREVIEW_COUNT
  const showExpand = canExpand || (answer.hasMore && onOpenFilter !== undefined)
  const reserveMarkPaidSlot =
    onMarkPaid !== undefined &&
    answer.events.some((event) => canMarkEventPaid(event) || Boolean(inlinePaidKeys?.[event.key]))

  const { useValuePulse } =
    require('../../../../components/ui/useValuePulse') as typeof import('../../../../components/ui/useValuePulse')
  useValuePulse(amountRef, { value: totalLabel, enabled: pulseEnabled })
  useAccessibility(
    headerRef,
    [heading, totalLabel ? `Total ${totalLabel}` : undefined, scopeLabel(answer.scope)]
      .filter(Boolean)
      .join('. '),
    'text',
    true,
    false,
    () => {},
  )

  const toggleExpanded = useCallback(() => {
    if (canExpand) {
      setExpanded((value) => !value)
      return
    }
    onOpenFilter?.(answer.filter)
  }, [answer.filter, canExpand, onOpenFilter])

  return (
    <View layout={{ gap: spacing.md }}>
      <View ref={headerRef} layout={{ gap: spacing.xs }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Text {...typography.titleLg} color={colors.onSurface} layout={{ flex: 1 }}>
            {heading}
          </Text>
          <ScopeBadge scope={answer.scope} />
        </View>
        {totalLabel ? (
          <View ref={amountRef} layout={{ alignSelf: 'flex-start' }}>
            <AnswerAmount label={totalLabel} negative={(answer.total ?? 0) < 0} />
          </View>
        ) : null}
      </View>

      <ExpandableRows
        rows={answer.events}
        limit={EVENT_PREVIEW_COUNT}
        expanded={expanded}
        renderRow={(event, index) => (
          <Fragment key={event.key}>
            {index > 0 ? <AnswerDivider /> : null}
            <EventRow
              event={event}
              baseFilter={answer.filter}
              onOpenFilter={onOpenFilter}
              onMarkPaid={onMarkPaid}
              inlinePaid={Boolean(inlinePaidKeys?.[event.key])}
              reserveMarkPaidSlot={reserveMarkPaidSlot}
            />
          </Fragment>
        )}
      />

      {answer.footnote ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={3}
        >
          {answer.footnote}
        </Text>
      ) : null}

      {showExpand || (onSuggestion && quickChips.length > 0) ? (
        <View layout={{ gap: spacing.sm }}>
          <AnswerDivider />
          <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {onSuggestion
              ? quickChips.map((item) => (
                  <Button
                    key={item.label}
                    variant="subtle"
                    size="sm"
                    title={item.label}
                    accessibilityLabel={item.label}
                    onPress={() => onSuggestion(item.patch)}
                  />
                ))
              : null}
            {showExpand ? (
              <Button
                variant="ghost"
                size="sm"
                title={expanded ? 'Ver menos' : 'Ver todos'}
                accessibilityLabel={
                  expanded ? 'Ver menos movimientos' : 'Ver todos los movimientos'
                }
                onPress={toggleExpanded}
              />
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  )
}
