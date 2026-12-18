import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useRef } from 'react'
import { Icon } from '../../../../assets/icons'
import { Button } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { ChatAnswer } from '../../../../domain/chat/query/types'
import { formatCOP, formatSpanishDate } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { AnswerAmount, AnswerDivider } from './answerParts'
import { ProjectionSparkline } from './ProjectionSparkline'

type ProjectionAnswerData = Extract<ChatAnswer, { kind: 'projection' }>

export interface ProjectionAnswerProps {
  answer: ProjectionAnswerData
  onOpenWhatIf?: () => void
  onOpenPlan?: () => void
}

export function ProjectionAnswer({ answer, onOpenWhatIf, onOpenPlan }: ProjectionAnswerProps) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const summaryRef = useRef<ViewRef | null>(null)

  const endBalanceLabel = formatCOP(answer.endBalance)
  const endDateLabel = formatSpanishDate(answer.endDateISO, 'medium')
  const lowestLabel = formatCOP(answer.lowest.total)
  const lowestDateLabel = formatSpanishDate(answer.lowest.dateISO, 'medium')

  useAccessibility(
    summaryRef,
    `${answer.title}. Saldo proyectado al ${endDateLabel}: ${endBalanceLabel}. Punto más bajo: ${lowestLabel} el ${lowestDateLabel}.`,
    'text',
    true,
    false,
    () => {},
  )

  return (
    <View layout={{ gap: spacing.md }}>
      <View ref={summaryRef} layout={{ gap: spacing.xs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.titleLg.fontSize}
          lineHeight={typography.titleLg.lineHeight}
          fontWeight={typography.titleLg.fontWeight}
          numberOfLines={2}
        >
          {answer.title}
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.labelMd.fontSize}
          lineHeight={typography.labelMd.lineHeight}
          fontWeight={typography.labelMd.fontWeight}
          numberOfLines={1}
        >
          {`Saldo proyectado al ${endDateLabel}`}
        </Text>
        <AnswerAmount label={endBalanceLabel} negative={answer.endBalance < 0} />
      </View>

      <ProjectionSparkline points={answer.points} />

      <View layout={{ gap: 0 }}>
        <AnswerDivider />
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.md,
            paddingVertical: spacing.sm,
          }}
        >
          <View layout={{ flex: 1, gap: spacing.xxs }}>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
              numberOfLines={1}
            >
              Punto más bajo
            </Text>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
              numberOfLines={1}
            >
              {lowestDateLabel}
            </Text>
          </View>
          <Text
            color={answer.lowest.total < 0 ? colors.error : colors.onSurface}
            font={fonts.tabularBold}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            numberOfLines={1}
          >
            {lowestLabel}
          </Text>
        </View>
      </View>

      {answer.breaches > 0 ? (
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: spacing.sm,
            padding: spacing.md,
          }}
          style={{ background: colors.warningContainer, cornerRadius: radii.md }}
        >
          <Icon
            name="alert"
            resizeMode="contain"
            layout={{ width: 16, height: 16, marginTop: 1 }}
            style={{ tintColor: colors.onWarningContainer }}
          />
          <Text
            color={colors.onWarningContainer}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
            numberOfLines={3}
            layout={{ flexShrink: 1 }}
          >
            {answer.breaches === 1
              ? 'El saldo queda 1 día por debajo del piso.'
              : `El saldo queda ${answer.breaches} días por debajo del piso.`}
          </Text>
        </View>
      ) : null}

      {onOpenWhatIf || onOpenPlan ? (
        <View layout={{ gap: spacing.sm }}>
          <AnswerDivider />
          <View
            layout={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: spacing.sm,
            }}
          >
            {onOpenWhatIf ? (
              <Button
                variant="ghost"
                size="sm"
                title="Simular un cambio"
                accessibilityLabel="Simular un cambio en el saldo proyectado"
                onPress={onOpenWhatIf}
              />
            ) : null}
            {onOpenPlan ? (
              <Button
                variant="ghost"
                size="sm"
                title="Ver en Plan"
                accessibilityLabel="Ver proyección en Plan"
                onPress={onOpenPlan}
              />
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  )
}
