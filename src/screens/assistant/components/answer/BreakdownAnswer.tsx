import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { Fragment, memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Badge, Button, EnteringView, SegmentedControl } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../../components/ui/usePressFeedback'
import type { ChatAnswer, QueryScope } from '../../../../domain/chat/query/types'
import { formatCOP } from '../../../../domain/format'
import { hapticSelection } from '../../../../native/haptics'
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
import type { AnswerFilterHandler, AnswerHandlers, AnswerSuggestionHandler } from './types'

type BreakdownAnswerData = Extract<ChatAnswer, { kind: 'breakdown' }>
type BreakdownRowData = BreakdownAnswerData['rows'][number]
type BreakdownScopeTab = 'paid' | 'registered'
type BreakdownGroupingTab = 'category' | 'merchant'

const SCOPE_TABS = [
  { value: 'paid', label: 'Pagado' },
  { value: 'registered', label: 'Registrado' },
] as const

const GROUPING_TABS = [
  { value: 'category', label: 'Categorías' },
  { value: 'merchant', label: 'Comercios' },
] as const

const MAX_BAR_SLICES = 4

export interface BreakdownAnswerProps extends AnswerHandlers {
  answer: BreakdownAnswerData
  todayISO?: string
}

function rowDeltaBadge(
  percent: number,
  kind: 'income' | 'expense' | undefined,
): { label: string; tone: 'warning' | 'primary' | 'neutral' } {
  if (percent === 0) return { label: 'Sin cambio vs ant.', tone: 'neutral' }
  const arrow = percent > 0 ? '↑ ' : '↓ '
  const warning = kind === 'expense' ? percent > 0 : kind === 'income' ? percent < 0 : false
  return {
    label: `${arrow}${percent > 0 ? '+' : ''}${percent}% vs ant.`,
    tone: kind ? (warning ? 'warning' : 'primary') : 'neutral',
  }
}

interface BreakdownRowProps {
  row: BreakdownRowData
  dotColor: string
  selected: boolean
  dimmed: boolean
  activeGrouping: BreakdownGroupingTab
  onToggle: () => void
  onOpenFilter?: AnswerFilterHandler
  onSuggestion?: AnswerSuggestionHandler
}

