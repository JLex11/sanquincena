import { Image, Text, View, type ViewRef } from 'nitro-ui-renderer'
import { memo, useRef } from 'react'
import { Icon } from '../../../../assets/icons'
import { Badge, Button, Card } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { AnswerTriageRow, ChatAnswer } from '../../../../domain/chat/query/types'
import { formatCOP, formatSpanishDate } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { useReceiptImage } from '../../../receipts/useReceiptImage'
import { visibleInboxTotal } from '../../triageSnapshot'
import { previewAmount } from '../bankPreview'
import { AnswerDivider } from './answerParts'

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

function TriageHeader({ answer }: { answer: InboxAnswerData | ReceiptsAnswerData }) {
  const { colors, spacing, typography } = useTheme()
  const ref = useRef<ViewRef | null>(null)
  useAccessibility(ref, `${answer.title}. ${answer.caption}`, 'text', true, false, () => {})
  const inbox = answer.kind === 'inbox'
  return (
    <View ref={ref} layout={{ gap: spacing.sm }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon
          name={inbox ? 'mail' : 'receipt'}
          resizeMode="contain"
          layout={{ width: 18, height: 18 }}
          style={{ tintColor: colors.primary }}
        />
        <Text {...typography.labelMd} color={colors.primary} layout={{ flex: 1 }}>
          {inbox ? 'BANDEJA' : `COMPROBANTES · ${answer.total}`}
        </Text>
        {inbox && answer.total > 0 ? (
          <Badge size="sm" tone="warning" label={`${answer.total} por revisar`} />
        ) : null}
      </View>
      {answer.total === 0 ? (
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          {answer.caption}
        </Text>
      ) : null}
    </View>
  )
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
  const { colors, fonts, radii, spacing, typography } = useTheme()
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
    <View ref={ref} layout={{ gap: spacing.xs }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        {inbox ? (
          <View
            layout={{ width: spacing.sm, height: spacing.sm }}
            style={{
              cornerRadius: radii.full,
              background: tone === 'warning' ? colors.warning : colors.onSurfaceVariant,
            }}
          />
        ) : null}
        <Text
          {...typography.titleMd}
          color={colors.onSurface}
          layout={{ flex: 1 }}
          numberOfLines={2}
        >
          {row.title}
        </Text>
        <Text
          font={fonts.tabularBold}
          color={row.amount !== undefined ? colors.onSurface : colors.onSurfaceVariant}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
        >
          {amount}
        </Text>
      </View>
      <View
        layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}
      >
        <Badge label={status} tone={tone} size="sm" />
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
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
  const label = busy
    ? 'En proceso'
    : row.confidence === undefined
      ? 'Por revisar'
      : `OCR ${Math.round(row.confidence * 100)} %`
  return (
    <View layout={{ flexDirection: 'row', gap: spacing.md }}>
      <View
        layout={{
          width: 48,
          height: 62,
          overflow: 'hidden',
          alignItems: 'center',
          justifyContent: 'center',
        }}
        style={{ background: colors.surfaceContainerLow, cornerRadius: radii.sm }}
      >
        {image ? (
          <Image image={image} resizeMode="cover" layout={{ width: 48, height: 62 }} />
        ) : (
          <Icon
            name="receipt"
            resizeMode="contain"
            layout={{ width: 24, height: 24 }}
            style={{ tintColor: colors.onSurfaceVariant }}
          />
        )}
      </View>
      <View layout={{ flex: 1 }}>
        <RowFacts
          row={row}
          status={label}
          tone={busy ? 'neutral' : row.confidence !== undefined ? 'primary' : 'warning'}
        />
        {!busy && onOpen ? (
          <Button
            variant="ghost"
            size="sm"
            title="Revisar"
            accessibilityLabel={`Revisar comprobante: ${row.title}`}
            onPress={() => onOpen(row.id)}
            layout={{ alignSelf: 'flex-end' }}
          />
        ) : null}
      </View>
    </View>
  )
})

export function InboxAnswer({ answer, onOpenInbox }: InboxAnswerProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const total = visibleInboxTotal(answer.items)
  return (
    <Card layout={{ gap: spacing.md }}>
      <TriageHeader answer={answer} />
      {answer.items.map((row) => (
        <RowFacts
          key={row.id}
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
      ))}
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
            >
              {formatCOP(total)}
            </Text>
          </View>
        </>
      ) : null}
      {answer.total > 0 && onOpenInbox ? (
        <Button fullWidth variant="tonal" size="sm" title="Abrir bandeja" onPress={onOpenInbox} />
      ) : null}
    </Card>
  )
}

export function ReceiptsAnswer({ answer, onOpenReceipts, onOpenReceipt }: ReceiptsAnswerProps) {
  const { spacing } = useTheme()
  return (
    <Card layout={{ gap: spacing.md }}>
      <TriageHeader answer={answer} />
      {answer.items.map((row) => (
        <ReceiptRow key={row.id} row={row} onOpen={onOpenReceipt} />
      ))}
      {answer.total > 0 && onOpenReceipts ? (
        <Button
          fullWidth
          variant="tonal"
          size="sm"
          title="Ver comprobantes"
          onPress={onOpenReceipts}
        />
      ) : null}
    </Card>
  )
}
