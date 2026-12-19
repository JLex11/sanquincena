import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { createContext, Fragment, useContext, useRef } from 'react'
import { Icon } from '../../../../assets/icons'
import { Button } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { ChatAnswer, QuerySpec } from '../../../../domain/chat/query/types'
import { formatCOP } from '../../../../domain/format'
import type { Debt } from '../../../../domain/types'
import { useTheme } from '../../../../theme/tokens'
import { metricQuickChips } from './answerChips'
import { scopeLabel, sharePercent } from './answerLabels'
import {
  AnswerAmount,
  AnswerDivider,
  AnswerFooter,
  AnswerFrame,
  answerSharePalette,
  HorizontalBar,
  MetricGridCell,
  ScopeBadge,
  ShareDot,
  StackedShareBar,
} from './answerParts'
import { InteractiveBalanceAnswer } from './BalanceMetricBody'
import {
  AffordabilityAnswerCard,
  IncomeSplitAnswerCard,
  NetWorthAnswerCard,
  RateComparisonAnswerCard,
} from './InsightAnswerCards'
import { InteractiveSimulationAnswer } from './SimulationMetricBody'
import type { AnswerHandlers } from './types'

type MetricAnswerData = Extract<ChatAnswer, { kind: 'metric' }>

/** Archived/historical turns render read-only, so live value pulses stay off. */
export const AnswerPulseContext = createContext(true)

export function useAnswerPulseEnabled(): boolean {
  return useContext(AnswerPulseContext)
}

export interface MetricAnswerProps extends AnswerHandlers {
  answer: MetricAnswerData
  todayISO?: string
  debts?: readonly Debt[]
  readOnly?: boolean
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

function MetricRows({ answer }: MetricAnswerProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const detail = answer.detail
  if (!detail || !('rows' in detail) || detail.kind === 'rate_comparison' || !detail.rows.length) {
    return null
  }

  const showShares =
    detail.kind === 'balance' &&
    detail.rows.length > 1 &&
    answer.amount > 0 &&
    detail.rows.every((row) => row.amount >= 0)
  const palette = answerSharePalette(colors)

  const canUseKpiGrid =
    !showShares &&
    (detail.kind === 'tool' || detail.kind === 'vehicle' || detail.kind === 'goals') &&
    (detail.rows.length === 2 || detail.rows.length === 4) &&
    detail.rows.every((row) => !row.caption && row.label.length <= 24)

  if (canUseKpiGrid) {
    const firstPair = detail.rows.slice(0, 2)
    const secondPair = detail.rows.slice(2, 4)
    return (
      <View layout={{ gap: spacing.md }}>
        <AnswerDivider />
        <View layout={{ flexDirection: 'row', gap: spacing.lg }}>
          {firstPair.map((row) => (
            <MetricGridCell
              key={row.id ?? row.label}
              label={row.label}
              value={formatCOP(row.amount)}
              tone={row.amount < 0 ? 'negative' : 'default'}
            />
          ))}
        </View>
        {secondPair.length > 0 ? (
          <View layout={{ flexDirection: 'row', gap: spacing.lg }}>
            {secondPair.map((row) => (
              <MetricGridCell
                key={row.id ?? row.label}
                label={row.label}
                value={formatCOP(row.amount)}
                tone={row.amount < 0 ? 'negative' : 'default'}
              />
            ))}
          </View>
        ) : null}
      </View>
    )
  }

  return (
    <View layout={{ gap: spacing.sm }}>
      {showShares ? (
        <StackedShareBar
          height={12}
          segments={detail.rows.map((row, index) => ({
            key: row.id ?? row.label,
            share: row.amount / answer.amount,
            color: palette[index % palette.length],
          }))}
        />
      ) : (
        <AnswerDivider />
      )}
      <View layout={{ gap: showShares ? spacing.sm : 0 }}>
        {detail.rows.map((row, index) => {
          const share = showShares ? sharePercent(row.amount / answer.amount) : undefined
          return (
            <Fragment key={row.id ?? row.label}>
              {!showShares && index > 0 ? <AnswerDivider /> : null}
              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: spacing.sm,
                  paddingVertical: showShares ? 2 : spacing.sm,
                }}
              >
                {showShares ? <ShareDot color={palette[index % palette.length]} /> : null}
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
                  {formatCOP(row.amount)}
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

export function MetricAnswer(props: MetricAnswerProps) {
  const pulseEnabled = useAnswerPulseEnabled()
  const detail = props.answer.detail
  if (detail?.kind === 'simulation' && detail.params && !props.readOnly) {
    return (
      <InteractiveSimulationAnswer
        params={detail.params}
        debts={props.debts}
        todayISO={props.todayISO}
        pulseEnabled={pulseEnabled}
      />
    )
  }
  if (
    detail?.kind === 'balance' &&
    detail.rows.length > 1 &&
    props.answer.amount > 0 &&
    detail.rows.every((row) => row.amount >= 0) &&
    !props.readOnly
  ) {
    return (
      <InteractiveBalanceAnswer
        answer={props.answer}
        rows={detail.rows}
        pulseEnabled={pulseEnabled}
      />
    )
  }
  if (detail?.kind === 'affordability') {
    return (
      <AffordabilityAnswerCard
        answer={{ ...props.answer, detail }}
        pulseEnabled={pulseEnabled}
        readOnly={props.readOnly}
      />
    )
  }
  if (detail?.kind === 'net_worth') {
    return (
      <NetWorthAnswerCard
        answer={{ ...props.answer, detail }}
        pulseEnabled={pulseEnabled}
        readOnly={props.readOnly}
      />
    )
  }
  if (detail?.kind === 'rate_comparison') {
    return <RateComparisonAnswerCard answer={{ ...props.answer, detail }} />
  }
  if (detail?.kind === 'income_split') {
    return (
      <IncomeSplitAnswerCard
        answer={{ ...props.answer, detail }}
        pulseEnabled={pulseEnabled}
        readOnly={props.readOnly}
      />
    )
  }
  return <StaticMetricAnswer {...props} pulseEnabled={pulseEnabled} />
}

function StaticMetricAnswer({
  answer,
  todayISO,
  onSuggestion,
  onOpenFilter,
  pulseEnabled,
}: MetricAnswerProps & { pulseEnabled: boolean }) {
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
      <View ref={summaryRef} layout={{ gap: spacing.xxs }}>
        {!detail ? (
          <Text {...typography.labelMd} color={colors.onSurfaceVariant} numberOfLines={1}>
            {heading}
          </Text>
        ) : null}
        <View ref={amountRef} layout={{ alignSelf: 'flex-start' }}>
          <AnswerAmount label={amountLabel} tone={tone} />
        </View>
        {caption ? (
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            {caption}
          </Text>
        ) : null}
      </View>

      <MetricRows answer={answer} />
      <BriefingPace answer={answer} />

      {answer.secondary ? (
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
                <Text {...typography.bodySm} color={colors.onSurfaceVariant} numberOfLines={2}>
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
      ) : null}

      {answer.footnote ? (
        <Text {...typography.bodySm} color={colors.onSurfaceVariant} numberOfLines={2}>
          {answer.footnote}
        </Text>
      ) : null}

      {(onSuggestion && (compareChip || chip || quickChips.length > 0)) || detailAction ? (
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
      ) : null}
    </AnswerFrame>
  )
}
