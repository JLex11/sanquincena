import { TapGestureRecognizer, Text, View, type ViewRef } from 'nitro-ui-renderer'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { AnimatedHeight, AvatarBadge, Badge, Card, EnteringView } from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { useDisclosureChevron } from '../../components/ui/useDisclosureChevron'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { formatCOP, formatSpanishDate, type SpanishDateStyle } from '../../domain/format'
import {
  isReceivablePartiallyCollected,
  type ReceivableGroup,
  receivableCollectedAmount,
  receivableRemainingAmount,
} from '../../domain/receivable'
import type { Receivable } from '../../domain/types'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../theme/tokens'

function safeFormatSpanishDate(dateISO: string, style: SpanishDateStyle): string {
  try {
    return formatSpanishDate(dateISO, style)
  } catch {
    return dateISO
  }
}

interface ReceivableBreakdownRowProps {
  receivable: Receivable
  todayISO: string
  onEdit: (receivableId: string) => void
}

const ReceivableBreakdownRow = memo(function ReceivableBreakdownRow({
  receivable,
  todayISO,
  onEdit,
}: ReceivableBreakdownRowProps) {
  const { colors, spacing, typography, fonts } = useTheme()
  const viewRef = useRef<ViewRef | null>(null)
  const onEditRef = useRef(onEdit)
  const recIdRef = useRef(receivable.id)
  onEditRef.current = onEdit
  recIdRef.current = receivable.id

  const [tapGesture] = useState(() => new TapGestureRecognizer())
  const gestureRecognizers = useMemo(() => [tapGesture], [tapGesture])

  useEffect(() => {
    tapGesture.onTap = () => {
      onEditRef.current(recIdRef.current)
    }
  }, [tapGesture])

  useEffect(() => {
    return () => {
      try {
        tapGesture.dispose()
      } catch {
        // Already released by the renderer.
      }
    }
  }, [tapGesture])

  const isOverdue = !receivable.collected && receivable.expectedDateISO < todayISO
  const isPartial = isReceivablePartiallyCollected(receivable)
  const collectedAmount = receivableCollectedAmount(receivable)
  const displayAmount = receivable.collected
    ? Math.max(0, receivable.amount)
    : receivableRemainingAmount(receivable)
  const rowDateISO = receivable.collected
    ? (receivable.collectedAtISO ?? receivable.expectedDateISO)
    : receivable.expectedDateISO
  const onActivate = useCallback(() => onEditRef.current(recIdRef.current), [])
  useAccessibility(
    viewRef,
    `${receivable.debtor}, ${receivable.title}, ${formatCOP(displayAmount)}, ${safeFormatSpanishDate(rowDateISO, 'medium')}${receivable.collected ? ', cobrado' : isPartial ? `, parcial, abonado ${formatCOP(collectedAmount)} de ${formatCOP(receivable.amount)}` : ''}${isOverdue ? ', vencida' : ''}`,
    'button',
    true,
    false,
    onActivate,
  )

  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.md,
        paddingVertical: spacing.xs,
        minHeight: 44,
      }}
      style={{
        opacity: receivable.collected ? 0.65 : 1,
      }}
    >
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: spacing.xs,
          }}
        >
          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            numberOfLines={1}
            layout={{ flexShrink: 1 }}
          >
            {receivable.title}
          </Text>
          {receivable.collected ? (
            <Badge label="Cobrado" tone="primary" size="sm" />
          ) : (
            <>
              {isPartial ? <Badge label="Parcial" tone="primary" size="sm" /> : null}
              {isOverdue ? <Badge label="Vencida" tone="error" size="sm" /> : null}
            </>
          )}
        </View>

        <Text
          color={isOverdue ? colors.error : colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={1}
        >
          {isPartial
            ? `${safeFormatSpanishDate(rowDateISO, 'medium')} · Abonado ${formatCOP(collectedAmount)} de ${formatCOP(receivable.amount)}`
            : safeFormatSpanishDate(rowDateISO, 'medium')}
        </Text>
      </View>

      <Text
        color={receivable.collected ? colors.onSurfaceVariant : colors.primary}
        font={fonts.tabularBold}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        numberOfLines={1}
      >
        {formatCOP(displayAmount)}
      </Text>
    </View>
  )
})

export interface ReceivableGroupCardProps {
  group: ReceivableGroup
  expanded: boolean
  onToggle: () => void
  todayISO: string
  onEdit: (receivableId: string) => void
}

