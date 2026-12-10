import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { memo, useRef } from 'react'
import { Button, Card } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { AnswerTriageRow, ChatAnswer } from '../../../../domain/chat/query/types'
import { formatCOP, formatSpanishDate } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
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

function statusLabel(status: string): string {
  switch (status) {
    case 'review':
      return 'Requiere revisión'
    case 'queued':
    case 'processing':
      return 'En proceso'
    default:
      return 'Por revisar'
  }
}

const TriageRow = memo(function TriageRow({
  row,
  onOpenReceipt,
}: {
  row: AnswerTriageRow
  onOpenReceipt?: (itemId: string) => void
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  const ref = useRef<ViewRef | null>(null)
  const dateLabel = formatSpanishDate(row.dateISO, 'medium')
  const amountLabel = row.amount !== undefined ? formatCOP(row.amount) : 'Sin monto'
  useAccessibility(
    ref,
    `${row.title}. ${dateLabel}. ${statusLabel(row.status)}. Monto ${amountLabel}.`,
    'text',
    true,
    false,
    () => {},
  )
  return (
    <View layout={{ gap: spacing.xs }}>
      <View
        ref={ref}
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
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            numberOfLines={1}
          >
            {row.title}
          </Text>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
            numberOfLines={1}
          >
            {`${dateLabel} · ${statusLabel(row.status)}`}
          </Text>
        </View>
        <Text
          color={colors.onSurface}
          font={fonts.tabularBold}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          numberOfLines={1}
          layout={{ flexShrink: 0 }}
        >
          {amountLabel}
        </Text>
      </View>
      {onOpenReceipt ? (
        <Button
          variant="ghost"
          size="sm"
          title="Revisar"
          accessibilityLabel={`Revisar comprobante: ${row.title}`}
          onPress={() => onOpenReceipt(row.id)}
          layout={{ alignSelf: 'flex-end' }}
        />
      ) : null}
    </View>
  )
})

function TriageCard({
  title,
  caption,
  items,
  hasMore,
  total,
  ctaTitle,
  onCta,
  onOpenReceipt,
}: {
  title: string
  caption: string
  items: AnswerTriageRow[]
  hasMore: boolean
  total: number
  ctaTitle?: string
  onCta?: () => void
  onOpenReceipt?: (itemId: string) => void
}) {
  const { colors, spacing, typography } = useTheme()
  const captionRef = useRef<ViewRef | null>(null)
  useAccessibility(captionRef, `${title}. ${caption}`, 'text', true, false, () => {})
  return (
    <Card variant="surface" layout={{ gap: spacing.md }}>
      <Text
        color={colors.onSurface}
        fontSize={typography.titleLg.fontSize}
        lineHeight={typography.titleLg.lineHeight}
        fontWeight={typography.titleLg.fontWeight}
        numberOfLines={2}
      >
        {title}
      </Text>
      <View ref={captionRef}>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={2}
        >
          {caption}
        </Text>
      </View>
      {items.length > 0 ? (
        <View layout={{ gap: 0 }}>
          {items.map((row, index) => (
            <View key={row.id} layout={{ gap: 0 }}>
              {index > 0 ? <AnswerDivider /> : null}
              <TriageRow row={row} onOpenReceipt={onOpenReceipt} />
            </View>
          ))}
        </View>
      ) : null}
      {hasMore ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={1}
        >
          {`Y ${total - items.length} más en la lista.`}
        </Text>
      ) : null}
      {ctaTitle && onCta ? (
        <Button
          variant="ghost"
          size="sm"
          title={ctaTitle}
          accessibilityLabel={ctaTitle}
          onPress={onCta}
          layout={{ alignSelf: 'flex-start' }}
        />
      ) : null}
    </Card>
  )
}

/** Pending bank-message inbox items; the CTA opens the live Bandeja sheet. */
export function InboxAnswer({ answer, onOpenInbox }: InboxAnswerProps) {
  return (
    <TriageCard
      title={answer.title}
      caption={answer.caption}
      items={answer.items}
      hasMore={answer.hasMore}
      total={answer.total}
      {...(answer.total > 0 && onOpenInbox
        ? { ctaTitle: 'Abrir bandeja', onCta: onOpenInbox }
        : {})}
    />
  )
}

/** Pending receipt scans; rows and CTA open the live review flow. */
export function ReceiptsAnswer({ answer, onOpenReceipts, onOpenReceipt }: ReceiptsAnswerProps) {
  return (
    <TriageCard
      title={answer.title}
      caption={answer.caption}
      items={answer.items}
      hasMore={answer.hasMore}
      total={answer.total}
      onOpenReceipt={onOpenReceipt}
      {...(answer.total > 0 && onOpenReceipts
        ? { ctaTitle: 'Ver comprobantes', onCta: onOpenReceipts }
        : {})}
    />
  )
}