const BreakdownRow = memo(function BreakdownRow({
  row,
  dotColor,
  selected,
  dimmed,
  activeGrouping,
  onToggle,
  onOpenFilter,
  onSuggestion,
}: BreakdownRowProps) {
  const { colors, fonts, motion, spacing, typography } = useTheme()
  const percent = sharePercent(row.share)
  const amountLabel = formatCOP(row.amount)
  const { viewRef, gestureRecognizers } = usePressFeedback({
    enabled: true,
    onPress: onToggle,
    pressedScale: 0.985,
  })
  useAccessibility(
    viewRef,
    `${row.label}. ${amountLabel}. ${percent}% del total${selected ? '. Seleccionado' : ''}`,
    'button',
    true,
    selected,
    onToggle,
  )

  const countLabel =
    row.count !== undefined ? (row.count === 1 ? '1 mov.' : `${row.count} mov.`) : undefined
  const averageLabel = row.average !== undefined ? `Prom. ${formatCOP(row.average)}` : undefined
  const deltaInfo =
    row.previousDeltaPercent !== undefined && row.previousDeltaPercent !== null
      ? rowDeltaBadge(row.previousDeltaPercent, row.filter.kind)
      : undefined
  const showDetailStrip = selected
  const canOpenMerchants = Boolean(
    onSuggestion && activeGrouping === 'category' && row.filter.category,
  )

  return (
    <View layout={{ gap: spacing.xs }} style={{ opacity: dimmed ? 0.55 : 1 }}>
      <View
        ref={viewRef}
        gestureRecognizers={gestureRecognizers}
        isUserInteractionEnabled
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
          fontWeight={selected ? 'semibold' : typography.bodyMd.fontWeight}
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
          color={selected ? colors.onSurface : colors.onSurfaceVariant}
          fontSize={typography.labelSm.fontSize}
          lineHeight={typography.labelSm.lineHeight}
          fontWeight={selected ? 'semibold' : typography.labelSm.fontWeight}
          numberOfLines={1}
          textAlign="end"
          layout={{ minWidth: 34, flexShrink: 0 }}
        >
          {`${percent}%`}
        </Text>
      </View>

      {showDetailStrip ? (
        <EnteringView offsetY={4} duration={motion.stateChange}>
          <View layout={{ gap: spacing.xs, paddingLeft: spacing.lg, paddingBottom: spacing.xs }}>
            {countLabel || averageLabel || deltaInfo ? (
              <View
                layout={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: spacing.xs,
                }}
              >
                {countLabel || averageLabel ? (
                  <Text {...typography.labelSm} color={colors.onSurfaceVariant} numberOfLines={1}>
                    {[countLabel, averageLabel].filter(Boolean).join(' · ')}
                  </Text>
                ) : null}
                {deltaInfo ? (
                  <Badge label={deltaInfo.label} tone={deltaInfo.tone} size="sm" />
                ) : null}
              </View>
            ) : null}
            {onOpenFilter || canOpenMerchants ? (
              <View
                layout={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: spacing.sm,
                }}
              >
                {canOpenMerchants && onSuggestion && row.filter.category ? (
                  <Button
                    variant="subtle"
                    size="sm"
                    title="Ver comercios"
                    accessibilityLabel={`Ver comercios en ${row.filter.category}`}
                    onPress={() =>
                      onSuggestion({
                        kind: 'breakdown',
                        grouping: 'merchant',
                        category: row.filter.category,
                        compare: undefined,
                        comparePeriod: undefined,
                      })
                    }
                  />
                ) : null}
                {onOpenFilter ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    title="Ver en Línea temporal"
                    accessibilityLabel={`Ver movimientos de ${row.label} en Línea temporal`}
                    onPress={() => onOpenFilter(row.filter)}
                  />
                ) : null}
              </View>
            ) : null}
          </View>
        </EnteringView>
      ) : null}
    </View>
  )
})

