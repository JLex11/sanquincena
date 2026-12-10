import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { memo, useCallback, useMemo, useRef, useState } from 'react'
import { Badge, Button, Card } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../../components/ui/usePressFeedback'
import type { AnswerEvent, AnswerFilter, ChatAnswer } from '../../../../domain/chat/query/types'
import { formatCOP, formatSpanishDate } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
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
import { AnswerDivider, ScopeBadge } from './answerParts'
import type { AnswerFilterHandler, AnswerHandlers, AnswerMarkPaidHandler } from './types'

type EventsAnswerData = Extract<ChatAnswer, { kind: 'events' }>

export interface EventsAnswerProps extends AnswerHandlers {
  answer: EventsAnswerData
}

interface EventRowProps {
  event: AnswerEvent
  baseFilter: AnswerFilter
  onOpenFilter?: AnswerFilterHandler
  onMarkPaid?: AnswerMarkPaidHandler
}

const EventRow = memo(function EventRow({
  event,
  baseFilter,
  onOpenFilter,
  onMarkPaid,
}: EventRowProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const amountLabel = eventAmountLabel(event)
  const statusLabel = eventStatusLabel(event)
  const scheduledLabel = eventScheduledLabel(event)
  const showMarkPaid = onMarkPaid !== undefined && canMarkEventPaid(event)
  const filter = useMemo(() => eventFilter(event, baseFilter), [event, baseFilter])
  const handlePress = useCallback(() => {
    onOpenFilter?.(filter)
  }, [filter, onOpenFilter])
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

  return (
    <View layout={{ gap: spacing.xs }}>
      <View
        ref={viewRef}
        gestureRecognizers={gestureRecognizers}
        isUserInteractionEnabled={Boolean(onOpenFilter)}
        layout={{
          minHeight: 44,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          paddingVertical: spacing.sm,
        }}
      >
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            fontWeight={typography.labelSm.fontWeight}
            numberOfLines={1}
          >
            {eventDateLabel(event)}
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
          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            numberOfLines={1}
          >
            {event.title}
          </Text>
          {event.category ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
              numberOfLines={1}
            >
              {event.category}
            </Text>
          ) : null}
        </View>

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
          <Badge label={statusLabel} tone={eventStatusBadgeTone(event)} size="sm" />
        </View>
      </View>

      {showMarkPaid ? (
        <Button
          variant="ghost"
          size="sm"
          title="Marcar pagado"
          accessibilityLabel={`Marcar como pagado: ${event.title}, ${formatSpanishDate(event.dateISO, 'short')}`}
          onPress={handleMarkPaid}
          layout={{ alignSelf: 'flex-end' }}
        />
      ) : null}
    </View>
  )
})

export function EventsAnswer({ answer, onOpenFilter, onMarkPaid }: EventsAnswerProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const [expanded, setExpanded] = useState(false)
  const headerRef = useRef<ViewRef | null>(null)

  const totalLabel = answer.total === undefined ? undefined : formatCOP(answer.total)
  const canExpand = answer.events.length > EVENT_PREVIEW_COUNT
  const showExpand = canExpand || (answer.hasMore && onOpenFilter !== undefined)
  const visibleEvents = expanded ? answer.events : answer.events.slice(0, EVENT_PREVIEW_COUNT)

  useAccessibility(
    headerRef,
    [answer.title, totalLabel ? `Total ${totalLabel}` : undefined, scopeLabel(answer.scope)]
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
    <Card variant="surface" layout={{ gap: spacing.md }}>
      <View
        ref={headerRef}
        layout={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm }}
      >
        <Text
          color={colors.onSurface}
          fontSize={typography.titleLg.fontSize}
          lineHeight={typography.titleLg.lineHeight}
          fontWeight={typography.titleLg.fontWeight}
          numberOfLines={2}
          layout={{ flex: 1 }}
        >
          {answer.title}
        </Text>
        <View layout={{ alignItems: 'flex-end', gap: spacing.xs }}>
          {totalLabel ? (
            <View layout={{ alignItems: 'flex-end', gap: spacing.xxs }}>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelSm.fontSize}
                lineHeight={typography.labelSm.lineHeight}
                fontWeight={typography.labelSm.fontWeight}
                numberOfLines={1}
              >
                Total
              </Text>
              <Text
                color={
                  answer.total !== undefined && answer.total < 0 ? colors.error : colors.onSurface
                }
                font={fonts.tabularBold}
                fontSize={typography.titleMd.fontSize}
                lineHeight={typography.titleMd.lineHeight}
                numberOfLines={1}
              >
                {totalLabel}
              </Text>
            </View>
          ) : null}
          <ScopeBadge scope={answer.scope} />
        </View>
      </View>

      {visibleEvents.length > 0 ? (
        <View layout={{ gap: 0 }}>
          {visibleEvents.map((event, index) => (
            <View key={event.key} layout={{ gap: 0 }}>
              {index > 0 ? <AnswerDivider /> : null}
              <EventRow
                event={event}
                baseFilter={answer.filter}
                onOpenFilter={onOpenFilter}
                onMarkPaid={onMarkPaid}
              />
            </View>
          ))}
        </View>
      ) : null}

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

      {showExpand ? (
        <Button
          variant="ghost"
          size="sm"
          title={expanded ? 'Ver menos' : 'Ver todos'}
          accessibilityLabel={expanded ? 'Ver menos movimientos' : 'Ver todos los movimientos'}
          onPress={toggleExpanded}
          layout={{ alignSelf: 'flex-start' }}
        />
      ) : null}
    </Card>
  )
}
