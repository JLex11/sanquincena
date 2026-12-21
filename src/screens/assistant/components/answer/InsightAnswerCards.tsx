import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { Fragment, useMemo, useRef, useState } from 'react'
import { Icon } from '../../../../assets/icons'
import { AmountSlider, Button } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../../components/ui/usePressFeedback'
import type { MetricAnswerOf, PresentationBlock } from '../../../../domain/assistantViews'
import { firstAffordableMonthIndex } from '../../../../domain/chat/query/financialInsights'
import { formatCOP } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { sharePercent } from './answerLabels'
import {
  AnswerAmount,
  AnswerDivider,
  AnswerFrame,
  HorizontalBar,
  ShareDot,
  StackedShareBar,
} from './answerParts'
import { InsightBlock, MetricGridBlock, PresentationBlocks } from './PresentationBlocks'
import { projectionFloorPresets } from './projectionSparklineGeometry'

const MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const

function fullMonthLabel(monthISO: string): string {
  const [y, m] = monthISO.split('-')
  const month = Number(m)
  if (!y || !Number.isInteger(month) || month < 1 || month > 12) return monthISO
  return `${MONTH_NAMES[month - 1]} de ${y}`
}

function formatEARate(rateEA: number): string {
  return `${Number((rateEA * 100).toFixed(2))}% E.A.`
}

export function AffordabilityAnswerCard({
  answer,
  pulseEnabled,
  readOnly = false,
}: {
  answer: MetricAnswerOf<'affordability'>
  pulseEnabled: boolean
  readOnly?: boolean
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  const detail = answer.detail
  const heroRef = useRef<ViewRef | null>(null)
  const [price, setPrice] = useState(detail.targetAmount)
  const [committedPrice, setCommittedPrice] = useState(detail.targetAmount)
  const [floor, setFloor] = useState(detail.baseFloor)
  // Last preview of the active slider gesture. The release can land in the
  // same frame as the final drag move, when AmountSlider reports the previous
  // frame's value; the last preview is the one the user saw on screen.
  const pricePreviewRef = useRef<number | null>(null)
  // Commit settles slider and pulse on the same number: the last preview when
  // the gesture just ended, or the reported value for typed/restored amounts.
  const commitPrice = (value: number) => {
    const final = pricePreviewRef.current ?? value
    pricePreviewRef.current = null
    setPrice(final)
    setCommittedPrice(final)
  }

  const floorPresets = useMemo(() => projectionFloorPresets(detail.baseFloor), [detail.baseFloor])
  const suggestedMax = useMemo(() => {
    const maxClosing = detail.months.reduce(
      (best, m) => Math.max(best, Number.isFinite(m.closingBalance) ? m.closingBalance : 0),
      0,
    )
    return Math.max(500_000, Math.round(detail.targetAmount * 2), Math.round(maxClosing))
  }, [detail.months, detail.targetAmount])

  const firstIndex = useMemo(
    () => firstAffordableMonthIndex(detail.months, price, floor),
    [detail.months, price, floor],
  )
  const firstLabel =
    firstIndex === -1
      ? 'Más de 6 meses'
      : firstIndex === 0
        ? 'Este mes'
        : fullMonthLabel(detail.months[firstIndex]!.monthISO)
  const modified = price !== detail.targetAmount || floor !== detail.baseFloor

  const { useValuePulse } =
    require('../../../../components/ui/useValuePulse') as typeof import('../../../../components/ui/useValuePulse')
  useValuePulse(heroRef, {
    value: committedPrice === price ? `${committedPrice}|${floor}` : undefined,
    enabled: pulseEnabled,
  })
  useAccessibility(
    heroRef,
    `Compra de ${formatCOP(price)}. Primer mes viable: ${firstLabel}.`,
    'text',
    true,
    false,
    () => {},
  )

  return (
    <AnswerFrame
      title="Simula la compra"
      leading={
        <Icon
          name="target"
          layout={{ width: 18, height: 18, flexShrink: 0 }}
          resizeMode="contain"
          style={{ tintColor: colors.onSurfaceVariant }}
        />
      }
    >
      {!readOnly ? (
        <View layout={{ gap: spacing.sm }}>
          <AmountSlider
            label="Precio de la compra"
            value={price}
            suggestedMax={suggestedMax}
            onChange={(value) => {
              pricePreviewRef.current = value
              setPrice(value)
            }}
            onChangeEnd={commitPrice}
          />
          <View layout={{ gap: spacing.xs }}>
            <Text {...typography.labelMd} color={colors.onSurfaceVariant} numberOfLines={1}>
              Dinero mínimo que quieres conservar
            </Text>
            <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
              {floorPresets.map((preset) => (
                <Button
                  key={preset.label}
                  variant={floor === preset.amount ? 'tonal' : 'subtle'}
                  size="sm"
                  title={preset.label}
                  accessibilityLabel={`Conservar mínimo ${preset.label}: ${formatCOP(preset.amount)}`}
                  onPress={() => {
                    setFloor(preset.amount)
                    setCommittedPrice(price)
                  }}
                  layout={{ flex: 1 }}
                />
              ))}
            </View>
          </View>
          <AnswerDivider />
        </View>
      ) : null}

      <View ref={heroRef} layout={{ gap: spacing.xxs }}>
        <Text {...typography.labelMd} color={colors.onSurfaceVariant} numberOfLines={1}>
          Primer mes que cumple tus condiciones
        </Text>
        <Text
          {...typography.headlineLg}
          color={firstIndex === -1 ? colors.error : colors.primary}
          numberOfLines={1}
        >
          {firstLabel}
        </Text>
      </View>

      <View layout={{ gap: 0 }}>
        {detail.months.map((month, index) => {
          const remaining = month.closingBalance - price
          const viable = remaining >= floor
          return (
            <Fragment key={month.monthISO}>
              {index > 0 ? <AnswerDivider /> : null}
              <View
                layout={{
                  minHeight: 40,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: spacing.sm,
                  paddingVertical: spacing.xs,
                }}
              >
                <Text
                  {...typography.bodyMd}
                  color={colors.onSurface}
                  numberOfLines={1}
                  layout={{ flex: 1, flexShrink: 1 }}
                >
                  {month.label}
                </Text>
                <Text
                  font={fonts.tabularBold}
                  fontSize={typography.titleMd.fontSize}
                  lineHeight={typography.titleMd.lineHeight}
                  color={viable ? colors.primary : colors.onSurfaceVariant}
                  numberOfLines={1}
                  layout={{ flexShrink: 0 }}
                >
                  {formatCOP(remaining)}
                </Text>
                {viable ? (
                  <Icon
                    name="check"
                    resizeMode="contain"
                    layout={{ width: 14, height: 14, flexShrink: 0 }}
                    style={{ tintColor: colors.primary }}
                  />
                ) : (
                  <ShareDot color={colors.outlineVariant} size={8} />
                )}
              </View>
            </Fragment>
          )
        })}
      </View>

      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        }}
      >
        <Text
          {...typography.bodySm}
          color={colors.onSurfaceVariant}
          numberOfLines={2}
          layout={{ flex: 1, flexShrink: 1 }}
        >
          {`Saldo estimado después de comprar · Piso ${formatCOP(floor)}.`}
        </Text>
        {modified && !readOnly ? (
          <Button
            variant="ghost"
            size="sm"
            title="Restablecer"
            accessibilityLabel="Restablecer simulación de compra"
            onPress={() => {
              pricePreviewRef.current = null
              setPrice(detail.targetAmount)
              setCommittedPrice(detail.targetAmount)
              setFloor(detail.baseFloor)
            }}
            layout={{ flexShrink: 0 }}
          />
        ) : null}
      </View>
    </AnswerFrame>
  )
}