export function BreakdownAnswer({
  answer,
  todayISO,
  onSuggestion,
  onOpenFilter,
}: BreakdownAnswerProps) {
  const { colors, motion, reducedMotion, spacing, typography } = useTheme()
  const totalRef = useRef<ViewRef | null>(null)
  const rowsRef = useRef<ViewRef | null>(null)
  const tabKeyRef = useRef<string | null>(null)
  const pulseEnabled = useAnswerPulseEnabled()
  const [scopeTab, setScopeTab] = useState<BreakdownScopeTab>('paid')
  const [groupingTab, setGroupingTab] = useState<BreakdownGroupingTab>(
    answer.grouping ?? 'category',
  )
  const [selectedRowKey, setSelectedRowKey] = useState<string | undefined>(undefined)
  const [expanded, setExpanded] = useState(false)
  const quickChips = breakdownQuickChips(answer, todayISO)
  const tabKey = `${groupingTab}:${scopeTab}`

  useLayoutEffect(() => {
    if (tabKeyRef.current === null) {
      tabKeyRef.current = tabKey
      return
    }
    if (tabKeyRef.current === tabKey) return
    tabKeyRef.current = tabKey
    const view = rowsRef.current
    if (!view || reducedMotion) return
    view.opacity = 0.4
    view.setTranslation(0, 4, 0)
    view
      .animate(motion.stateChange, motion.curve, () => {
        view.opacity = 1
        view.setTranslation(0, 0, 0)
      })
      .startAnimation()
  }, [motion.curve, motion.stateChange, reducedMotion, tabKey])

  const handleScopeChange = useCallback((next: BreakdownScopeTab) => {
    setScopeTab(next)
    setSelectedRowKey(undefined)
    setExpanded(false)
  }, [])

  const handleGroupingChange = useCallback((next: BreakdownGroupingTab) => {
    setGroupingTab(next)
    setSelectedRowKey(undefined)
    setExpanded(false)
  }, [])

  const useAlternate = Boolean(answer.alternate && groupingTab === answer.alternate.grouping)
  const baseRows = useAlternate && answer.alternate ? answer.alternate.rows : answer.rows
  const baseCaption = useAlternate && answer.alternate ? answer.alternate.caption : answer.caption
  const secondary = useAlternate && answer.alternate ? answer.alternate.secondary : answer.secondary
  const activeSet = secondary && scopeTab === 'registered' ? secondary : undefined
  const activeTotal = activeSet ? activeSet.total : answer.total
  const activeRows = activeSet ? activeSet.rows : baseRows
  const activeCaption = activeSet ? activeSet.caption : baseCaption
  const activeFootnote = activeSet ? (activeSet.footnote ?? answer.footnote) : answer.footnote
  const activeScope: QueryScope = secondary
    ? scopeTab === 'registered'
      ? secondary.scope
      : 'paid'
    : answer.scope
  const canCollapse = activeRows.length > EVENT_PREVIEW_COUNT
  const totalLabel = formatCOP(activeTotal)
  const palette = answerSharePalette(colors)

  const rowKeyFor = useCallback(
    (row: BreakdownRowData, index: number) => `${groupingTab}-${scopeTab}-${row.label}-${index}`,
    [groupingTab, scopeTab],
  )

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

  const selectedBarKey = useMemo(() => {
    if (!selectedRowKey) return undefined
    const index = activeRows.findIndex((row, idx) => rowKeyFor(row, idx) === selectedRowKey)
    if (index < 0) return undefined
    if (index < MAX_BAR_SLICES) return `${activeRows[index]!.label}-${index}`
    return '__rest__'
  }, [activeRows, rowKeyFor, selectedRowKey])

  const { useValuePulse } =
    require('../../../../components/ui/useValuePulse') as typeof import('../../../../components/ui/useValuePulse')
  useValuePulse(totalRef, { value: totalLabel, enabled: pulseEnabled })
  useAccessibility(totalRef, `Total ${totalLabel}`, 'text', true, false, () => {})

  const title =
    useAlternate && groupingTab === 'merchant'
      ? 'Por comercio'
      : useAlternate && groupingTab === 'category'
        ? activeRows[0]?.filter.kind === 'income'
          ? 'En qué ingresé'
          : 'En qué gasté'
        : answer.title

  return (
    <AnswerFrame title={title} trailing={<ScopeBadge scope={activeScope} />}>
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
        </View>
      </View>

      {answer.alternate ? (
        <SegmentedControl
          options={GROUPING_TABS}
          value={groupingTab}
          onChange={handleGroupingChange}
          fullWidth
        />
      ) : null}

      {secondary ? (
        <SegmentedControl
          options={SCOPE_TABS}
          value={scopeTab}
          onChange={handleScopeChange}
          fullWidth
        />
      ) : null}

      {activeRows.length > 0 ? (
        <StackedShareBar segments={barSegments} height={12} selectedKey={selectedBarKey} />
      ) : null}

      <View ref={rowsRef}>
        <ExpandableRows
          rows={activeRows}
          limit={EVENT_PREVIEW_COUNT}
          expanded={expanded}
          renderRow={(row, index) => {
            const key = rowKeyFor(row, index)
            const selected = selectedRowKey === key
            const dimmed = selectedRowKey !== undefined && !selected
            return (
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
                  selected={selected}
                  dimmed={dimmed}
                  activeGrouping={groupingTab}
                  onToggle={() => {
                    hapticSelection()
                    setSelectedRowKey((current) => (current === key ? undefined : key))
                  }}
                  onOpenFilter={onOpenFilter}
                  onSuggestion={onSuggestion}
                />
              </Fragment>
            )
          }}
        />
      </View>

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
