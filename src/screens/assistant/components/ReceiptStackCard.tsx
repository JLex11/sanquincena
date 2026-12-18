import { Image, Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useLayoutEffect, useRef, useState } from 'react'
import { Icon } from '../../../assets/icons'
import { Button, Card, EnteringView } from '../../../components/ui'
import { useAccessibility } from '../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../components/ui/usePressFeedback'
import { useTodayISO } from '../../../state/financialSelectors'
import { useReceipts } from '../../../state/ReceiptStore'
import type { ReceiptItem } from '../../../storage/receiptRepository'
import {
  hairlineBorderLayout,
  hairlineBorderStyle,
  type ThemePalette,
  useTheme,
} from '../../../theme/tokens'
import { useReceiptImage } from '../../receipts/useReceiptImage'
import { receiptStackRowModel, summarizeReceiptStack } from '../receiptStack'
import { ExpandableRows } from './ExpandableRows'

export interface ReceiptStackCardProps {
  itemIds: string[]
  onOpen: (itemId: string) => void
  onOpenReceipts?: () => void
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

function StackThumb({ item, index }: { item: ReceiptItem; index: number }) {
  const { colors, radii } = useTheme()
  const thumbnail = useReceiptImage(item.thumbnailFileNames[0])

  return (
    <View
      layout={{
        width: 34,
        height: 42,
        overflow: 'hidden',
        marginLeft: index === 0 ? 0 : -10,
        ...hairlineBorderLayout(2),
      }}
      style={{
        background: colors.surfaceContainer,
        cornerRadius: radii.md,
        ...hairlineBorderStyle(colors, colors.surface),
      }}
    >
      {thumbnail !== undefined ? (
        <Image image={thumbnail} resizeMode="cover" layout={{ width: 34, height: 42 }} />
      ) : (
        <View layout={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Icon
            name="receipt"
            resizeMode="contain"
            layout={{ width: 16, height: 16 }}
            style={{ tintColor: colors.onSurfaceVariant }}
          />
        </View>
      )}
    </View>
  )
}

function StackThumbs({ items }: { items: ReceiptItem[] }) {
  const { colors, radii, typography } = useTheme()
  const shown = items.slice(0, 3)
  const extra = items.length - shown.length

  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
      {shown.map((item, index) => (
        <StackThumb key={item.id} item={item} index={index} />
      ))}
      {extra > 0 ? (
        <View
          layout={{
            width: 34,
            height: 42,
            alignItems: 'center',
            justifyContent: 'center',
            marginLeft: -10,
            ...hairlineBorderLayout(2),
          }}
          style={{
            background: colors.surfaceContainerHigh,
            cornerRadius: radii.md,
            ...hairlineBorderStyle(colors, colors.surface),
          }}
        >
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            fontWeight={typography.labelSm.fontWeight}
          >
            {`+${extra}`}
          </Text>
        </View>
      ) : null}
    </View>
  )
}

function ReceiptStackRow({
  item,
  todayISO,
  onOpen,
  onUndo,
  onRetry,
}: {
  item: ReceiptItem
  todayISO: string
  onOpen: (itemId: string) => void
  onUndo: (itemId: string) => void
  onRetry: (itemId: string) => void
}) {
  const { colors, fonts, motion, radii, spacing, typography } = useTheme()
  const thumbnail = useReceiptImage(item.thumbnailFileNames[0])
  const model = receiptStackRowModel(item, todayISO)
  const color = statusColor(item, colors)
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: () => onOpen(item.id),
    pressedScale: 0.99,
  })
  const thumbPress = usePressFeedback({
    onPress: () => onOpen(item.id),
    pressedScale: 0.95,
  })
  useAccessibility(
    viewRef,
    [model.title, model.amountLabel, model.statusLabel].filter(Boolean).join('. '),
    'button',
    true,
    false,
    () => onOpen(item.id),
  )

  // The skeleton settles into title, status and amount in place; the row keeps
  // its instance inside the chat, so the fade follows the busy flag, not a key.
  const rowRef = useRef<ViewRef | null>(null)
  const previousRowRef = useRef({ id: item.id, busy: model.busy })
  useLayoutEffect(() => {
    const previous = previousRowRef.current
    previousRowRef.current = { id: item.id, busy: model.busy }
    if (previous.id !== item.id || previous.busy === model.busy) return
    const view = rowRef.current
    if (!view) return
    view.opacity = 0
    view
      .animate(motion.stateChange, motion.curve, () => {
        view.opacity = 1
      })
      .startAnimation()
  }, [item.id, model.busy, motion.curve, motion.stateChange])

  return (
    <View
      ref={rowRef}
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        paddingVertical: spacing.xs,
      }}
    >
      <View
        ref={thumbPress.viewRef}
        gestureRecognizers={thumbPress.gestureRecognizers}
        isUserInteractionEnabled
        layout={{ width: 44, height: 52, overflow: 'hidden', ...hairlineBorderLayout(1) }}
        style={{
          background: colors.surfaceContainer,
          cornerRadius: radii.md,
          ...hairlineBorderStyle(colors, colors.outlineVariant),
        }}
      >
        {thumbnail !== undefined ? (
          <Image image={thumbnail} resizeMode="cover" layout={{ width: 44, height: 52 }} />
        ) : (
          <View layout={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Icon
              name="receipt"
              resizeMode="contain"
              layout={{ width: 18, height: 18 }}
              style={{ tintColor: colors.onSurfaceVariant }}
            />
          </View>
        )}
      </View>

      <View
        ref={viewRef}
        gestureRecognizers={gestureRecognizers}
        isUserInteractionEnabled
        layout={{ flex: 1, gap: spacing.xxs }}
      >
        {model.busy ? (
          <View
            layout={{ width: '62%', height: 14 }}
            style={{ background: colors.surfaceContainer, cornerRadius: radii.sm }}
          />
        ) : (
          <Text
            color={colors.onSurface}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
            fontWeight={typography.bodyMd.fontWeight}
            numberOfLines={1}
          >
            {model.title}
          </Text>
        )}

        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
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
            layout={{ flexShrink: 1 }}
          >
            {model.statusLabel}
          </Text>
          {model.duplicate ? (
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

        {model.busy ? (
          <View
            layout={{ width: '48%', height: 10 }}
            style={{ background: colors.surfaceContainer, cornerRadius: radii.sm }}
          />
        ) : (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            fontWeight={typography.labelSm.fontWeight}
            lineHeight={typography.labelSm.lineHeight}
            numberOfLines={1}
          >
            {model.meta}
          </Text>
        )}

        {model.error !== undefined ? (
          <Text
            color={colors.error}
            fontSize={typography.labelSm.fontSize}
            fontWeight={typography.labelSm.fontWeight}
            lineHeight={typography.labelSm.lineHeight}
            numberOfLines={2}
          >
            {model.error}
          </Text>
        ) : null}
      </View>

      <View layout={{ alignItems: 'flex-end', gap: spacing.xs, flexShrink: 0 }}>
        {model.amountLabel !== undefined ? (
          <Text
            color={model.amountIsIncome ? colors.primary : colors.onSurface}
            font={fonts.tabularBold}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
            numberOfLines={1}
          >
            {model.amountLabel}
          </Text>
        ) : null}

        {item.status === 'registered' ? (
          <Button
            variant="ghost"
            size="sm"
            title="Deshacer"
            accessibilityLabel="Deshacer comprobante"
            onPress={() => onUndo(item.id)}
          />
        ) : null}

        {item.status === 'failed' ? (
          <Button
            variant="subtle"
            size="sm"
            title="Reintentar"
            accessibilityLabel="Reintentar lectura del comprobante"
            onPress={() => onRetry(item.id)}
          />
        ) : null}

        {item.status === 'review' ? (
          <Icon
            name="arrow"
            resizeMode="contain"
            layout={{ width: 16, height: 16 }}
            style={{ tintColor: colors.onSurfaceVariant }}
          />
        ) : null}
      </View>
    </View>
  )
}

/** Rows shown while the stack is collapsed; the rest enter with the disclosure. */
const COLLAPSED_ROWS = 4

/**
 * Live stack of the receipts attached from the composer. It reads the queue
 * directly from ReceiptStore, so OCR progress, auto-registration and undo are
 * reflected without freezing the result into the chat turn.
 */
export function ReceiptStackCard({ itemIds, onOpen, onOpenReceipts }: ReceiptStackCardProps) {
  const { colors, spacing, typography } = useTheme()
  const { items, undo, retry } = useReceipts()
  const todayISO = useTodayISO()
  const [expanded, setExpanded] = useState(false)

  const byId = new Map(items.map((item) => [item.id, item]))
  const stack = itemIds
    .map((id) => byId.get(id))
    .filter((item): item is ReceiptItem => item !== undefined)

  if (stack.length === 0) {
    return (
      <Card variant="low" padding={spacing.md}>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          fontWeight={typography.bodySm.fontWeight}
          lineHeight={typography.bodySm.lineHeight}
          numberOfLines={2}
        >
          Estos comprobantes ya no están disponibles.
        </Text>
      </Card>
    )
  }

  const summary = summarizeReceiptStack(stack)
  const hasOpenOrRegistered =
    summary.busy > 0 || summary.review > 0 || summary.registered > 0 || summary.failed > 0
  const hidden = expanded ? 0 : Math.max(0, stack.length - COLLAPSED_ROWS)
  const renderRow = (item: ReceiptItem) => (
    <ReceiptStackRow
      item={item}
      todayISO={todayISO}
      onOpen={onOpen}
      onUndo={undo}
      onRetry={retry}
    />
  )

  return (
    <Card
      variant="surface"
      padding={spacing.md}
      layout={{ flexDirection: 'column', gap: spacing.sm }}
    >
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <StackThumbs items={stack} />
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
            numberOfLines={1}
          >
            Comprobantes adjuntos
          </Text>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            numberOfLines={2}
          >
            {summary.label}
          </Text>
        </View>
      </View>

      <View
        layout={{ height: 1, marginTop: spacing.xs }}
        style={{ background: colors.outlineVariant }}
      />

      <ExpandableRows
        rows={stack}
        limit={COLLAPSED_ROWS}
        expanded={expanded}
        renderRow={(item, index) => (
          <View key={item.id}>
            {index > 0 ? (
              <View
                layout={{ height: 1, marginLeft: 52 }}
                style={{ background: colors.outlineVariant }}
              />
            ) : null}
            {index < COLLAPSED_ROWS ? (
              <EnteringView>{renderRow(item)}</EnteringView>
            ) : (
              renderRow(item)
            )}
          </View>
        )}
      />

      {hidden > 0 ? (
        <Button
          variant="ghost"
          size="sm"
          title={`Ver los otros ${hidden}`}
          accessibilityLabel={`Ver los otros ${hidden} comprobantes`}
          onPress={() => setExpanded(true)}
          layout={{ alignSelf: 'flex-start' }}
        />
      ) : null}

      {expanded && stack.length > COLLAPSED_ROWS ? (
        <Button
          variant="ghost"
          size="sm"
          title="Ver menos"
          accessibilityLabel="Contraer comprobantes"
          onPress={() => setExpanded(false)}
          layout={{ alignSelf: 'flex-start' }}
        />
      ) : null}

      <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.labelSm.fontSize}
        fontWeight={typography.labelSm.fontWeight}
        lineHeight={typography.labelSm.lineHeight}
        numberOfLines={1}
      >
        {summary.busy > 0
          ? 'Puedes seguir escribiendo mientras leemos las imágenes.'
          : summary.failed > 0
            ? 'Revisa los comprobantes con error o reintenta la lectura.'
            : summary.review > 0
              ? 'Toca un comprobante para revisarlo y registrarlo.'
              : 'Todo listo. Nada salió de tu teléfono.'}
      </Text>
      {onOpenReceipts && hasOpenOrRegistered ? (
        <Button
          variant="ghost"
          size="sm"
          title="Ver comprobantes"
          accessibilityLabel="Ver todos los comprobantes"
          onPress={onOpenReceipts}
          layout={{ alignSelf: 'flex-start' }}
        />
      ) : null}
    </Card>
  )
}
