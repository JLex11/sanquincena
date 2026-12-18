import { Image, Text, View, type ViewRef } from 'nitro-ui-renderer'
import { memo, useLayoutEffect, useRef } from 'react'
import { Icon } from '../../assets/icons'
import { IconTile, movementIcon } from '../../components/ui/TabSurface'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { ReceiptItem } from '../../storage/receiptRepository'
import { type ThemePalette, useTheme } from '../../theme/tokens'
import { receiptSourceLabel, receiptStatusLabel } from './receiptCopy'
import { receiptSummary } from './receiptFeed'
import { useReceiptImage } from './useReceiptImage'

export interface ComprobanteRowProps {
  item: ReceiptItem
  isLast?: boolean
  onOpen: (item: ReceiptItem) => void
}

function statusColor(item: ReceiptItem, colors: ThemePalette): string {
  switch (item.status) {
    case 'registered':
      return colors.primary
    case 'review':
      return colors.warning
    case 'failed':
      return colors.error
    case 'queued':
    case 'processing':
    case 'ignored':
      return colors.onSurfaceVariant
  }
}

export const ComprobanteRow = memo(function ComprobanteRow({
  item,
  isLast = false,
  onOpen,
}: ComprobanteRowProps) {
  const { colors, fonts, motion, radii, spacing, typography } = useTheme()
  const registered = item.status === 'registered'
  const thumbnail = useReceiptImage(item.thumbnailFileNames[0])
  const { dateISO, title, amount, category, income } = receiptSummary(item)
  const busy = item.status === 'queued' || item.status === 'processing'
  const statusLabel = receiptStatusLabel(item.status)
  const color = statusColor(item, colors)
  const pages = item.pageFileNames.length
  const meta = [
    formatSpanishDate(dateISO, 'short'),
    category ?? receiptSourceLabel(item.source),
    pages > 1 ? `${pages} páginas` : undefined,
  ]
    .filter((value): value is string => value !== undefined)
    .join(' · ')

  const signedAmount =
    amount !== undefined ? formatCOP(income ? amount : -amount, { signed: true }) : undefined
  const directionLabel = income ? 'ingreso' : 'gasto'
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: () => onOpen(item),
    pressedScale: 0.985,
  })
  useAccessibility(
    viewRef,
    `${title}. ${signedAmount !== undefined ? `${directionLabel}, ${signedAmount}` : 'Sin monto'}. ${meta}. ${statusLabel}.${item.duplicateOf ? ' Posible duplicado.' : ''}`,
    'button',
    true,
    false,
    () => onOpen(item),
  )

  // The OCR settles the row in place: a recycled row keeps its instance, so the
  // transition follows the busy flag instead of remounting the content block.
  // The block always exists, including on registered rows.
  const contentRef = useRef<ViewRef | null>(null)
  const previousStatusRef = useRef({ id: item.id, busy })
  useLayoutEffect(() => {
    const previous = previousStatusRef.current
    previousStatusRef.current = { id: item.id, busy }
    if (previous.id !== item.id || previous.busy === busy) return
    const view = contentRef.current
    if (!view) return
    view.opacity = 0
    view
      .animate(motion.stateChange, motion.curve, () => {
        view.opacity = 1
      })
      .startAnimation()
  }, [busy, item.id, motion.curve, motion.stateChange])

  return (
    <View>
      <View
        ref={viewRef}
        gestureRecognizers={gestureRecognizers}
        isUserInteractionEnabled
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          paddingHorizontal: spacing.pageMargin,
          paddingVertical: spacing.md,
        }}
        style={{ background: colors.canvas }}
      >
        {thumbnail !== undefined ? (
          <View
            layout={{ width: 40, height: 44, overflow: 'hidden' }}
            style={{ cornerRadius: radii.md }}
          >
            <Image image={thumbnail} resizeMode="cover" layout={{ width: 40, height: 44 }} />
          </View>
        ) : (
          <IconTile icon={movementIcon(title, category, income ? 'in' : 'out')} />
        )}

        <View ref={contentRef} layout={{ flex: 1, gap: spacing.xs }}>
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: spacing.sm,
            }}
          >
            {busy ? (
              <View
                layout={{ width: '48%', height: 14 }}
                style={{ background: colors.surfaceContainer, cornerRadius: radii.sm }}
              />
            ) : (
              <Text
                color={colors.onSurface}
                {...typography.titleMd}
                numberOfLines={1}
                layout={{ flex: 1 }}
              >
                {title}
              </Text>
            )}

            {!busy && signedAmount !== undefined ? (
              <Text
                color={income ? colors.primary : colors.onSurface}
                font={fonts.tabularBold}
                fontSize={typography.titleMd.fontSize}
                lineHeight={typography.titleMd.lineHeight}
                numberOfLines={1}
              >
                {signedAmount}
              </Text>
            ) : null}
          </View>

          {busy ? (
            <View
              layout={{ width: '68%', height: 10 }}
              style={{ background: colors.surfaceContainer, cornerRadius: radii.sm }}
            />
          ) : null}
          <Text {...typography.bodySm} color={colors.onSurfaceVariant} numberOfLines={2}>
            {meta}
          </Text>

          {!registered || item.duplicateOf ? (
            <View
              layout={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: spacing.xs,
              }}
            >
              <View
                layout={{ width: 6, height: 6 }}
                style={{ background: color, cornerRadius: radii.full }}
              />
              <Text
                color={color}
                fontSize={typography.labelSm.fontSize}
                lineHeight={typography.labelSm.lineHeight}
                fontWeight={typography.labelSm.fontWeight}
                numberOfLines={1}
              >
                {statusLabel}
              </Text>
              {item.duplicateOf !== undefined ? (
                <Text
                  color={colors.onWarningContainer}
                  fontSize={typography.labelSm.fontSize}
                  fontWeight={typography.labelSm.fontWeight}
                  lineHeight={typography.labelSm.lineHeight}
                  numberOfLines={1}
                >
                  · Duplicado
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
        <Icon
          name="arrow"
          layout={{ width: 16, height: 16 }}
          style={{ tintColor: colors.onSurfaceVariant }}
        />
      </View>

      {!isLast ? (
        <View
          layout={{
            height: 1,
            marginLeft: spacing.pageMargin,
            marginRight: spacing.pageMargin,
          }}
          style={{ background: colors.outlineVariant }}
        />
      ) : null}
    </View>
  )
})
