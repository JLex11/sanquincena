import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { Fragment, memo, useMemo, useRef, useState } from 'react'
import { Button, SegmentedControl } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../../components/ui/usePressFeedback'
import type { ChatAnswer, QueryScope } from '../../../../domain/chat/query/types'
import { formatCOP } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { ExpandableRows } from '../ExpandableRows'
import { breakdownQuickChips } from './answerChips'
import { EVENT_PREVIEW_COUNT, sharePercent } from './answerLabels'
import {
  AnswerAmount,
  AnswerDivider,
  AnswerFooter,
  AnswerFrame,
  answerSharePalette,
  ScopeBadge,
  ShareDot,
  StackedShareBar,
} from './answerParts'
import { useAnswerPulseEnabled } from './MetricAnswer'
import type { AnswerFilterHandler, AnswerHandlers } from './types'

type BreakdownAnswerData = Extract<ChatAnswer, { kind: 'breakdown' }>
type BreakdownRowData = BreakdownAnswerData['rows'][number]
type BreakdownScopeTab = 'paid' | 'registered'

const SCOPE_TABS = [
  { value: 'paid', label: 'Pagado' },
  { value: 'registered', label: 'Registrado' },
] as const

const MAX_BAR_SLICES = 4

export interface BreakdownAnswerProps extends AnswerHandlers {
  answer: BreakdownAnswerData
  todayISO?: string
}

interface BreakdownRowProps {
  row: BreakdownRowData
  dotColor: string
  onOpenFilter?: AnswerFilterHandler
}

const BreakdownRow = memo(function BreakdownRow({
  row,
  dotColor,
  onOpenFilter,
}: BreakdownRowProps) {
  const { colors, fonts, spacing, typography } = useTheme()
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
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        paddingVertical: spacing.xs,
      }}
    >
      <ShareDot color={dotColor} />
      <Text
        color={colors.onSurface}
        fontSize={typography.bodyMd.fontSize}
        lineHeight={typography.bodyMd.lineHeight}
        fontWeight={typography.bodyMd.fontWeight}
        numberOfLines={1}
        layout={{ flex: 1, flexShrink: 1 }}
      >
        {row.label}
      </Text>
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
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.labelSm.fontSize}
        lineHeight={typography.labelSm.lineHeight}
        fontWeight={typography.labelSm.fontWeight}
        numberOfLines={1}
        textAlign="end"
        layout={{ minWidth: 34, flexShrink: 0 }}
      >
        {`${percent}%`}
      </Text>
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
  const totalLabel = formatCOP(activeTotal)
  const palette = answerSharePalette(colors)

  const barSegments = useMemo(() => {
    const top = activeRows.slice(0, MAX_BAR_SLICES).map((row, index) => ({
      key: `${row.label}-${index}`,
      share: row.share,
      color: palette[index % (palette.length - 1)],
    }))
    const tailShare = activeRows
      .slice(MAX_BAR_SLICES)
      .reduce((sum, row) => sum + (Number.isFinite(row.share) && row.share > 0 ? row.share : 0), 0)
    if (tailShare > 0) {
      top.push({ key: '__rest__', share: tailShare, color: colors.onSurfaceVariant })
    }
    return top
  }, [activeRows, colors.onSurfaceVariant, palette])

  const { useValuePulse } =
    require('../../../../components/ui/useValuePulse') as typeof import('../../../../components/ui/useValuePulse')
  useValuePulse(totalRef, { value: totalLabel, enabled: pulseEnabled })
  useAccessibility(totalRef, `Total ${totalLabel}`, 'text', true, false, () => {})

  return (
    <AnswerFrame title={answer.title} trailing={<ScopeBadge scope={activeScope} />}>
      <View layout={{ gap: spacing.xxs }}>
        {activeCaption ? (
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            {activeCaption}
          </Text>
        ) : null}
        <View
          ref={totalRef}
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.sm,
          }}
        >
          <AnswerAmount label={totalLabel} negative={activeTotal < 0} />
          {activeRows.length > 0 ? (
            <Text {...typography.labelMd} color={colors.onSurfaceVariant} numberOfLines={1}>
              100%
            </Text>
          ) : null}
        </View>
      </View>

      {secondary ? (
        <SegmentedControl options={SCOPE_TABS} value={scopeTab} onChange={setScopeTab} fullWidth />
      ) : null}

      {activeRows.length > 0 ? <StackedShareBar segments={barSegments} height={12} /> : null}

      <ExpandableRows
        rows={activeRows}
        limit={EVENT_PREVIEW_COUNT}
        expanded={expanded}
        renderRow={(row, index) => (
          <Fragment
            key={`${row.label}-${row.amount}-${row.filter.period?.startISO ?? ''}-${row.filter.period?.endISO ?? ''}`}
          >
            {index > 0 ? <AnswerDivider /> : null}
            <BreakdownRow
              row={row}
              dotColor={
                index < MAX_BAR_SLICES
                  ? palette[index % (palette.length - 1)]
                  : colors.onSurfaceVariant
              }
              onOpenFilter={onOpenFilter}
            />
          </Fragment>
        )}
      />

      {activeFootnote ? (
        <Text {...typography.bodySm} color={colors.onSurfaceVariant} numberOfLines={2}>
          {activeFootnote}
        </Text>
      ) : null}

      {canCollapse || (onSuggestion && quickChips.length > 0) ? (
        <AnswerFooter>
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
                expanded ? 'Ver menos categorías' : `Ver todas las categorías: ${activeRows.length}`
              }
              onPress={() => setExpanded((value) => !value)}
            />
          ) : null}
        </AnswerFooter>
      ) : null}
    </AnswerFrame>
  )
}
