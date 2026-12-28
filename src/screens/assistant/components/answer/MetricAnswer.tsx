import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { createContext, Fragment, useContext, useRef } from 'react'
import { Icon } from '../../../../assets/icons'
import { Badge, Button } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../../components/ui/usePressFeedback'
import type { PresentationBlock } from '../../../../domain/assistantViews'
import type {
  ChatAnswer,
  MetricRow,
  MovementDeltaContext,
  QuerySpec,
} from '../../../../domain/chat/query/types'
import { formatCOP } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { metricQuickChips } from './answerChips'
import { scopeLabel, sharePercent } from './answerLabels'
import {
  AnswerAmount,
  AnswerDivider,
  AnswerFooter,
  AnswerFrame,
  answerSharePalette,
  balanceRowColor,
  HorizontalBar,
  MetricGridCell,
  ScopeBadge,
  ShareDot,
  StackedShareBar,
  useBalancePockets,
} from './answerParts'
import { PeriodActivityChart } from './PeriodActivityChart'
import { InsightBlock, MetricGridBlock, PresentationBlocks } from './PresentationBlocks'
import type { AnswerFilterHandler, AnswerHandlers } from './types'

type MetricAnswerData = Extract<ChatAnswer, { kind: 'metric' }>

/** Archived/historical turns render read-only, so live value pulses stay off. */
export const AnswerPulseContext = createContext(true)

export function useAnswerPulseEnabled(): boolean {
  return useContext(AnswerPulseContext)
}

export interface MetricAnswerProps extends AnswerHandlers {
  answer: MetricAnswerData
  todayISO?: string
}

interface SuggestionChip {
  label: string
  patch: Partial<QuerySpec>
}

const icons = {
  tool: 'resumen',
  goals: 'target',
  vehicle: 'moto',
  balance: 'wallet',
  available: 'receivable',
  briefing: 'resumen',
  simulation: 'target',
  movements: 'calendar',
  affordability: 'target',
  net_worth: 'wallet',
  rate_comparison: 'resumen',
  income_split: 'resumen',
} as const

function deltaBadgeInfo(
  delta: MovementDeltaContext,
  kind: 'income' | 'expense' | undefined,
): { label: string; tone: 'warning' | 'primary' | 'neutral' } {
  if (delta.direction === 'equal') {
    return { label: `Sin cambio vs ${delta.previousLabel}`, tone: 'neutral' }
  }
  const arrow = delta.direction === 'up' ? '↑ ' : '↓ '
  const metric =
    delta.percent !== null
      ? `${delta.percent > 0 ? '+' : ''}${delta.percent}%`
      : formatCOP(Math.abs(delta.amount), { compact: true })
  const warning =
    kind === 'expense'
      ? delta.direction === 'up'
      : kind === 'income'
        ? delta.direction === 'down'
        : false
  const tone = kind ? (warning ? 'warning' : 'primary') : 'neutral'
  return { label: `${arrow}${metric} vs ${delta.previousLabel}`, tone }
}

