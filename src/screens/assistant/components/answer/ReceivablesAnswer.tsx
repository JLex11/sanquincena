import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { Fragment, memo, useRef, useState } from 'react'
import { Icon } from '../../../../assets/icons'
import { Button } from '../../../../components/ui'
import { IconTile } from '../../../../components/ui/TabSurface'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { AnswerReceivableRow, ChatAnswer } from '../../../../domain/chat/query/types'
import { formatCOP, formatSpanishDate } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { EVENT_PREVIEW_COUNT } from './answerLabels'
import { AnswerAmount, AnswerDivider, MetaChip } from './answerParts'
import { useAnswerPulseEnabled } from './MetricAnswer'
import type { AnswerCollectReceivableHandler } from './types'

type ReceivablesAnswerData = Extract<ChatAnswer, { kind: 'receivables' }>

export interface ReceivablesAnswerProps {
  answer: ReceivablesAnswerData
  onCollectReceivable?: AnswerCollectReceivableHandler
}

/** Rows rendered before the inline "Ver todas" control expands the list. */
export function visibleReceivableRows<T>(rows: readonly T[], expanded: boolean): readonly T[] {
  return expanded ? rows : rows.slice(0, EVENT_PREVIEW_COUNT)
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
    <View
      ref={ref}
      layout={{
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: onCollectReceivable ? spacing.sm : spacing.md,
        paddingVertical: spacing.xs,
      }}
    >
      <IconTile icon="receivable" />
      <View layout={{ flex: 1, flexShrink: 1, gap: spacing.xxs }}>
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
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={1}
        >
          {`${row.title} · Esperado ${expectedLabel}`}
        </Text>
      </View>

      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 0 }}>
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

        {onCollectReceivable ? (
          <Button
            variant="icon"
            accessibilityLabel={`Revisar cobro: ${row.debtor}, ${row.title}`}
            onPress={() => onCollectReceivable(row)}
            leftIcon={
              <Icon
                name="arrow"
                resizeMode="contain"
                layout={{ width: 16, height: 16 }}
                style={{ tintColor: colors.primary }}
              />
            }
            layout={{ flexShrink: 0 }}
          />
        ) : null}
      </View>
    </View>
  )
})

export function ReceivablesAnswer({ answer, onCollectReceivable }: ReceivablesAnswerProps) {
  const { colors, spacing, typography } = useTheme()
  const totalRef = useRef<ViewRef | null>(null)
  const amountRef = useRef<ViewRef | null>(null)
  const pulseEnabled = useAnswerPulseEnabled()
  const [expanded, setExpanded] = useState(false)
  const canCollapse = answer.rows.length > EVENT_PREVIEW_COUNT
  const visibleRows = visibleReceivableRows(answer.rows, expanded)
  const totalLabel = formatCOP(answer.total)

  const { useValuePulse } =
    require('../../../../components/ui/useValuePulse') as typeof import('../../../../components/ui/useValuePulse')
  useValuePulse(amountRef, { value: totalLabel, enabled: pulseEnabled })
  useAccessibility(
    totalRef,
    `Total ${totalLabel}. ${answer.caption}`,
    'text',
    true,
    false,
    () => {},
  )

  return (
    <View layout={{ gap: spacing.md }}>
      <View ref={totalRef} layout={{ gap: spacing.xs }}>
        <View layout={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm }}>
          <View layout={{ flex: 1 }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleLg.fontSize}
              lineHeight={typography.titleLg.lineHeight}
              fontWeight={typography.titleLg.fontWeight}
              numberOfLines={2}
            >
              {answer.title}
            </Text>
          </View>
          <MetaChip label={answer.caption} />
        </View>
        <View ref={amountRef} layout={{ alignSelf: 'flex-start' }}>
          <AnswerAmount label={totalLabel} />
        </View>
      </View>

      {visibleRows.length > 0 ? (
        <View layout={{ gap: 0 }}>
          {visibleRows.map((row, index) => (
            <Fragment key={row.receivableId}>
              {index > 0 ? <AnswerDivider /> : null}
              <ReceivableRow row={row} onCollectReceivable={onCollectReceivable} />
            </Fragment>
          ))}
        </View>
      ) : null}

      {canCollapse ? (
        <Button
          variant="ghost"
          size="sm"
          title={expanded ? 'Ver menos' : `Ver todas (${answer.rows.length})`}
          accessibilityLabel={
            expanded
              ? 'Ver menos cobros pendientes'
              : `Ver todos los cobros pendientes: ${answer.rows.length}`
          }
          onPress={() => setExpanded((value) => !value)}
          layout={{ alignSelf: 'flex-start' }}
        />
      ) : null}
    </View>
  )
}
