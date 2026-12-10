import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { memo, useRef, useState } from 'react'
import { Button, Card, SegmentedControl } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../../components/ui/usePressFeedback'
import type { ChatAnswer, QueryScope } from '../../../../domain/chat/query/types'
import { formatCOP } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { EVENT_PREVIEW_COUNT, shareBarWidth, sharePercent } from './answerLabels'
import { AnswerDivider, ScopeBadge } from './answerParts'
import type { AnswerFilterHandler, AnswerHandlers } from './types'

type BreakdownAnswerData = Extract<ChatAnswer, { kind: 'breakdown' }>
type BreakdownRowData = BreakdownAnswerData['rows'][number]
type BreakdownScopeTab = 'paid' | 'registered'

const SCOPE_TABS = [
  { value: 'paid', label: 'Pagado' },
  { value: 'registered', label: 'Registrado' },
] as const

export interface BreakdownAnswerProps extends AnswerHandlers {
  answer: BreakdownAnswerData
}

/** Rows rendered before the inline "Ver todas" control expands the list. */
export function visibleBreakdownRows<T>(rows: readonly T[], expanded: boolean): readonly T[] {
  return expanded ? rows : rows.slice(0, EVENT_PREVIEW_COUNT)
}

interface BreakdownRowProps {
  row: BreakdownRowData
  onOpenFilter?: AnswerFilterHandler
}

const BreakdownRow = memo(function BreakdownRow({ row, onOpenFilter }: BreakdownRowProps) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const percent = sharePercent(row.share)
  const amountLabel = formatCOP(row.amount)
  const { viewRef, gestureRecognizers } = usePressFeedback({
    enabled: Boolean(onOpenFilter),
    onPress: () => onOpenFilter?.(row.filter),
    pressedScale: 0.985,
  })
  useAccessibility(
    viewRef,
    `${row.label}. ${amountLabel}. ${percent}% del total`,
    onOpenFilter ? 'button' : 'text',
    Boolean(onOpenFilter),
    false,
    () => onOpenFilter?.(row.filter),
  )

  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled={Boolean(onOpenFilter)}
      layout={{
        minHeight: 44,
        justifyContent: 'center',
        gap: spacing.xs,
        paddingVertical: spacing.xs,
      }}
    >
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          numberOfLines={1}
          layout={{ flex: 1, flexShrink: 1 }}
        >
          {row.label}
        </Text>
        <Text
          color={colors.onSurface}
          font={fonts.tabularBold}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
          numberOfLines={1}
        >
          {amountLabel}
        </Text>
      </View>

      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <View
          layout={{ flex: 1, height: spacing.xs, overflow: 'hidden' }}
          style={{ background: colors.surfaceContainer, cornerRadius: radii.full }}
        >
          <View
            layout={{ width: shareBarWidth(row.share), height: spacing.xs }}
            style={{ background: colors.primary, cornerRadius: radii.full }}
          />
        </View>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.labelSm.fontSize}
          lineHeight={typography.labelSm.lineHeight}
          fontWeight={typography.labelSm.fontWeight}
          numberOfLines={1}
        >
          {`${percent}%`}
        </Text>
      </View>
    </View>
  )
})

export function BreakdownAnswer({ answer, onOpenFilter }: BreakdownAnswerProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const totalRef = useRef<ViewRef | null>(null)
  const [scopeTab, setScopeTab] = useState<BreakdownScopeTab>('paid')
  const [expanded, setExpanded] = useState(false)

  const secondary = answer.secondary
  const activeSet = secondary && scopeTab === 'registered' ? secondary : undefined
  const activeTotal = activeSet ? activeSet.total : answer.total
  const activeRows = activeSet ? activeSet.rows : answer.rows
  const activeCaption = activeSet ? activeSet.caption : answer.caption
  const activeFootnote = activeSet ? (activeSet.footnote ?? answer.footnote) : answer.footnote
  const activeScope: QueryScope = secondary
    ? scopeTab === 'registered'
      ? secondary.scope
      : 'paid'
    : answer.scope
  const canCollapse = activeRows.length > EVENT_PREVIEW_COUNT
  const visibleRows = visibleBreakdownRows(activeRows, expanded)
  const totalLabel = formatCOP(activeTotal)

  useAccessibility(totalRef, `Total ${totalLabel}`, 'text', true, false, () => {})

  return (
    <Card variant="surface" layout={{ gap: spacing.md }}>
      <View layout={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm }}>
        <View layout={{ flex: 1, gap: spacing.xs }}>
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
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
            numberOfLines={1}
          >
            {activeCaption}
          </Text>
        </View>
        <View ref={totalRef} layout={{ alignItems: 'flex-end', gap: spacing.xs, flexShrink: 0 }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            fontWeight={typography.labelSm.fontWeight}
            numberOfLines={1}
          >
            Total
          </Text>
          <Text
            color={activeTotal < 0 ? colors.error : colors.onSurface}
            font={fonts.tabularBold}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            numberOfLines={1}
          >
            {totalLabel}
          </Text>
          <ScopeBadge scope={activeScope} />
        </View>
      </View>

      {secondary ? (
        <SegmentedControl options={SCOPE_TABS} value={scopeTab} onChange={setScopeTab} fullWidth />
      ) : null}

      {visibleRows.length > 0 ? (
        <View layout={{ gap: 0 }}>
          {visibleRows.map((row, index) => (
            <View
              key={`${row.label}-${row.amount}-${row.filter.period?.startISO ?? ''}-${row.filter.period?.endISO ?? ''}`}
              layout={{ gap: 0 }}
            >
              {index > 0 ? <AnswerDivider /> : null}
              <BreakdownRow row={row} onOpenFilter={onOpenFilter} />
            </View>
          ))}
        </View>
      ) : null}

      {activeFootnote ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={2}
        >
          {activeFootnote}
        </Text>
      ) : null}

      {canCollapse ? (
        <Button
          variant="ghost"
          size="sm"
          title={expanded ? 'Ver menos' : `Ver todas (${activeRows.length})`}
          accessibilityLabel={
            expanded ? 'Ver menos categorías' : `Ver todas las categorías: ${activeRows.length}`
          }
          onPress={() => setExpanded((value) => !value)}
          layout={{ alignSelf: 'flex-start' }}
        />
      ) : null}
    </Card>
  )
}