function PressableMetricRow({
  row,
  showShares,
  dotColor,
  share,
  onOpenFilter,
}: {
  row: MetricRow
  showShares: boolean
  dotColor: string
  share?: number
  onOpenFilter?: AnswerFilterHandler
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  const filter = row.filter
  const interactive = Boolean(filter && onOpenFilter)
  const amountLabel = formatCOP(row.amount)
  const { viewRef, gestureRecognizers } = usePressFeedback({
    enabled: interactive,
    onPress: () => {
      if (filter) onOpenFilter?.(filter)
    },
    pressedScale: 0.985,
  })
  useAccessibility(
    viewRef,
    [row.label, amountLabel, share !== undefined ? `${share}% del total` : undefined, row.caption]
      .filter(Boolean)
      .join('. '),
    interactive ? 'button' : 'text',
    interactive,
    false,
    () => {
      if (filter) onOpenFilter?.(filter)
    },
  )

  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled={interactive}
      layout={{
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        paddingVertical: showShares ? spacing.xs : spacing.sm,
      }}
    >
      {showShares ? <ShareDot color={dotColor} /> : null}
      <View layout={{ flex: 1, flexShrink: 1, gap: spacing.xxs }}>
        <Text
          {...typography.bodyMd}
          color={showShares ? colors.onSurface : colors.onSurfaceVariant}
          numberOfLines={2}
        >
          {row.label}
        </Text>
        {row.caption ? (
          <Text {...typography.labelSm} color={colors.onSurfaceVariant} numberOfLines={1}>
            {row.caption}
          </Text>
        ) : null}
      </View>
      <Text
        font={fonts.tabularBold}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        color={row.amount < 0 ? colors.error : colors.onSurface}
        numberOfLines={1}
        layout={{ flexShrink: 0 }}
      >
        {amountLabel}
      </Text>
      {share !== undefined ? (
        <Text
          {...typography.labelSm}
          color={colors.onSurfaceVariant}
          numberOfLines={1}
          textAlign="end"
          layout={{ minWidth: 34, flexShrink: 0 }}
        >
          {`${share}%`}
        </Text>
      ) : null}
    </View>
  )
}

function MetricRows({ answer, grid, onOpenFilter }: MetricAnswerProps & { grid: boolean }) {
  const { colors, spacing, typography } = useTheme()
  const pockets = useBalancePockets()
  const detail = answer.detail
  if (!detail || !('rows' in detail) || detail.kind === 'rate_comparison' || !detail.rows.length) {
    return null
  }

  const showShares =
    (detail.kind === 'balance' ||
      (detail.kind === 'movements' && Boolean(detail.rowsShowShares))) &&
    detail.rows.length > 1 &&
    answer.amount > 0 &&
    detail.rows.every((row) => row.amount >= 0)
  const palette = answerSharePalette(colors)
  // Balance rows are pockets: keep each pocket's identity color along the bar
  // and its dot; other metrics keep the positional palette.
  const rowColor = (row: (typeof detail.rows)[number], index: number): string =>
    detail.kind === 'balance'
      ? balanceRowColor({ colors, pockets, row, index, palette })
      : palette[index % palette.length]

  if (grid) return <MetricGridBlock rows={detail.rows} divider />

  const rowsHeading = detail.kind === 'movements' ? detail.rowsHeading : undefined

  return (
    <View layout={{ gap: spacing.sm }}>
      {rowsHeading ? (
        <Text {...typography.labelMd} color={colors.onSurfaceVariant} numberOfLines={1}>
          {rowsHeading}
        </Text>
      ) : null}
      {showShares ? (
        <StackedShareBar
          height={12}
          segments={detail.rows.map((row, index) => ({
            key: row.id ?? row.label,
            share: row.amount / answer.amount,
            color: rowColor(row, index),
          }))}
        />
      ) : !rowsHeading ? (
        <AnswerDivider />
      ) : null}
      <View layout={{ gap: showShares ? spacing.xxs : 0 }}>
        {detail.rows.map((row, index) => {
          const share = showShares ? sharePercent(row.amount / answer.amount) : undefined
          return (
            <Fragment key={row.id ?? row.label}>
              {!showShares && index > 0 ? <AnswerDivider /> : null}
              <PressableMetricRow
                row={row}
                showShares={showShares}
                dotColor={rowColor(row, index)}
                share={share}
                onOpenFilter={onOpenFilter}
              />
            </Fragment>
          )
        })}
      </View>
    </View>
  )
}

