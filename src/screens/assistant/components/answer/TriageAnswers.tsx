import { Image, Text, View, type ViewRef } from 'nitro-ui-renderer'
import { Fragment, memo, useRef } from 'react'
import { Icon } from '../../../../assets/icons'
import { Badge, Button } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../../components/ui/usePressFeedback'
import type { AnswerTriageRow, ChatAnswer } from '../../../../domain/chat/query/types'
import { formatCOP, formatSpanishDate } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { useReceiptImage } from '../../../receipts/useReceiptImage'
import { visibleInboxTotal } from '../../triageSnapshot'
import { previewAmount } from '../bankPreview'
import { AnswerDivider, AnswerFrame, ShareDot } from './answerParts'

type InboxAnswerData = Extract<ChatAnswer, { kind: 'inbox' }>
type ReceiptsAnswerData = Extract<ChatAnswer, { kind: 'receipts' }>

export interface InboxAnswerProps {
  answer: InboxAnswerData
  onOpenInbox?: () => void
}

export interface ReceiptsAnswerProps {
  answer: ReceiptsAnswerData
  onOpenReceipts?: () => void
  onOpenReceipt?: (itemId: string) => void
}

function useTriageHeaderProps(answer: InboxAnswerData | ReceiptsAnswerData) {
  const { colors } = useTheme()
  const ref = useRef<ViewRef | null>(null)
  useAccessibility(ref, `${answer.title}. ${answer.caption}`, 'text', true, false, () => {})
  const inbox = answer.kind === 'inbox'
  return {
    title: inbox ? 'Bandeja' : `Comprobantes · ${answer.total}`,
    headerRef: ref,
    leading: (
      <Icon
        name={inbox ? 'mail' : 'receipt'}
        resizeMode="contain"
        layout={{ width: 18, height: 18, flexShrink: 0 }}
        style={{ tintColor: colors.onSurfaceVariant }}
      />
    ),
    trailing:
      inbox && answer.total > 0 ? (
        <Badge size="sm" tone="warning" label={`${answer.total} por revisar`} />
      ) : undefined,
  }
}

