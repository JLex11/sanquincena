import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { createContext, useContext, useRef } from 'react'
import { Icon } from '../../../../assets/icons'
import { Button } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { ChatAnswer, QuerySpec } from '../../../../domain/chat/query/types'
import { formatCOP } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { metricQuickChips } from './answerChips'
import { scopeLabel, shareBarWidth } from './answerLabels'
import { AnswerAmount, AnswerDivider, ScopeBadge } from './answerParts'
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
  onOpenBalance?: () => void
  onOpenAvailable?: () => void
  onOpenBriefing?: () => void
  onOpenSimulation?: () => void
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
} as const

function MetricRows({ answer }: MetricAnswerProps) {
  const { colors, fonts, spacing, typography, radii } = useTheme()
  const detail = answer.detail
  if (!detail || !('rows' in detail) || !detail.rows.length) return null
  const showShares =
    detail.kind === 'balance' &&
    detail.rows.length > 1 &&
    answer.amount > 0 &&
    detail.rows.every((row) => row.amount >= 0)
  const palette = [colors.primary, colors.accent, colors.secondary, colors.onSurfaceVariant]
  return (
    <View layout={{ gap: spacing.md }}>
      {showShares ? (
        <View
          layout={{ flexDirection: 'row', height: spacing.sm, overflow: 'hidden' }}
          style={{ cornerRadius: radii.full }}
        >
          {detail.rows.map((row, index) => (
            <View
              key={row.id ?? row.label}
              layout={{ width: shareBarWidth(row.amount / answer.amount) }}
              style={{ background: palette[index % palette.length] }}
            />
          ))}
        </View>
      ) : (
        <AnswerDivider />
      )}
      {detail.rows.map((row, index) => (
        <View
          key={row.id ?? row.label}
          layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
        >
          {showShares ? (
            <View
              layout={{ width: spacing.sm, height: spacing.sm }}
              style={{ background: palette[index % palette.length], cornerRadius: radii.full }}
            />
          ) : null}
          <View layout={{ flex: 1 }}>
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              {row.label}
            </Text>
            {row.caption ? (
              <Text {...typography.labelSm} color={colors.onSurfaceVariant}>
                {row.caption}
              </Text>
            ) : null}
          </View>
          <Text
            font={fonts.tabularBold}
            fontSize={typography.titleMd.fontSize}
            color={colors.onSurface}
          >
            {formatCOP(row.amount)}
          </Text>
        </View>
      ))}
    </View>
  )
}

function BriefingPace({ answer }: MetricAnswerProps) {
  const { colors, spacing, typography, radii } = useTheme()
  const detail = answer.detail
  if (detail?.kind !== 'briefing') return null
  const ratio =
    detail.expected > 0 && detail.spent >= 0 ? detail.spent / detail.expected : undefined
  return (
    <View layout={{ gap: spacing.sm }}>
      {ratio !== undefined ? (
        <>
          <View
            layout={{ height: spacing.md, overflow: 'hidden' }}
            style={{ background: colors.surfaceContainer, cornerRadius: radii.full }}
          >
            <View
              layout={{ width: shareBarWidth(ratio), height: spacing.md }}
              style={{
                background: ratio > 1 ? colors.warning : colors.primary,
                cornerRadius: radii.full,
              }}
            />
          </View>
          <Text
            {...typography.bodySm}
            color={colors.onSurfaceVariant}
          >{`${Math.round(100 * ratio)} % del ritmo uniforme estimado`}</Text>
        </>
      ) : null}
      <AnswerDivider />
      <Text {...typography.bodyMd} color={colors.onSurface}>
        {detail.pendingCount === 0
          ? 'Sin pagos pendientes antes del corte'
          : `${detail.pendingCount === 1 ? '1 pago pendiente' : `${detail.pendingCount} pagos pendientes`} por ${formatCOP(detail.pendingTotal)} antes del corte`}
      </Text>
      <Text
        {...typography.titleMd}
        color={answer.amount < 0 ? colors.error : colors.primary}
      >{`${detail.status} · Disponible ${formatCOP(answer.amount)}`}</Text>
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
        heading: answer.filter.pocketId ? 'Saldo del bolsillo' : 'Saldo actual',
        amount,
        caption: detail.rows.length ? undefined : caption,
      }
    case 'available':
      return {
        heading: amount < 0 ? 'Faltante' : answer.title,
        amount,
        caption,
      }
    case 'briefing':
      return {
        heading: answer.overline,
        amount: detail.spent,
        caption:
          detail.expected > 0 && detail.spent >= 0
            ? `Gastados de ${formatCOP(detail.expected)} estimados hasta hoy`
            : 'Gasto neto hasta hoy',
      }
    case 'simulation':
      return {
        heading: detail.scenario,
        amount,
        caption: `${detail.explanation} Esta simulación no cambia tu saldo.`,
      }
    case 'movements':
      return { heading: `${answer.title} · ${detail.periodLabel}`, amount, caption }
    case 'vehicle':
    case 'tool':
    case 'goals':
      return {
        heading: [answer.overline, answer.title].filter(Boolean).join(' · '),
        amount,
        caption,
      }
    default:
      return { heading: answer.overline, amount, caption }
  }
}