function BriefingPace({ answer }: MetricAnswerProps) {
  const { colors, spacing, typography } = useTheme()
  const detail = answer.detail
  if (detail?.kind !== 'briefing') return null
  const ratio =
    detail.expected > 0 && detail.spent >= 0 ? detail.spent / detail.expected : undefined
  const percent = ratio !== undefined ? Math.round(100 * ratio) : undefined
  return (
    <View layout={{ gap: spacing.md }}>
      {ratio !== undefined && percent !== undefined ? (
        <View layout={{ gap: spacing.xs }}>
          <HorizontalBar
            ratio={ratio}
            color={ratio > 1 ? colors.warning : colors.primary}
            height={12}
          />
          <View layout={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm }}>
            <Text {...typography.labelSm} color={colors.onSurfaceVariant} numberOfLines={1}>
              {`${percent}% del ritmo uniforme`}
            </Text>
            <Text {...typography.labelSm} color={colors.onSurfaceVariant} numberOfLines={1}>
              {`Estimado: ${formatCOP(detail.expected)}`}
            </Text>
          </View>
        </View>
      ) : null}
      <AnswerDivider />
      <View layout={{ flexDirection: 'row', gap: spacing.lg }}>
        <MetricGridCell
          label={
            detail.pendingCount === 1 ? '1 pago pendiente' : `${detail.pendingCount} pendientes`
          }
          value={detail.pendingCount === 0 ? 'Al día' : formatCOP(detail.pendingTotal)}
          tabular={detail.pendingCount > 0}
        />
        <MetricGridCell
          label={detail.status}
          value={formatCOP(answer.amount)}
          tone={answer.amount < 0 ? 'negative' : 'positive'}
        />
      </View>
      {detail.closingNote ? (
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          {detail.closingNote}
        </Text>
      ) : null}
    </View>
  )
}

function getPendingChip(answer: MetricAnswerData): SuggestionChip | undefined {
  if (answer.scope === 'registered' || answer.scope === 'all') {
    return { label: 'Ver solo pagados', patch: { scope: 'paid' } }
  }
  if (!answer.secondary) return undefined
  return { label: 'Incluir pendientes', patch: { scope: 'all' } }
}

function metricSummary(answer: MetricAnswerData) {
  const { detail, amount, caption } = answer
  switch (detail?.kind) {
    case 'balance':
      return {
        heading: answer.filter.pocketId ? 'Saldo del bolsillo' : 'Distribución de tu dinero',
        amount,
        caption: detail.rows.length ? undefined : caption,
        tone: amount < 0 ? ('negative' as const) : ('default' as const),
      }
    case 'available':
      return {
        heading: amount < 0 ? 'Faltante' : answer.title,
        amount,
        caption,
        tone: amount < 0 ? ('negative' as const) : ('positive' as const),
      }
    case 'briefing':
      return {
        heading: answer.overline,
        amount: detail.spent,
        caption:
          detail.expected > 0 && detail.spent >= 0 ? `Gastados hasta hoy` : 'Gasto neto hasta hoy',
        tone: 'default' as const,
      }
    case 'simulation':
      return {
        heading: detail.scenario,
        amount,
        caption: `${detail.explanation} Esta simulación no cambia tu saldo.`,
        tone: amount < 0 ? ('negative' as const) : ('positive' as const),
      }
    case 'movements':
      return {
        heading: `${answer.title} · ${detail.periodLabel}`,
        amount,
        caption,
        tone: amount < 0 ? ('negative' as const) : ('default' as const),
      }
    case 'vehicle':
    case 'tool':
    case 'goals':
      return {
        heading: [answer.overline, answer.title].filter(Boolean).join(' · '),
        amount,
        caption,
        tone: amount < 0 ? ('negative' as const) : ('default' as const),
      }
    default:
      return {
        heading: answer.overline,
        amount,
        caption,
        tone: amount < 0 ? ('negative' as const) : ('default' as const),
      }
  }
}