function RowFacts({
  row,
  status,
  tone,
  inbox = false,
}: {
  row: AnswerTriageRow
  status: string
  tone: 'primary' | 'warning' | 'neutral'
  inbox?: boolean
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  const ref = useRef<ViewRef | null>(null)
  const date = row.dateISO ? formatSpanishDate(row.dateISO, 'short') : 'Sin fecha'
  const amount = previewAmount(row.amount, row.currency)
  useAccessibility(
    ref,
    `${row.title}. ${date}. ${status}. ${amount}.`,
    'text',
    true,
    false,
    () => {},
  )
  return (
    <View ref={ref} layout={{ gap: spacing.xxs, paddingVertical: spacing.xs }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        {inbox ? (
          <ShareDot
            color={tone === 'warning' ? colors.warning : colors.onSurfaceVariant}
            size={spacing.sm}
          />
        ) : null}
        <Text
          {...typography.titleMd}
          color={colors.onSurface}
          layout={{ flex: 1, flexShrink: 1 }}
          numberOfLines={2}
        >
          {row.title}
        </Text>
        <Text
          font={fonts.tabularBold}
          color={row.amount !== undefined ? colors.onSurface : colors.onSurfaceVariant}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          numberOfLines={1}
          layout={{ flexShrink: 0 }}
        >
          {amount}
        </Text>
      </View>
      <View
        layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}
      >
        <Badge label={status} tone={tone} size="sm" />
        <Text {...typography.labelSm} color={colors.onSurfaceVariant}>
          {date}
        </Text>
      </View>
    </View>
  )
}

const ReceiptRow = memo(function ReceiptRow({
  row,
  onOpen,
}: {
  row: AnswerTriageRow
  onOpen?: (id: string) => void
}) {
  const { colors, radii, spacing } = useTheme()
  const image = useReceiptImage(row.thumbnailFileName)
  const busy = row.status === 'processing' || row.status === 'queued'
  const interactive = Boolean(onOpen && !busy)
  const label = busy ? 'En proceso' : row.status === 'failed' ? 'No se pudo leer' : 'Por revisar'
  const { viewRef, gestureRecognizers } = usePressFeedback({
    enabled: interactive,
    onPress: () => onOpen?.(row.id),
    pressedScale: 0.985,
  })
  return (
    <View
      ref={viewRef}
      gestureRecognizers={interactive ? gestureRecognizers : undefined}
      isUserInteractionEnabled={interactive}
      layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
    >
      <View
        layout={{
          width: 44,
          height: 58,
          overflow: 'hidden',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
        style={{ background: colors.surfaceContainerLow, cornerRadius: radii.sm }}
      >
        {image ? (
          <Image image={image} resizeMode="cover" layout={{ width: 44, height: 58 }} />
        ) : (
          <Icon
            name="receipt"
            resizeMode="contain"
            layout={{ width: 22, height: 22 }}
            style={{ tintColor: colors.onSurfaceVariant }}
          />
        )}
      </View>
      <View layout={{ flex: 1, flexShrink: 1 }}>
        <RowFacts row={row} status={label} tone={busy ? 'neutral' : 'warning'} />
      </View>
      {onOpen ? (
        <Button
          variant="icon"
          disabled={busy}
          accessibilityLabel={
            busy ? `Comprobante en proceso: ${row.title}` : `Revisar comprobante: ${row.title}`
          }
          onPress={() => onOpen(row.id)}
          leftIcon={
            <Icon
              name="arrow"
              resizeMode="contain"
              layout={{ width: 16, height: 16 }}
              style={{ tintColor: busy ? colors.onSurfaceVariant : colors.primary }}
            />
          }
          layout={{ flexShrink: 0 }}
        />
      ) : null}
    </View>
  )
})

export function InboxAnswer({ answer, onOpenInbox }: InboxAnswerProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const total = visibleInboxTotal(answer.items)
  const headerProps = useTriageHeaderProps(answer)
  return (
    <AnswerFrame {...headerProps}>
      {answer.total === 0 ? (
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          {answer.caption}
        </Text>
      ) : null}
      <View layout={{ gap: spacing.xs }}>
        {answer.items.map((row, index) => (
          <Fragment key={row.id}>
            {index > 0 ? <AnswerDivider /> : null}
            <RowFacts
              row={row}
              inbox
              status={
                row.possibleDuplicate
                  ? 'Posible duplicado'
                  : row.amount === undefined
                    ? 'Falta el monto'
                    : row.status === 'review'
                      ? 'Requiere revisión'
                      : 'Por revisar'
              }
              tone={
                row.possibleDuplicate || row.status === 'review' || row.amount === undefined
                  ? 'warning'
                  : 'neutral'
              }
            />
          </Fragment>
        ))}
      </View>
      {total !== undefined ? (
        <>
          <AnswerDivider />
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Text {...typography.bodyMd} color={colors.onSurfaceVariant} layout={{ flex: 1 }}>
              Suma visible
            </Text>
            <Text
              font={fonts.tabularBold}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              color={colors.onSurface}
              numberOfLines={1}
              layout={{ flexShrink: 0 }}
            >
              {formatCOP(total)}
            </Text>
          </View>
        </>
      ) : null}
      {answer.total > 0 && onOpenInbox ? (
        <Button fullWidth variant="tonal" size="sm" title="Abrir bandeja" onPress={onOpenInbox} />
      ) : null}
    </AnswerFrame>
  )
}

export function ReceiptsAnswer({ answer, onOpenReceipts, onOpenReceipt }: ReceiptsAnswerProps) {
  const { colors, spacing, typography } = useTheme()
  const headerProps = useTriageHeaderProps(answer)
  return (
    <AnswerFrame {...headerProps}>
      {answer.total === 0 ? (
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          {answer.caption}
        </Text>
      ) : null}
      <View layout={{ gap: spacing.sm }}>
        {answer.items.map((row, index) => (
          <Fragment key={row.id}>
            {index > 0 ? <AnswerDivider /> : null}
            <ReceiptRow row={row} onOpen={onOpenReceipt} />
          </Fragment>
        ))}
      </View>
      {answer.total > 0 && onOpenReceipts ? (
        <Button
          fullWidth
          variant="tonal"
          size="sm"
          title="Ver comprobantes"
          onPress={onOpenReceipts}
        />
      ) : null}
    </AnswerFrame>
  )
}
