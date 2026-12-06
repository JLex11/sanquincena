import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { memo, useRef } from 'react'
import { Button, Card } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { AnswerReceivableRow, ChatAnswer } from '../../../../domain/chat/query/types'
import { formatCOP, formatSpanishDate } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { AnswerDivider } from './answerParts'
import type { AnswerCollectReceivableHandler } from './types'

type ReceivablesAnswerData = Extract<ChatAnswer, { kind: 'receivables' }>

export interface ReceivablesAnswerProps {
  answer: ReceivablesAnswerData
  onCollectReceivable?: AnswerCollectReceivableHandler
}

const ReceivableRow = memo(function ReceivableRow({
  row,
  onCollectReceivable,
}: {
  row: AnswerReceivableRow
  onCollectReceivable?: AnswerCollectReceivableHandler
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  const ref = useRef<ViewRef | null>(null)
  const amountLabel = formatCOP(row.amount)
  const expectedLabel = formatSpanishDate(row.expectedDateISO, 'medium')
  const receivableA11yLabel = `Por cobrar a ${row.debtor}. ${row.title}. Fecha esperada ${expectedLabel}. Monto ${amountLabel}.`

  useAccessibility(ref, receivableA11yLabel, 'text', true, false, () => {})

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
            {row.debtor}
          </Text>
          <Text
            color={colors.onSurface}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
            numberOfLines={1}
          >
            {row.title}
          </Text>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            fontWeight={typography.labelSm.fontWeight}
            numberOfLines={1}
          >
            {`Esperado ${expectedLabel}`}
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

      {onCollectReceivable ? (
        <Button
          variant="ghost"
          size="sm"
          title="Marcar cobrado"
          accessibilityLabel={`Marcar como cobrado: ${row.debtor}, ${row.title}`}
          onPress={() => onCollectReceivable(row)}
          layout={{ alignSelf: 'flex-end' }}
        />
      ) : null}
    </View>
  )
})

export function ReceivablesAnswer({ answer, onCollectReceivable }: ReceivablesAnswerProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const totalRef = useRef<ViewRef | null>(null)
  const totalLabel = formatCOP(answer.total)

  useAccessibility(
    totalRef,
    `Total ${totalLabel}. ${answer.caption}`,
    'text',
    true,
    false,
    () => {},
  )

  return (
    <Card variant="surface" layout={{ gap: spacing.md }}>
      <Text
        color={colors.onSurface}
        fontSize={typography.titleLg.fontSize}
        lineHeight={typography.titleLg.lineHeight}
        fontWeight={typography.titleLg.fontWeight}
        numberOfLines={2}
      >
        {answer.title}
      </Text>

      <View ref={totalRef} layout={{ gap: spacing.xs }}>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.labelMd.fontSize}
          lineHeight={typography.labelMd.lineHeight}
          fontWeight={typography.labelMd.fontWeight}
          numberOfLines={1}
        >
          Total
        </Text>
        <Text
          color={colors.onSurface}
          font={fonts.tabularBold}
          fontSize={typography.headlineLg.fontSize}
          lineHeight={typography.headlineLg.lineHeight}
          numberOfLines={1}
        >
          {totalLabel}
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={2}
        >
          {answer.caption}
        </Text>
      </View>

      {answer.rows.length > 0 ? (
        <View layout={{ gap: 0 }}>
          {answer.rows.map((row, index) => (
            <View key={row.receivableId} layout={{ gap: 0 }}>
              {index > 0 ? <AnswerDivider /> : null}
              <ReceivableRow row={row} onCollectReceivable={onCollectReceivable} />
            </View>
          ))}
        </View>
      ) : null}
    </Card>
  )
}
