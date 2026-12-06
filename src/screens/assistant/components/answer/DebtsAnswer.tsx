import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { memo, useRef } from 'react'
import { Button, Card } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { AnswerDebtRow, ChatAnswer } from '../../../../domain/chat/query/types'
import { formatCOP, formatSpanishDate } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { AnswerDivider } from './answerParts'
import type { AnswerPayDebtHandler } from './types'

type DebtsAnswerData = Extract<ChatAnswer, { kind: 'debts' }>

export interface DebtsAnswerProps {
  answer: DebtsAnswerData
  onPayDebt?: AnswerPayDebtHandler
}

const DebtRow = memo(function DebtRow({ row }: { row: AnswerDebtRow }) {
  const { colors, fonts, spacing, typography } = useTheme()
  const ref = useRef<ViewRef | null>(null)
  const balanceLabel = formatCOP(row.balance)
  const paymentLabel = formatCOP(row.monthlyPayment)
  const debtA11yLabel = `Deuda ${row.name}. Saldo ${balanceLabel}. Cuota mensual ${paymentLabel}.`

  useAccessibility(ref, debtA11yLabel, 'text', true, false, () => {})

  return (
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
      <Text
        color={colors.onSurface}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        fontWeight={typography.titleMd.fontWeight}
        numberOfLines={2}
        layout={{ flex: 1, flexShrink: 1 }}
      >
        {row.name}
      </Text>

      <View layout={{ alignItems: 'flex-end', gap: spacing.xxs, flexShrink: 0 }}>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.labelSm.fontSize}
          lineHeight={typography.labelSm.lineHeight}
          fontWeight={typography.labelSm.fontWeight}
          numberOfLines={1}
        >
          Saldo
        </Text>
        <Text
          color={colors.onSurface}
          font={fonts.tabularBold}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          numberOfLines={1}
        >
          {balanceLabel}
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.labelSm.fontSize}
          lineHeight={typography.labelSm.lineHeight}
          fontWeight={typography.labelSm.fontWeight}
          numberOfLines={1}
        >
          {`Cuota ${paymentLabel}`}
        </Text>
      </View>
    </View>
  )
})

export function DebtsAnswer({ answer, onPayDebt }: DebtsAnswerProps) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const totalRef = useRef<ViewRef | null>(null)
  const nextPaymentRef = useRef<ViewRef | null>(null)
  const totalLabel = formatCOP(answer.total)
  const nextPayment = answer.nextPayment
  const nextPaymentDate = nextPayment ? formatSpanishDate(nextPayment.dateISO, 'medium') : undefined

  useAccessibility(
    totalRef,
    `Total ${totalLabel}. ${answer.caption}`,
    'text',
    true,
    false,
    () => {},
  )
  useAccessibility(
    nextPaymentRef,
    nextPayment && nextPaymentDate
      ? `Próximo pago: ${nextPayment.debtName}, ${nextPaymentDate}, ${formatCOP(nextPayment.amount)}.`
      : undefined,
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
          color={answer.total < 0 ? colors.error : colors.onSurface}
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
            <View key={row.debtId} layout={{ gap: 0 }}>
              {index > 0 ? <AnswerDivider /> : null}
              <DebtRow row={row} />
            </View>
          ))}
        </View>
      ) : null}

      {nextPayment && nextPaymentDate ? (
        <View
          layout={{ gap: spacing.xs, padding: spacing.md }}
          style={{ background: colors.surfaceContainerLow, cornerRadius: radii.md }}
        >
          <View ref={nextPaymentRef} layout={{ gap: spacing.xs }}>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
              numberOfLines={1}
            >
              Próximo pago
            </Text>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              fontWeight={typography.titleMd.fontWeight}
              numberOfLines={1}
            >
              {nextPayment.debtName}
            </Text>
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: spacing.sm,
              }}
            >
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
                numberOfLines={1}
              >
                {nextPaymentDate}
              </Text>
              <Text
                color={colors.onSurface}
                font={fonts.tabularBold}
                fontSize={typography.bodyMd.fontSize}
                lineHeight={typography.bodyMd.lineHeight}
                numberOfLines={1}
              >
                {formatCOP(nextPayment.amount)}
              </Text>
            </View>
          </View>
          {onPayDebt ? (
            <Button
              variant="ghost"
              size="sm"
              title="Pagar cuota"
              accessibilityLabel={`Pagar cuota: ${nextPayment.debtName}`}
              onPress={() => onPayDebt(nextPayment.debtId, nextPayment.dateISO)}
              layout={{ alignSelf: 'flex-end' }}
            />
          ) : null}
        </View>
      ) : null}
    </Card>
  )
}
