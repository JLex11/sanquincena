import { Image, Text, View, type ViewRef } from 'nitro-ui-renderer'
import { memo, useLayoutEffect, useRef } from 'react'
import { Icon } from '../../assets/icons'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { useTodayISO } from '../../state/financialSelectors'
import type { ReceiptItem } from '../../storage/receiptRepository'
import {
  hairlineBorderLayout,
  hairlineBorderStyle,
  type ThemePalette,
  useTheme,
} from '../../theme/tokens'
import { receiptSourceLabel, receiptStatusLabel } from './receiptCopy'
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
  const todayISO = useTodayISO()
  const thumbnail = useReceiptImage(item.thumbnailFileNames[0])
  const analysis = item.analysis
  const observation =
    analysis?.status === 'accepted' || analysis?.status === 'review'
      ? analysis.observation
      : undefined
  const draft =
    analysis?.status === 'accepted' || analysis?.status === 'review' ? analysis.draft : undefined
  const amount = observation?.amount ?? draft?.amount
  const title = draft?.title ?? observation?.merchant ?? 'Comprobante'
  const dateISO = observation?.occurredAtISO ?? todayISO
  const busy = item.status === 'queued' || item.status === 'processing'
  const statusLabel = receiptStatusLabel(item.status)
  const color = statusColor(item, colors)
  const pages = item.pageFileNames.length
  const meta = [
    formatSpanishDate(dateISO, 'short'),
    receiptSourceLabel(item.source),
    pages > 1 ? `${pages} páginas` : undefined,
  ]
    .filter((value): value is string => value !== undefined)
    .join(' · ')

  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: () => onOpen(item),
    pressedScale: 0.985,
  })
  useAccessibility(
    viewRef,
    `${title}. ${amount !== undefined ? formatCOP(amount) : 'Sin monto'}. ${statusLabel}.`,
    'button',
    true,
    false,
    () => onOpen(item),
  )

  // The OCR settles the row in place: a recycled row keeps its instance, so the
  // transition follows the busy flag instead of remounting the status block.
  const statusRef = useRef<ViewRef | null>(null)
  const previousStatusRef = useRef({ id: item.id, busy })
  useLayoutEffect(() => {
    const previous = previousStatusRef.current
    previousStatusRef.current = { id: item.id, busy }
    if (previous.id !== item.id || previous.busy === busy) return
    const view = statusRef.current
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
        style={{ background: colors.background }}
      >
        <View
          layout={{ width: 56, height: 72, overflow: 'hidden', ...hairlineBorderLayout(1) }}
          style={{
            background: colors.surfaceContainer,
            cornerRadius: radii.lg,
            ...hairlineBorderStyle(colors, colors.outlineVariant),
          }}
        >
          {thumbnail !== undefined ? (
            <Image image={thumbnail} resizeMode="cover" layout={{ width: 56, height: 72 }} />
          ) : (
            <View layout={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <Icon
                name="receipt"
                resizeMode="contain"
                layout={{ width: 22, height: 22 }}
                style={{ tintColor: colors.onSurfaceVariant }}
              />
            </View>
          )}
        </View>

        <View layout={{ flex: 1, gap: spacing.xs }}>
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
                fontSize={typography.titleLg.fontSize}
                lineHeight={typography.titleLg.lineHeight}
                fontWeight={typography.titleLg.fontWeight}
                numberOfLines={1}
                layout={{ flex: 1 }}
              >
                {title}
              </Text>
            )}

            {!busy && amount !== undefined ? (
              <Text
                color={observation?.direction === 'income' ? colors.primary : colors.onSurface}
                font={fonts.tabularBold}
                fontSize={typography.titleMd.fontSize}
                lineHeight={typography.titleMd.lineHeight}
                numberOfLines={1}
              >
                {formatCOP(amount)}
              </Text>
            ) : null}
          </View>

          {busy ? (
            <View
              layout={{ width: '68%', height: 10 }}
              style={{ background: colors.surfaceContainer, cornerRadius: radii.sm }}
            />
          ) : (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              fontWeight={typography.bodySm.fontWeight}
              lineHeight={typography.bodySm.lineHeight}
              numberOfLines={1}
            >
              {meta}
            </Text>
          )}

          <View
            ref={statusRef}
            layout={{
              flexDirection: 'row',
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
              {busy ? 'Leyendo comprobante…' : statusLabel}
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
        </View>
      </View>

      {!isLast ? (
        <View
          layout={{
            height: 1,
            marginLeft: spacing.pageMargin + 56 + spacing.md,
            marginRight: spacing.pageMargin,
          }}
          style={{ background: colors.outlineVariant }}
        />
      ) : null}
    </View>
  )
})