export function NetWorthAnswerCard({
  blocks,
  answer,
  pulseEnabled,
  readOnly = false,
}: {
  answer: MetricAnswerOf<'net_worth'>
  blocks: readonly PresentationBlock[]
  pulseEnabled: boolean
  readOnly?: boolean
}) {
  const { colors, spacing, typography } = useTheme()
  const detail = answer.detail
  const amountRef = useRef<ViewRef | null>(null)
  const [includeReceivables, setIncludeReceivables] = useState(true)

  const netWorth =
    detail.availableTotal + (includeReceivables ? detail.receivablesTotal : 0) - detail.debtsTotal
  const netLabel = formatCOP(netWorth)

  const { useValuePulse } =
    require('../../../../components/ui/useValuePulse') as typeof import('../../../../components/ui/useValuePulse')
  useValuePulse(amountRef, { value: netLabel, enabled: pulseEnabled })

  return (
    <AnswerFrame
      title={answer.title}
      leading={
        <Icon
          name="wallet"
          layout={{ width: 18, height: 18, flexShrink: 0 }}
          resizeMode="contain"
          style={{ tintColor: colors.onSurfaceVariant }}
        />
      }
    >
      <PresentationBlocks
        blocks={blocks}
        slots={{
          'netWorth.metrics': () => (
            <MetricGridBlock
              rows={[
                {
                  label: 'Disponible total',
                  amount: detail.availableTotal,
                  tone: detail.availableTotal < 0 ? 'negative' : 'positive',
                },
                {
                  label: 'Deudas pendientes',
                  amount: detail.debtsTotal,
                  tone: detail.debtsTotal > 0 ? 'negative' : 'default',
                },
                { label: 'Por cobrar', amount: detail.receivablesTotal, tone: 'default' },
                { label: 'Ingreso mensual', amount: detail.monthlyIncome, tone: 'default' },
              ]}
            />
          ),
          'netWorth.total': () => (
            <>
              <AnswerDivider />
              <View layout={{ gap: spacing.xs }}>
                <Text {...typography.labelMd} color={colors.onSurfaceVariant} numberOfLines={1}>
                  Patrimonio neto registrado
                </Text>
                <View ref={amountRef} layout={{ alignSelf: 'flex-start' }}>
                  <AnswerAmount label={netLabel} tone={netWorth < 0 ? 'negative' : 'positive'} />
                </View>
                {detail.receivablesTotal > 0 && !readOnly ? (
                  <Button
                    variant={includeReceivables ? 'tonal' : 'subtle'}
                    size="sm"
                    title={includeReceivables ? 'Incluyendo por cobrar' : 'Sin por cobrar'}
                    accessibilityLabel={
                      includeReceivables
                        ? 'Excluir cuentas por cobrar del patrimonio'
                        : 'Incluir cuentas por cobrar en el patrimonio'
                    }
                    onPress={() => setIncludeReceivables((prev) => !prev)}
                    layout={{ alignSelf: 'flex-start', marginTop: spacing.xs }}
                  />
                ) : null}
              </View>
            </>
          ),
          'metric.caption': () => <InsightBlock text={answer.caption} />,
        }}
      />
    </AnswerFrame>
  )
}

