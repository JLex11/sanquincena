import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { memo, useRef, useState } from 'react'
import { Button, Card } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { AnswerReceivableRow, ChatAnswer } from '../../../../domain/chat/query/types'
import { formatCOP, formatSpanishDate } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { EVENT_PREVIEW_COUNT } from './answerLabels'
import { AnswerDivider, MetaChip } from './answerParts'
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
        gap: spacing.md,
        paddingVertical: spacing.xs,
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
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={1}
        >
          {`${row.title} · Esperado ${expectedLabel}`}
        </Text>
      </View>

      <View layout={{ alignItems: 'flex-end', gap: spacing.xs, flexShrink: 0 }}>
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
            variant="ghost"
            size="sm"
            title="Marcar cobrado"
            accessibilityLabel={`Marcar como cobrado: ${row.debtor}, ${row.title}`}
            onPress={() => onCollectReceivable(row)}
          />
        ) : null}
      </View>
    </View>
  )
})

export function ReceivablesAnswer({ answer, onCollectReceivable }: ReceivablesAnswerProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const totalRef = useRef<ViewRef | null>(null)
  const [expanded, setExpanded] = useState(false)
  const canCollapse = answer.rows.length > EVENT_PREVIEW_COUNT
  const visibleRows = visibleReceivableRows(answer.rows, expanded)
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
        <Text
          color={colors.onSurface}
          font={fonts.tabularBold}
          fontSize={typography.headlineLg.fontSize}
          lineHeight={typography.headlineLg.lineHeight}
          numberOfLines={1}
        >
          {totalLabel}
        </Text>
      </View>

      {visibleRows.length > 0 ? (
        <View layout={{ gap: 0 }}>
          {visibleRows.map((row, index) => (
            <View key={row.receivableId} layout={{ gap: 0 }}>
              {index > 0 ? <AnswerDivider /> : null}
              <ReceivableRow row={row} onCollectReceivable={onCollectReceivable} />
            </View>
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
    </Card>
  )
}