export const ReceivableGroupCard = memo(function ReceivableGroupCard({
  group,
  expanded,
  onToggle,
  todayISO,
  onEdit,
}: ReceivableGroupCardProps) {
  const { colors, radii, spacing, typography, fonts } = useTheme()
  const chevronRef = useRef<ViewRef | null>(null)
  const [breakdownMounted, setBreakdownMounted] = useState(expanded)

  const displayName = group.debtor ? group.debtor : 'Sin nombre'
  const toggle = useCallback(() => {
    if (!expanded) setBreakdownMounted(true)
    onToggle()
  }, [expanded, onToggle])
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: toggle,
    pressedScale: 0.99,
  })
  useDisclosureChevron(chevronRef, expanded)

  const pillText =
    group.receivables.length === 1 ? '1 cuenta' : `${group.receivables.length} cuentas`

  const toggleColor = group.hasOverduePending ? colors.error : colors.onSurfaceVariant
  let toggleText: string
  if (group.nextCollectionDateISO !== null) {
    toggleText = `${group.hasOverduePending ? 'Cobro vencido' : 'Próximo cobro'} · ${safeFormatSpanishDate(group.nextCollectionDateISO, 'short')}`
  } else if (group.lastCollectionDateISO !== null) {
    toggleText = `Último cobro · ${safeFormatSpanishDate(group.lastCollectionDateISO, 'short')}`
  } else {
    toggleText = 'Sin cobros registrados'
  }

  useAccessibility(
    viewRef,
    `${displayName}, ${formatCOP(group.heroTotal)} ${group.heroKind === 'pending' ? 'por cobrar' : 'cobrado'}, ${pillText}, ${toggleText}, ${expanded ? 'expandido' : 'contraído'}`,
    'button',
    true,
    expanded,
    toggle,
  )

  // Deterministic from tokens (§4.7): top spacing travels inside the animated
  // height, rows are single-line (title + meta) and dividers/gaps are fixed.
  // Keep in sync with ReceivableBreakdownRow layout.
  const rowHeight =
    typography.titleMd.lineHeight + spacing.xxs + typography.bodySm.lineHeight + spacing.xs * 2
  const breakdownHeight =
    spacing.sm +
    group.receivables.length * rowHeight +
    Math.max(0, group.receivables.length - 1) * (1 + spacing.sm)

  const subtitle =
    group.heroKind === 'collected'
      ? 'Cobrado'
      : group.receivables.length === 1
        ? (group.receivables[0]?.title ?? '')
        : 'Cuentas agrupadas'

  return (
    <Card variant="surface" padding={spacing.md}>
      <View layout={{ gap: spacing.sm }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <AvatarBadge name={group.debtor} size={40} />
          <View layout={{ flex: 1, gap: spacing.xxs }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              fontWeight={typography.titleMd.fontWeight}
              numberOfLines={1}
              layout={{ flexShrink: 1 }}
            >
              {displayName}
            </Text>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              numberOfLines={1}
            >
              {subtitle}
            </Text>
          </View>
          <View
            layout={{
              flexShrink: 0,
              paddingHorizontal: spacing.sm,
              paddingVertical: spacing.xxs,
              ...hairlineBorderLayout(1),
            }}
            style={{
              cornerRadius: radii.full,
              ...hairlineBorderStyle(colors, colors.outlineVariant),
            }}
          >
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
              numberOfLines={1}
            >
              {pillText}
            </Text>
          </View>
        </View>

        <Text
          color={group.heroKind === 'pending' ? colors.onSurface : colors.onSurfaceVariant}
          font={fonts.tabularBold}
          fontSize={typography.headlineMd.fontSize}
          lineHeight={typography.headlineMd.lineHeight}
          numberOfLines={1}
        >
          {formatCOP(group.heroTotal)}
        </Text>

        <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />

        <View
          ref={viewRef}
          gestureRecognizers={gestureRecognizers}
          isUserInteractionEnabled
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            minHeight: 36,
          }}
        >
          <Icon
            name="calendar"
            resizeMode="contain"
            layout={{ width: 16, height: 16 }}
            style={{ tintColor: toggleColor }}
          />
          <Text
            color={toggleColor}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
            numberOfLines={1}
          >
            {toggleText}
          </Text>
          <View layout={{ flex: 1 }} />
          <View ref={chevronRef} layout={{ width: 14, height: 14 }}>
            <Icon
              name="arrow"
              resizeMode="contain"
              layout={{ width: 14, height: 14 }}
              style={{ tintColor: colors.onSurfaceVariant }}
            />
          </View>
        </View>

        {breakdownMounted ? (
          <View layout={{ marginTop: -spacing.sm }}>
            <AnimatedHeight
              targetHeight={expanded ? breakdownHeight : 0}
              closing={!expanded}
              onSettled={() => {
                if (!expanded) setBreakdownMounted(false)
              }}
            >
              <EnteringView layout={{ gap: spacing.sm, paddingTop: spacing.sm }}>
                {group.receivables.map((receivable, index) => (
                  <View key={receivable.id}>
                    {index > 0 ? (
                      <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                    ) : null}
                    <ReceivableBreakdownRow
                      receivable={receivable}
                      todayISO={todayISO}
                      onEdit={onEdit}
                    />
                  </View>
                ))}
              </EnteringView>
            </AnimatedHeight>
          </View>
        ) : null}
      </View>
    </Card>
  )
})
