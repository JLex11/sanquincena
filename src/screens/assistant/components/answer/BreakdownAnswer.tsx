import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { Fragment, memo, useRef, useState } from 'react'
import { Button, SegmentedControl } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../../components/ui/usePressFeedback'
import type { ChatAnswer, QueryScope } from '../../../../domain/chat/query/types'
import { formatCOP } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { breakdownQuickChips } from './answerChips'
import { EVENT_PREVIEW_COUNT, shareBarWidth, sharePercent } from './answerLabels'
import { AnswerAmount, AnswerDivider, ScopeBadge } from './answerParts'
import { useAnswerPulseEnabled } from './MetricAnswer'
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
  todayISO?: string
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

export function BreakdownAnswer({
  answer,
  todayISO,
  onSuggestion,
  onOpenFilter,
}: BreakdownAnswerProps) {
  const { colors, spacing, typography } = useTheme()
  const totalRef = useRef<ViewRef | null>(null)
  const pulseEnabled = useAnswerPulseEnabled()
  const [scopeTab, setScopeTab] = useState<BreakdownScopeTab>('paid')
  const [expanded, setExpanded] = useState(false)
  const quickChips = breakdownQuickChips(answer, todayISO)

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

  const { useValuePulse } =
    require('../../../../components/ui/useValuePulse') as typeof import('../../../../components/ui/useValuePulse')
  useValuePulse(totalRef, { value: totalLabel, enabled: pulseEnabled })
  useAccessibility(totalRef, `Total ${totalLabel}`, 'text', true, false, () => {})

  return (
    <View layout={{ gap: spacing.md }}>
      <View layout={{ gap: spacing.xs }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Text {...typography.titleLg} color={colors.onSurface} layout={{ flex: 1 }}>
            {answer.title}
          </Text>
          <ScopeBadge scope={activeScope} />
        </View>
        <View ref={totalRef}>
          <AnswerAmount label={totalLabel} negative={activeTotal < 0} />
        </View>
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          {activeCaption}
        </Text>
      </View>

      {secondary ? (
        <SegmentedControl options={SCOPE_TABS} value={scopeTab} onChange={setScopeTab} fullWidth />
      ) : null}

      {visibleRows.length > 0 ? (
        <View layout={{ gap: 0 }}>
          {visibleRows.map((row, index) => (
            <Fragment
              key={`${row.label}-${row.amount}-${row.filter.period?.startISO ?? ''}-${row.filter.period?.endISO ?? ''}`}
            >
              {index > 0 ? <AnswerDivider /> : null}
              <BreakdownRow row={row} onOpenFilter={onOpenFilter} />
            </Fragment>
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

      {canCollapse || (onSuggestion && quickChips.length > 0) ? (
        <View layout={{ gap: spacing.sm }}>
          <AnswerDivider />
          <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {onSuggestion
              ? quickChips.map((item) => (
                  <Button
                    key={item.label}
                    variant="subtle"
                    size="sm"
                    title={item.label}
                    accessibilityLabel={item.label}
                    onPress={() => onSuggestion(item.patch)}
                  />
                ))
              : null}
            {canCollapse ? (
              <Button
                variant="ghost"
                size="sm"
                title={expanded ? 'Ver menos' : `Ver todas (${activeRows.length})`}
                accessibilityLabel={
                  expanded
                    ? 'Ver menos categorías'
                    : `Ver todas las categorías: ${activeRows.length}`
                }
                onPress={() => setExpanded((value) => !value)}
              />
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  )
}