export function MetricAnswer({
  answer,
  todayISO,
  onSuggestion,
  onOpenFilter,
  onOpenBalance,
  onOpenAvailable,
  onOpenBriefing,
  onOpenSimulation,
}: MetricAnswerProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const summaryRef = useRef<ViewRef | null>(null)
  const secondaryRef = useRef<ViewRef | null>(null)
  const amountRef = useRef<ViewRef | null>(null)
  const pulseEnabled = useAnswerPulseEnabled()

  const { detail } = answer
  const { heading, amount, caption } = metricSummary(answer)
  const amountLabel = formatCOP(detail?.kind === 'available' ? Math.abs(amount) : amount)
  const secondaryAmountLabel = answer.secondary ? formatCOP(answer.secondary.amount) : ''
  const scope = scopeLabel(answer.scope)
  const chip = answer.scope ? getPendingChip(answer) : undefined
  const compareChip: SuggestionChip | undefined =
    answer.filter.period && answer.scope
      ? { label: 'Comparar con el período anterior', patch: { compare: 'previous_period' } }
      : undefined
  const quickChips = metricQuickChips(answer, todayISO)
  const detailAction = (() => {
    if (!detail || detail.kind === 'movements') {
      return onOpenFilter
        ? {
            title: 'Ver detalle',
            accessibilityLabel: `Ver detalle de ${answer.title}`,
            onPress: () => onOpenFilter(answer.filter),
          }
        : undefined
    }
    switch (detail.kind) {
      case 'balance':
        return onOpenBalance
          ? {
              title: 'Ver bolsillos',
              accessibilityLabel: 'Ver saldos y bolsillos en Plata',
              onPress: onOpenBalance,
            }
          : undefined
      case 'available':
        return onOpenAvailable
          ? {
              title: 'Ir a Hoy',
              accessibilityLabel: 'Ver disponible en Hoy',
              onPress: onOpenAvailable,
            }
          : undefined
      case 'briefing':
        return onOpenBriefing
          ? {
              title: 'Ir a Hoy',
              accessibilityLabel: 'Ver resumen del período en Hoy',
              onPress: onOpenBriefing,
            }
          : undefined
      case 'simulation':
        return onOpenSimulation
          ? {
              title: 'Abrir simulador',
              accessibilityLabel: 'Abrir simulador de escenarios',
              onPress: onOpenSimulation,
            }
          : undefined
      default:
        return undefined
    }
  })()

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
    <View layout={{ gap: spacing.md }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        {detail ? (
          <Icon
            name={icons[detail.kind]}
            layout={{ width: 18, height: 18 }}
            resizeMode="contain"
            style={{ tintColor: colors.primary }}
          />
        ) : null}
        <Text
          color={detail ? colors.onSurface : colors.onSurfaceVariant}
          {...(detail ? typography.titleLg : typography.labelMd)}
          numberOfLines={3}
          layout={{ flexShrink: 1 }}
        >
          {heading}
        </Text>
        <ScopeBadge scope={answer.scope} />
      </View>

      <View ref={summaryRef} layout={{ gap: spacing.xs }}>
        {!detail ? (
          <Text
            color={colors.onSurface}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight={typography.titleLg.fontWeight}
            numberOfLines={2}
          >
            {answer.title}
          </Text>
        ) : null}
        <View ref={amountRef} layout={{ alignSelf: 'flex-start' }}>
          <AnswerAmount label={amountLabel} negative={amount < 0} />
        </View>
        {caption ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
          >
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
              paddingVertical: spacing.sm,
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
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight={typography.bodySm.fontWeight}
                  numberOfLines={1}
                >
                  {answer.secondary.caption}
                </Text>
              ) : null}
            </View>
            <Text
              color={answer.secondary.amount < 0 ? colors.error : colors.onSurface}
              font={fonts.tabularBold}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              numberOfLines={1}
              layout={{ flexShrink: 0 }}
            >
              {secondaryAmountLabel}
            </Text>
          </View>
        </View>
      ) : null}

      {answer.footnote ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={2}
        >
          {answer.footnote}
        </Text>
      ) : null}

      {(onSuggestion && (compareChip || chip || quickChips.length > 0)) || detailAction ? (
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
            {compareChip && onSuggestion ? (
              <Button
                variant="subtle"
                size="sm"
                title={compareChip.label}
                accessibilityLabel={compareChip.label}
                disabled={!onSuggestion}
                onPress={() => onSuggestion?.(compareChip.patch)}
              />
            ) : null}
            {chip && onSuggestion ? (
              <Button
                variant="subtle"
                size="sm"
                title={chip.label}
                accessibilityLabel={chip.label}
                disabled={!onSuggestion}
                onPress={() => onSuggestion?.(chip.patch)}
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
          </View>
        </View>
      ) : null}
    </View>
  )
}