export function RateComparisonAnswerCard({
  answer,
  blocks,
}: {
  answer: MetricAnswerOf<'rate_comparison'>
  blocks: readonly PresentationBlock[]
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  const maxRate = Math.max(
    ...answer.detail.rows.map((row) => (Number.isFinite(row.rateEA) ? row.rateEA : 0)),
    0.0001,
  )

  return (
    <AnswerFrame
      title={answer.title}
      leading={
        <Icon
          name="resumen"
          layout={{ width: 18, height: 18, flexShrink: 0 }}
          resizeMode="contain"
          style={{ tintColor: colors.onSurfaceVariant }}
        />
      }
    >
      <PresentationBlocks
        blocks={blocks}
        slots={{
          'rates.rows': () => (
            <View layout={{ gap: spacing.md }}>
              {answer.detail.rows.map((row) => (
                <View key={row.id} layout={{ gap: spacing.xs }}>
                  <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <Text
                      {...typography.bodyMd}
                      color={colors.onSurface}
                      numberOfLines={1}
                      layout={{ flex: 1, flexShrink: 1 }}
                    >
                      {row.label}
                    </Text>
                    <Text
                      font={fonts.tabularBold}
                      fontSize={typography.titleMd.fontSize}
                      lineHeight={typography.titleMd.lineHeight}
                      color={row.tone === 'debt' ? colors.error : colors.primary}
                      numberOfLines={1}
                      layout={{ flexShrink: 0 }}
                    >
                      {formatEARate(row.rateEA)}
                    </Text>
                  </View>
                  <HorizontalBar
                    ratio={row.rateEA / maxRate}
                    height={12}
                    color={row.tone === 'debt' ? colors.error : colors.primary}
                  />
                </View>
              ))}
            </View>
          ),
          'metric.caption': () => <InsightBlock text={answer.caption} />,
        }}
      />
    </AnswerFrame>
  )
}

export function IncomeSplitAnswerCard({
  blocks,
  answer,
  pulseEnabled,
  readOnly = false,
}: {
  answer: MetricAnswerOf<'income_split'>
  blocks: readonly PresentationBlock[]
  pulseEnabled: boolean
  readOnly?: boolean
}) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const detail = answer.detail
  const [excludeDebts, setExcludeDebts] = useState(false)
  const surplusRef = useRef<ViewRef | null>(null)

  const activeDebts = excludeDebts ? 0 : detail.debtPayments
  const activeSurplus = Math.max(0, detail.monthlyIncome - detail.recurringExpenses - activeDebts)
  const totalBase = Math.max(1, detail.monthlyIncome)

  const { viewRef: debtRowRef, gestureRecognizers: debtGestures } = usePressFeedback({
    enabled: !readOnly && detail.debtPayments > 0,
    onPress: () => setExcludeDebts((prev) => !prev),
    pressedScale: 0.985,
  })
  const { useValuePulse } =
    require('../../../../components/ui/useValuePulse') as typeof import('../../../../components/ui/useValuePulse')
  useValuePulse(surplusRef, { value: `${excludeDebts}`, enabled: pulseEnabled })

  const segments = [
    {
      key: 'expenses',
      share: Math.max(0, detail.recurringExpenses) / totalBase,
      color: colors.outline,
    },
    {
      key: 'debts',
      share: Math.max(0, activeDebts) / totalBase,
      color: colors.warning,
    },
    {
      key: 'surplus',
      share: Math.max(0, activeSurplus) / totalBase,
      color: colors.primary,
    },
  ]

  const rows = [
    {
      key: 'expenses',
      label: 'Gastos recurrentes',
      amount: detail.recurringExpenses,
      color: colors.outline,
      excluded: false,
    },
    {
      key: 'debts',
      label: 'Cuotas de deudas',
      amount: detail.debtPayments,
      color: colors.warning,
      excluded: excludeDebts,
    },
    {
      key: 'surplus',
      label: 'Excedente potencial',
      amount: detail.monthlyIncome - detail.recurringExpenses - activeDebts,
      color: colors.primary,
      excluded: false,
    },
  ]

  return (
    <AnswerFrame
      title={answer.title}
      leading={
        <Icon
          name="resumen"
          layout={{ width: 18, height: 18, flexShrink: 0 }}
          resizeMode="contain"
          style={{ tintColor: colors.onSurfaceVariant }}
        />
      }
    >
      <PresentationBlocks
        blocks={blocks}
        slots={{
          'income.monthly': () => (
            <View layout={{ gap: spacing.xxs }}>
              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing.sm,
                }}
              >
                <AnswerAmount label={formatCOP(detail.monthlyIncome)} />
                <Text {...typography.labelMd} color={colors.onSurfaceVariant} numberOfLines={1}>
                  100%
                </Text>
              </View>
              <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                {detail.debtPayments > 0 && !readOnly
                  ? 'Toca «Cuotas de deudas» para simular sin ellas.'
                  : answer.caption}
              </Text>
            </View>
          ),
          'income.distribution': () => <StackedShareBar segments={segments} height={12} />,
          'income.rows': () => (
            <View layout={{ gap: spacing.xs }}>
              {rows.map((row) => {
                const isDebtRow = row.key === 'debts' && !readOnly && detail.debtPayments > 0
                const share = row.excluded
                  ? undefined
                  : sharePercent(Math.max(0, row.amount) / totalBase)
                return (
                  <View
                    key={row.key}
                    ref={isDebtRow ? debtRowRef : undefined}
                    isUserInteractionEnabled={isDebtRow}
                    gestureRecognizers={isDebtRow ? debtGestures : undefined}
                    layout={{
                      minHeight: 40,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: spacing.sm,
                    }}
                    style={{ opacity: row.excluded ? 0.48 : 1 }}
                  >
                    {row.excluded ? (
                      <View
                        layout={{ width: 8, height: 8, borderWidth: 1.5, flexShrink: 0 }}
                        style={{ borderColor: colors.outline, cornerRadius: radii.full }}
                      />
                    ) : (
                      <ShareDot color={row.color} />
                    )}
                    <Text
                      {...typography.bodyMd}
                      color={row.excluded ? colors.onSurfaceVariant : colors.onSurface}
                      numberOfLines={1}
                      layout={{ flex: 1, flexShrink: 1 }}
                    >
                      {row.label}
                    </Text>
                    <Text
                      font={fonts.tabularBold}
                      fontSize={typography.titleMd.fontSize}
                      lineHeight={typography.titleMd.lineHeight}
                      color={
                        row.excluded
                          ? colors.onSurfaceVariant
                          : row.amount < 0
                            ? colors.error
                            : colors.onSurface
                      }
                      numberOfLines={1}
                      layout={{ flexShrink: 0 }}
                    >
                      {formatCOP(row.amount)}
                    </Text>
                    <Text
                      {...typography.labelSm}
                      color={colors.onSurfaceVariant}
                      numberOfLines={1}
                      textAlign="end"
                      layout={{ minWidth: 34, flexShrink: 0 }}
                    >
                      {share === undefined ? '—' : `${share}%`}
                    </Text>
                  </View>
                )
              })}
            </View>
          ),
          'income.surplus': () => (
            <>
              <AnswerDivider />
              <View ref={surplusRef} layout={{ gap: spacing.xxs }}>
                <Text {...typography.labelMd} color={colors.onSurfaceVariant} numberOfLines={1}>
                  {excludeDebts
                    ? 'Excedente mensual simulado sin deudas'
                    : 'Excedente mensual potencial sin deudas'}
                </Text>
                <Text
                  font={fonts.tabularBold}
                  fontSize={typography.headlineLg.fontSize}
                  lineHeight={typography.headlineLg.lineHeight}
                  color={detail.surplusWithoutDebts < 0 ? colors.error : colors.primary}
                  numberOfLines={1}
                >
                  {formatCOP(detail.surplusWithoutDebts)}
                </Text>
              </View>
            </>
          ),
        }}
      />
    </AnswerFrame>
  )
}