export function MetricAnswer({
  answer,
  todayISO,
  onSuggestion,
  onOpenFilter,
  blocks,
}: MetricAnswerProps & { blocks: readonly PresentationBlock[] }) {
  const pulseEnabled = useAnswerPulseEnabled()
  const { colors, fonts, spacing, typography } = useTheme()
  const summaryRef = useRef<ViewRef | null>(null)
  const secondaryRef = useRef<ViewRef | null>(null)
  const amountRef = useRef<ViewRef | null>(null)

  const { detail } = answer
  const { heading, amount, caption, tone } = metricSummary(answer)
  const amountLabel = formatCOP(detail?.kind === 'available' ? Math.abs(amount) : amount)
  const secondaryAmountLabel = answer.secondary ? formatCOP(answer.secondary.amount) : ''
  const scope = scopeLabel(answer.scope)
  const chip = answer.scope ? getPendingChip(answer) : undefined
  const compareChip: SuggestionChip | undefined =
    answer.filter.period && answer.scope
      ? { label: 'Comparar con el período anterior', patch: { compare: 'previous_period' } }
      : undefined
  const quickChips = metricQuickChips(answer, todayISO)
  const detailAction =
    (!detail || detail.kind === 'movements') && onOpenFilter
      ? {
          title: 'Ver detalle',
          accessibilityLabel: `Ver detalle de ${answer.title}`,
          onPress: () => onOpenFilter(answer.filter),
        }
      : undefined

  const { useValuePulse } =
    require('../../../../components/ui/useValuePulse') as typeof import('../../../../components/ui/useValuePulse')
  useValuePulse(amountRef, { value: amountLabel, enabled: pulseEnabled })
  useAccessibility(
    summaryRef,
    [heading, !detail && answer.title, amountLabel, scope, caption].filter(Boolean).join('. '),
    'text',
    true,
    false,
    () => {},
  )
  useAccessibility(
    secondaryRef,
    answer.secondary
      ? [answer.secondary.label, secondaryAmountLabel, answer.secondary.caption]
          .filter(Boolean)
          .join('. ')
      : undefined,
    'text',
    true,
    false,
    () => {},
  )

  return (
    <AnswerFrame
      title={detail ? heading : answer.title}
      leading={
        detail ? (
          <Icon
            name={icons[detail.kind]}
            layout={{ width: 18, height: 18, flexShrink: 0 }}
            resizeMode="contain"
            style={{ tintColor: colors.onSurfaceVariant }}
          />
        ) : undefined
      }
      trailing={<ScopeBadge scope={answer.scope} />}
    >
      <PresentationBlocks
        blocks={blocks}
        slots={{
          'metric.summary': () => {
            const movementDetail = detail?.kind === 'movements' ? detail : undefined
            const deltaBadge = movementDetail?.previousDelta
              ? deltaBadgeInfo(movementDetail.previousDelta, answer.filter.kind)
              : undefined
            const enrichedCaption = movementDetail
              ? [
                  caption,
                  movementDetail.shareOfTotal
                    ? `${movementDetail.shareOfTotal.percent}% ${movementDetail.shareOfTotal.label}`
                    : undefined,
                  movementDetail.averagePerMovement !== undefined
                    ? `Prom. ${formatCOP(movementDetail.averagePerMovement)}`
                    : undefined,
                ]
                  .filter(Boolean)
                  .join(' · ')
              : caption
            const budget = movementDetail?.budget
            const budgetColor = budget
              ? budget.status === 'exceeded'
                ? colors.error
                : budget.status === 'warning'
                  ? colors.warning
                  : colors.primary
              : colors.primary
            return (
              <View layout={{ gap: spacing.md }}>
                <View ref={summaryRef} layout={{ gap: spacing.xs }}>
                  {!detail ? (
                    <Text {...typography.labelMd} color={colors.onSurfaceVariant} numberOfLines={1}>
                      {heading}
                    </Text>
                  ) : null}
                  {movementDetail?.filterChips && movementDetail.filterChips.length > 0 ? (
                    <View
                      layout={{
                        flexDirection: 'row',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: spacing.xs,
                      }}
                    >
                      {movementDetail.filterChips.map((chipLabel) => (
                        <Badge key={chipLabel} label={chipLabel} tone="neutral" size="sm" />
                      ))}
                    </View>
                  ) : null}
                  <View
                    layout={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: spacing.sm,
                    }}
                  >
                    <View ref={amountRef} layout={{ alignSelf: 'flex-start' }}>
                      <AnswerAmount label={amountLabel} tone={tone} />
                    </View>
                    {deltaBadge ? (
                      <Badge label={deltaBadge.label} tone={deltaBadge.tone} size="sm" />
                    ) : null}
                  </View>
                  <InsightBlock text={enrichedCaption} lines={2} />
                </View>

                {budget ? (
                  <View layout={{ gap: spacing.xs }}>
                    <HorizontalBar ratio={budget.ratio} color={budgetColor} height={10} />
                    <View
                      layout={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        gap: spacing.sm,
                      }}
                    >
                      <Text
                        {...typography.labelSm}
                        color={colors.onSurfaceVariant}
                        numberOfLines={1}
                        layout={{ flexShrink: 1 }}
                      >
                        {`${Math.round(budget.ratio * 100)}% del presupuesto (${formatCOP(budget.limit)})`}
                      </Text>
                      <Text
                        {...typography.labelSm}
                        color={
                          budget.status === 'exceeded' ? colors.error : colors.onSurfaceVariant
                        }
                        numberOfLines={1}
                        layout={{ flexShrink: 0 }}
                      >
                        {budget.remaining >= 0
                          ? `Quedan ${formatCOP(budget.remaining)}`
                          : `Excedido ${formatCOP(Math.abs(budget.remaining))}`}
                      </Text>
                    </View>
                  </View>
                ) : null}

                {movementDetail?.activity ? (
                  <PeriodActivityChart
                    activity={movementDetail.activity}
                    baseFilter={answer.filter}
                    kind={answer.filter.kind}
                    onOpenFilter={onOpenFilter}
                  />
                ) : null}
              </View>
            )
          },
          'metric.rows': (block) => (
            <MetricRows
              answer={answer}
              grid={block.type === 'metricGrid'}
              onOpenFilter={onOpenFilter}
            />
          ),
          'briefing.pace': () => <BriefingPace answer={answer} />,
          'metric.secondary': () =>
            answer.secondary ? (
              <View layout={{ gap: 0 }}>
                <AnswerDivider />
                <View
                  ref={secondaryRef}
                  layout={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: spacing.md,
                    paddingTop: spacing.md,
                  }}
                >
                  <View layout={{ flex: 1, flexShrink: 1, gap: spacing.xxs }}>
                    <Text
                      color={colors.onSurfaceVariant}
                      fontSize={typography.labelMd.fontSize}
                      lineHeight={typography.labelMd.lineHeight}
                      fontWeight={typography.labelMd.fontWeight}
                      numberOfLines={2}
                    >
                      {answer.secondary.label}
                    </Text>
                    {answer.secondary.caption ? (
                      <Text
                        {...typography.bodySm}
                        color={colors.onSurfaceVariant}
                        numberOfLines={2}
                      >
                        {answer.secondary.caption}
                      </Text>
                    ) : null}
                  </View>
                  <Text
                    color={answer.secondary.amount < 0 ? colors.error : colors.onSurface}
                    font={fonts.tabularBold}
                    fontSize={typography.titleLg.fontSize}
                    lineHeight={typography.titleLg.lineHeight}
                    numberOfLines={1}
                    layout={{ flexShrink: 0 }}
                  >
                    {secondaryAmountLabel}
                  </Text>
                </View>
              </View>
            ) : null,
          'metric.footnote': () => <InsightBlock text={answer.footnote} lines={2} />,
          'metric.actions': () =>
            (onSuggestion && (compareChip || chip || quickChips.length > 0)) || detailAction ? (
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
                {compareChip && onSuggestion ? (
                  <Button
                    variant="subtle"
                    size="sm"
                    title={compareChip.label}
                    accessibilityLabel={compareChip.label}
                    onPress={() => onSuggestion(compareChip.patch)}
                  />
                ) : null}
                {chip && onSuggestion ? (
                  <Button
                    variant="subtle"
                    size="sm"
                    title={chip.label}
                    accessibilityLabel={chip.label}
                    onPress={() => onSuggestion(chip.patch)}
                  />
                ) : null}
                {detailAction ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    title={detailAction.title}
                    accessibilityLabel={detailAction.accessibilityLabel}
                    onPress={detailAction.onPress}
                  />
                ) : null}
              </AnswerFooter>
            ) : null,
        }}
      />
    </AnswerFrame>
  )
}
