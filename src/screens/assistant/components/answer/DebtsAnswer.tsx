import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { Fragment, memo, useMemo, useRef, useState } from 'react'
import { AmountSlider, Badge, Button, SegmentedControl } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { AnswerDebtRow, ChatAnswer } from '../../../../domain/chat/query/types'
import { addMonthsClamped, buildDebtPlan, type DebtStrategy } from '../../../../domain/debtPlan'
import { formatCOP, formatSpanishDate, todayISODate } from '../../../../domain/format'
import { eaToMonthlyRate } from '../../../../domain/rates'
import type { Debt } from '../../../../domain/types'
import { useTheme } from '../../../../theme/tokens'
import { ExpandableRows } from '../ExpandableRows'
import { EVENT_PREVIEW_COUNT } from './answerLabels'
import {
  AnswerAmount,
  AnswerDivider,
  AnswerFooter,
  AnswerFrame,
  MetaChip,
  MetricGridCell,
  ShareDot,
  StackedShareBar,
} from './answerParts'
import { useAnswerPulseEnabled } from './MetricAnswer'
import type { AnswerPayDebtHandler, AnswerUndoDebtPaymentHandler } from './types'

type DebtsAnswerData = Extract<ChatAnswer, { kind: 'debts' }>

/** Extra-payment chips shown by the inline simulator. */
export const EXTRA_PAYMENT_PRESETS = [50_000, 100_000, 200_000] as const

const STRATEGY_OPTIONS = [
  { value: 'avalanche', label: 'Avalancha' },
  { value: 'snowball', label: 'Bola de nieve' },
] as const

export interface ExtraPaymentImpact {
  /** Extra monthly principal used for the estimate. */
  extraAmount: number
  /** Months removed from the payoff plan; null when the plan cannot finish. */
  monthsSaved: number | null
  /** Interest no longer paid; null when full debt data is unavailable. */
  interestSaved: number | null
  /** Resulting payoff horizon in months; null when unknown. */
  simulatedMonths: number | null
  /** True when only the answer rows were available (interest is not estimated). */
  estimated: boolean
}

export interface DebtAnswerScenarioOptions {
  strategy?: DebtStrategy
  targetDebtId?: string
}

export interface DebtAnswerScenario {
  impact: ExtraPaymentImpact
  payoffDateISO: string | null
  /** Current monthly commitment for the simulated scope; null if unknown. */
  monthlyCommitted: number | null
  strategy: DebtStrategy
  targetDebtId: string | null
}

export interface InstallmentSplit {
  interest: number
  principal: number
  total: number
  interestPercent: number
  principalPercent: number
}

/** Monthly principal vs. interest split estimated from current balance and EA rate. */
export function singleDebtInstallmentSplit(debt: Debt): InstallmentSplit | null {
  if (
    !debt.active ||
    !Number.isFinite(debt.balance) ||
    debt.balance <= 0 ||
    !Number.isFinite(debt.monthlyPayment) ||
    debt.monthlyPayment <= 0 ||
    !Number.isFinite(debt.annualRateEA) ||
    debt.annualRateEA <= 0
  ) {
    return null
  }
  const monthlyRate = eaToMonthlyRate(debt.annualRateEA)
  if (!Number.isFinite(monthlyRate) || monthlyRate <= 0) return null
  const payment = Math.round(debt.monthlyPayment)
  const interest = Math.min(payment, Math.round(debt.balance * monthlyRate))
  const principal = Math.max(0, payment - interest)
  const total = interest + principal
  if (total <= 0) return null
  const interestPercent = Math.round((interest / total) * 100)
  return {
    interest,
    principal,
    total,
    interestPercent,
    principalPercent: 100 - interestPercent,
  }
}

function activeDebtRows(rows: readonly AnswerDebtRow[], targetDebtId?: string): AnswerDebtRow[] {
  return rows.filter(
    (row) =>
      Number.isFinite(row.balance) &&
      row.balance > 0 &&
      (targetDebtId === undefined || row.debtId === targetDebtId),
  )
}

/** Suggested slider ceiling adapted to the simulated debt balance and payment. */
export function suggestedExtraPaymentMax(
  rows: readonly AnswerDebtRow[],
  targetDebtId?: string,
): number {
  const activeRows = activeDebtRows(rows, targetDebtId)
  if (activeRows.length === 0) return EXTRA_PAYMENT_PRESETS[2]

  let totalBalance = 0
  let totalPayment = 0
  for (const row of activeRows) {
    totalBalance += Math.max(0, Math.round(row.balance))
    if (Number.isFinite(row.monthlyPayment)) {
      totalPayment += Math.max(0, Math.round(row.monthlyPayment))
    }
  }
  return Math.max(
    1,
    Math.min(totalBalance, Math.max(200_000, totalPayment * 3, Math.round(totalBalance * 0.5))),
  )
}

/**
 * Estimates a full inline debt scenario (savings, payoff date and monthly commitment)
 * without mutating state.
 */
export function simulateDebtAnswerScenario(
  rows: readonly AnswerDebtRow[],
  extraAmount: number,
  debts?: readonly Debt[],
  todayISO?: string,
  options: DebtAnswerScenarioOptions = {},
): DebtAnswerScenario | null {
  const extra = Number.isFinite(extraAmount) && extraAmount > 0 ? Math.round(extraAmount) : 0
  const strategy: DebtStrategy = options.strategy ?? 'avalanche'
  const targetDebtId = options.targetDebtId
  const activeRows = activeDebtRows(rows, targetDebtId)
  if (extra === 0 || activeRows.length === 0) return null

  const referenceDate = todayISO ?? todayISODate()

  if (debts !== undefined && debts.length > 0) {
    const rowIds = new Set(activeRows.map((row) => row.debtId))
    const relevant = debts.filter(
      (debt) =>
        rowIds.has(debt.id) && debt.active && Number.isFinite(debt.balance) && debt.balance > 0,
    )
    if (relevant.length > 0) {
      const plan = buildDebtPlan(relevant, {
        strategy,
        extraMonthly: extra,
        todayISO: referenceDate,
      })
      return {
        impact: {
          extraAmount: extra,
          monthsSaved: plan.monthsSaved,
          interestSaved: plan.stuckDebtIds.length === 0 ? Math.max(0, plan.interestSaved) : null,
          simulatedMonths: plan.months,
          estimated: false,
        },
        payoffDateISO: plan.debtFreeDateISO,
        monthlyCommitted: plan.monthlyCommitted > 0 ? Math.round(plan.monthlyCommitted) : null,
        strategy,
        targetDebtId: targetDebtId ?? null,
      }
    }
  }

  // Rows only: interest and freed minimums are unknown, so the estimate keeps
  // to a principal / payment horizon and never invents an interest figure.
  let totalBalance = 0
  let totalPayment = 0
  for (const row of activeRows) {
    totalBalance += Math.max(0, Math.round(row.balance))
    if (Number.isFinite(row.monthlyPayment)) {
      totalPayment += Math.max(0, Math.round(row.monthlyPayment))
    }
  }
  if (totalBalance <= 0 || totalPayment <= 0) {
    return {
      impact: {
        extraAmount: extra,
        monthsSaved: null,
        interestSaved: null,
        simulatedMonths: null,
        estimated: true,
      },
      payoffDateISO: null,
      monthlyCommitted: null,
      strategy,
      targetDebtId: targetDebtId ?? null,
    }
  }

  const baselineMonths = Math.ceil(totalBalance / totalPayment)
  const simulatedMonths = Math.ceil(totalBalance / (totalPayment + extra))
  return {
    impact: {
      extraAmount: extra,
      monthsSaved: Math.max(0, baselineMonths - simulatedMonths),
      interestSaved: null,
      simulatedMonths,
      estimated: true,
    },
    payoffDateISO: addMonthsClamped(referenceDate, simulatedMonths),
    monthlyCommitted: totalPayment,
    strategy,
    targetDebtId: targetDebtId ?? null,
  }
}

/**
 * Estimates what an extra monthly payment would do without touching state.
 * With full debt records it reuses the month-by-month plan; with only answer
 * rows it falls back to a principal divided by payment approximation.
 */
export function simulateExtraPaymentForAnswer(
  rows: readonly AnswerDebtRow[],
  extraAmount: number,
  debts?: readonly Debt[],
  todayISO?: string,
  options?: DebtAnswerScenarioOptions,
): ExtraPaymentImpact | null {
  return simulateDebtAnswerScenario(rows, extraAmount, debts, todayISO, options)?.impact ?? null
}

export function extraPaymentMonthsLabel(impact: ExtraPaymentImpact): string {
  if (impact.monthsSaved === null) return 'No estimable'
  if (impact.monthsSaved <= 0) return 'Sin reducción'
  return impact.monthsSaved === 1 ? '1 mes menos' : `${impact.monthsSaved} meses menos`
}

export function extraPaymentInterestLabel(impact: ExtraPaymentImpact): string {
  if (impact.interestSaved === null) {
    return impact.estimated ? 'Requiere datos completos' : 'No estimable'
  }
  return impact.interestSaved <= 0 ? 'Sin ahorro' : `${formatCOP(impact.interestSaved)} menos`
}

export interface DebtsAnswerProps {
  answer: DebtsAnswerData
  onPayDebt?: AnswerPayDebtHandler
  inlineDebtPayment?: { readonly summary: string }
  onUndoDebtPayment?: AnswerUndoDebtPaymentHandler
  /** Full debt records; when present the estimate includes interest savings. */
  debts?: readonly Debt[]
  /** Reference date for the payoff estimate. Defaults to today. */
  todayISO?: string
  /** Archived history turns stay strictly read-only without inline simulation controls. */
  readOnly?: boolean
}

const DebtRow = memo(function DebtRow({ row }: { row: AnswerDebtRow }) {
  const { colors, fonts, spacing, typography } = useTheme()
  const ref = useRef<ViewRef | null>(null)
  const balanceLabel = formatCOP(row.balance)
  const paymentLabel = formatCOP(row.monthlyPayment)
  const debtA11yLabel = `Deuda ${row.name}. Saldo ${balanceLabel}. Cuota mensual ${paymentLabel}.`

  useAccessibility(ref, debtA11yLabel, 'text', true, false, () => {})

  return (
    <View
      ref={ref}
      layout={{
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        paddingVertical: spacing.sm,
      }}
    >
      <View layout={{ flex: 1, flexShrink: 1, gap: spacing.xxs }}>
        <Text {...typography.titleMd} color={colors.onSurface} numberOfLines={1}>
          {row.name}
        </Text>
        <Text {...typography.bodySm} color={colors.onSurfaceVariant} numberOfLines={1}>
          {`Cuota ${paymentLabel}`}
        </Text>
      </View>

      <Text
        color={colors.onSurface}
        font={fonts.tabularBold}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        numberOfLines={1}
        layout={{ flexShrink: 0 }}
      >
        {balanceLabel}
      </Text>
    </View>
  )
})

export function DebtsAnswer({
  answer,
  onPayDebt,
  inlineDebtPayment,
  onUndoDebtPayment,
  debts,
  todayISO,
  readOnly = false,
}: DebtsAnswerProps) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const totalRef = useRef<ViewRef | null>(null)
  const amountRef = useRef<ViewRef | null>(null)
  const nextPaymentRef = useRef<ViewRef | null>(null)
  const impactRef = useRef<ViewRef | null>(null)
  const pulseEnabled = useAnswerPulseEnabled()
  const [simulatorOpen, setSimulatorOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [extraAmount, setExtraAmount] = useState<number>(EXTRA_PAYMENT_PRESETS[0])
  const [committedAmount, setCommittedAmount] = useState<number>(EXTRA_PAYMENT_PRESETS[0])
  const [targetDebtId, setTargetDebtId] = useState<string | undefined>(undefined)
  const [strategy, setStrategy] = useState<DebtStrategy>('avalanche')
  // Last preview of the active slider gesture. The release can land in the
  // same frame as the final drag move, when AmountSlider reports the previous
  // frame's value; the last preview is the one the user saw on screen.
  const extraPreviewRef = useRef<number | null>(null)

  const totalLabel = formatCOP(answer.total)
  const nextPayment = answer.nextPayment
  const nextPaymentDate = nextPayment ? formatSpanishDate(nextPayment.dateISO, 'medium') : undefined

  const activeRows = useMemo(() => activeDebtRows(answer.rows), [answer.rows])
  const matchingDebtCount = useMemo(() => {
    if (!debts || debts.length === 0) return 0
    const rowIds = new Set(activeRows.map((row) => row.debtId))
    return debts.filter(
      (debt) =>
        rowIds.has(debt.id) && debt.active && Number.isFinite(debt.balance) && debt.balance > 0,
    ).length
  }, [activeRows, debts])

  const effectiveTargetDebtId =
    targetDebtId !== undefined && activeRows.some((row) => row.debtId === targetDebtId)
      ? targetDebtId
      : undefined
  const canSimulate = !readOnly && activeRows.length > 0
  const showTargetSelector = activeRows.length > 1
  const showStrategySelector = effectiveTargetDebtId === undefined && matchingDebtCount > 1
  const suggestedMax = useMemo(
    () => suggestedExtraPaymentMax(activeRows, effectiveTargetDebtId),
    [activeRows, effectiveTargetDebtId],
  )
  const canCollapse = answer.rows.length > EVENT_PREVIEW_COUNT
  const scenario = useMemo(
    () =>
      canSimulate && simulatorOpen
        ? simulateDebtAnswerScenario(answer.rows, extraAmount, debts, todayISO, {
            strategy,
            targetDebtId: effectiveTargetDebtId,
          })
        : null,
    [
      answer.rows,
      canSimulate,
      debts,
      effectiveTargetDebtId,
      extraAmount,
      simulatorOpen,
      strategy,
      todayISO,
    ],
  )
  const impact = scenario?.impact ?? null
  const canReset =
    extraAmount !== EXTRA_PAYMENT_PRESETS[0] ||
    effectiveTargetDebtId !== undefined ||
    strategy !== 'avalanche'

  const payoffDateLabel = scenario?.payoffDateISO
    ? formatSpanishDate(scenario.payoffDateISO, 'medium')
    : 'No estimable'
  const payoffCaption =
    impact?.simulatedMonths !== null && impact?.simulatedMonths !== undefined
      ? impact.simulatedMonths === 1
        ? '1 mes'
        : `${impact.simulatedMonths} meses`
      : undefined
  const monthlyTotalLabel =
    scenario?.monthlyCommitted !== null && scenario?.monthlyCommitted !== undefined
      ? formatCOP(scenario.monthlyCommitted + extraAmount)
      : formatCOP(extraAmount)
  const monthlyTotalCaption =
    scenario?.monthlyCommitted !== null && scenario?.monthlyCommitted !== undefined
      ? 'Cuotas + abono'
      : 'Solo abono extra'

  const impactA11yLabel = impact
    ? `Abono extra de ${formatCOP(impact.extraAmount)}. Plazo: ${extraPaymentMonthsLabel(impact)}. Intereses: ${extraPaymentInterestLabel(impact)}. Libre de deudas: ${payoffDateLabel}. Total al mes: ${monthlyTotalLabel}. ${impact.estimated ? 'Cálculo aproximado; no modifica tus deudas.' : 'Simulación; no modifica tus deudas.'}`
    : undefined
  // Pulse only on discrete selections or drag end, never on every drag frame.
  const impactPulseValue =
    impact && committedAmount === extraAmount
      ? `${committedAmount}|${strategy}|${effectiveTargetDebtId ?? 'all'}`
      : undefined

  const { useValuePulse } =
    require('../../../../components/ui/useValuePulse') as typeof import('../../../../components/ui/useValuePulse')
  useValuePulse(amountRef, { value: totalLabel, enabled: pulseEnabled })
  useValuePulse(impactRef, {
    value: impactPulseValue,
    enabled: pulseEnabled && impact !== null,
  })
  useAccessibility(
    totalRef,
    `Total ${totalLabel}. ${answer.caption}`,
    'text',
    true,
    false,
    () => {},
  )
  useAccessibility(
    nextPaymentRef,
    nextPayment && nextPaymentDate
      ? `Próximo pago: ${nextPayment.debtName}, ${nextPaymentDate}, ${formatCOP(nextPayment.amount)}.`
      : undefined,
    'text',
    true,
    false,
    () => {},
  )
  useAccessibility(impactRef, impactA11yLabel, 'text', true, false, () => {})

  // Commit settles slider and pulse on the same number: the last preview when
  // the gesture just ended, or the reported value for typed/restored amounts.
  const commitExtra = (value: number) => {
    const final = extraPreviewRef.current ?? value
    extraPreviewRef.current = null
    setExtraAmount(final)
    setCommittedAmount(final)
  }

  const applyPreset = (amount: number) => {
    setExtraAmount(amount)
    setCommittedAmount(amount)
  }

  const resetSimulator = () => {
    extraPreviewRef.current = null
    setExtraAmount(EXTRA_PAYMENT_PRESETS[0])
    setCommittedAmount(EXTRA_PAYMENT_PRESETS[0])
    setTargetDebtId(undefined)
    setStrategy('avalanche')
  }

  return (
    <AnswerFrame
      title={answer.title}
      trailing={<MetaChip label={answer.caption} />}
      headerRef={totalRef}
    >
      <View ref={amountRef} layout={{ alignSelf: 'flex-start' }}>
        <AnswerAmount label={totalLabel} negative={answer.total < 0} />
      </View>

      {answer.rows.length > 0 ? <AnswerDivider /> : null}

      <ExpandableRows
        rows={answer.rows}
        limit={EVENT_PREVIEW_COUNT}
        expanded={expanded}
        renderRow={(row, index) => (
          <Fragment key={row.debtId}>
            {index > 0 ? <AnswerDivider /> : null}
            <DebtRow row={row} />
          </Fragment>
        )}
      />

      {canCollapse ? (
        <Button
          variant="ghost"
          size="sm"
          title={expanded ? 'Ver menos' : `Ver todas (${answer.rows.length})`}
          accessibilityLabel={
            expanded ? 'Ver menos deudas' : `Ver todas las deudas: ${answer.rows.length}`
          }
          onPress={() => setExpanded((value) => !value)}
          layout={{ alignSelf: 'flex-start' }}
        />
      ) : null}

      {(() => {
        const singleDebt =
          answer.rows.length === 1 && debts
            ? debts.find((debt) => debt.id === answer.rows[0]?.debtId)
            : undefined
        const split = singleDebt ? singleDebtInstallmentSplit(singleDebt) : null
        if (!split) return null
        return (
          <View layout={{ gap: spacing.xs }}>
            <AnswerDivider />
            <Text {...typography.labelMd} color={colors.onSurfaceVariant} numberOfLines={1}>
              Composición de tu cuota
            </Text>
            <StackedShareBar
              height={10}
              segments={[
                { key: 'principal', share: split.principal / split.total, color: colors.primary },
                { key: 'interest', share: split.interest / split.total, color: colors.warning },
              ]}
            />
            <View
              layout={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: spacing.md,
              }}
            >
              <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                <ShareDot color={colors.primary} />
                <Text {...typography.labelSm} color={colors.onSurfaceVariant} numberOfLines={1}>
                  {`Capital ${formatCOP(split.principal)} (${split.principalPercent}%)`}
                </Text>
              </View>
              <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                <ShareDot color={colors.warning} />
                <Text {...typography.labelSm} color={colors.onSurfaceVariant} numberOfLines={1}>
                  {`Interés ${formatCOP(split.interest)} (${split.interestPercent}%)`}
                </Text>
              </View>
            </View>
          </View>
        )
      })()}

      {nextPayment && nextPaymentDate ? (
        <View layout={{ gap: 0 }}>
          <AnswerDivider />
          <View
            ref={nextPaymentRef}
            layout={{
              minHeight: 44,
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.md,
              paddingTop: spacing.md,
            }}
          >
            <View layout={{ flex: 1, flexShrink: 1, gap: spacing.xxs }}>
              <Text {...typography.labelMd} color={colors.onSurfaceVariant} numberOfLines={1}>
                Próximo pago
              </Text>
              <Text {...typography.bodyMd} color={colors.onSurface} numberOfLines={1}>
                {`${nextPayment.debtName} · ${nextPaymentDate}`}
              </Text>
            </View>
            <Text
              color={colors.onSurface}
              font={fonts.tabularBold}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              numberOfLines={1}
              layout={{ flexShrink: 0 }}
            >
              {formatCOP(nextPayment.amount)}
            </Text>
          </View>
        </View>
      ) : null}

      {inlineDebtPayment ? (
        <View layout={{ gap: 0 }}>
          <AnswerDivider />
          <View
            layout={{
              minHeight: 44,
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.sm,
              paddingTop: spacing.sm,
            }}
          >
            <Badge label="Pagado" tone="primary" size="sm" layout={{ flexShrink: 0 }} />
            <Text
              {...typography.bodySm}
              color={colors.onSurfaceVariant}
              numberOfLines={1}
              layout={{ flex: 1, flexShrink: 1 }}
            >
              {inlineDebtPayment.summary}
            </Text>
            {onUndoDebtPayment ? (
              <Button
                variant="ghost"
                size="sm"
                title="Deshacer"
                accessibilityLabel={`Deshacer pago: ${inlineDebtPayment.summary}`}
                onPress={onUndoDebtPayment}
                layout={{ flexShrink: 0 }}
              />
            ) : null}
          </View>
        </View>
      ) : null}

      {canSimulate || (nextPayment && onPayDebt) ? (
        <View layout={{ gap: spacing.sm }}>
          <AnswerFooter>
            {canSimulate ? (
              <Button
                variant="ghost"
                size="sm"
                title={simulatorOpen ? 'Ocultar simulador' : 'Simular abono extra'}
                accessibilityLabel={
                  simulatorOpen
                    ? 'Ocultar simulador de abono extra'
                    : 'Simular abono extra y ver el ahorro estimado'
                }
                onPress={() => setSimulatorOpen((value) => !value)}
              />
            ) : null}
            {nextPayment && onPayDebt ? (
              <Button
                variant="subtle"
                size="sm"
                title="Pagar cuota"
                accessibilityLabel={`Pagar cuota: ${nextPayment.debtName}`}
                onPress={() => onPayDebt(nextPayment.debtId, nextPayment.dateISO)}
              />
            ) : null}
          </AnswerFooter>
          {canSimulate && simulatorOpen ? (
            <View
              layout={{ gap: spacing.md, padding: spacing.md }}
              style={{ background: colors.surfaceContainerLow, cornerRadius: radii.md }}
            >
              <AmountSlider
                label="Abono extra mensual"
                value={extraAmount}
                suggestedMax={suggestedMax}
                onChange={(value) => {
                  extraPreviewRef.current = value
                  setExtraAmount(value)
                }}
                onChangeEnd={commitExtra}
              />

              <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
                {EXTRA_PAYMENT_PRESETS.map((preset) => {
                  const selected = extraAmount === preset
                  return (
                    <Button
                      key={preset}
                      variant={selected ? 'tonal' : 'subtle'}
                      size="sm"
                      title={`+${formatCOP(preset)}`}
                      accessibilityLabel={`Abonar ${formatCOP(preset)} extra al mes`}
                      onPress={() => applyPreset(preset)}
                      layout={{ flex: 1 }}
                    />
                  )
                })}
              </View>

              {showTargetSelector ? (
                <View layout={{ gap: spacing.xs }}>
                  <Text {...typography.labelMd} color={colors.onSurfaceVariant} numberOfLines={1}>
                    Aplicar a
                  </Text>
                  <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
                    <Button
                      variant={effectiveTargetDebtId === undefined ? 'tonal' : 'subtle'}
                      size="sm"
                      title="Todas"
                      accessibilityLabel="Simular abono en todas las deudas"
                      onPress={() => setTargetDebtId(undefined)}
                    />
                    {activeRows.map((row) => (
                      <Button
                        key={row.debtId}
                        variant={effectiveTargetDebtId === row.debtId ? 'tonal' : 'subtle'}
                        size="sm"
                        title={row.name}
                        accessibilityLabel={`Simular abono solo en ${row.name}`}
                        onPress={() => setTargetDebtId(row.debtId)}
                      />
                    ))}
                  </View>
                </View>
              ) : null}

              {showStrategySelector ? (
                <SegmentedControl
                  options={STRATEGY_OPTIONS}
                  value={strategy}
                  onChange={setStrategy}
                  fullWidth
                />
              ) : null}

              {impact && scenario ? (
                <View ref={impactRef} layout={{ gap: spacing.md }}>
                  <AnswerDivider />
                  <View layout={{ flexDirection: 'row', gap: spacing.lg }}>
                    <MetricGridCell
                      label="Plazo ahorrado"
                      value={extraPaymentMonthsLabel(impact)}
                      tone={
                        impact.monthsSaved !== null && impact.monthsSaved > 0
                          ? 'positive'
                          : 'default'
                      }
                      tabular={false}
                    />
                    <MetricGridCell
                      label="Intereses ahorrados"
                      value={
                        impact.interestSaved !== null && impact.interestSaved > 0
                          ? formatCOP(impact.interestSaved)
                          : extraPaymentInterestLabel(impact)
                      }
                      tone={
                        impact.interestSaved !== null && impact.interestSaved > 0
                          ? 'positive'
                          : 'default'
                      }
                      tabular={impact.interestSaved !== null && impact.interestSaved > 0}
                    />
                  </View>
                  <View layout={{ flexDirection: 'row', gap: spacing.lg }}>
                    <MetricGridCell
                      label="Libre de deudas"
                      value={payoffDateLabel}
                      caption={payoffCaption}
                      tabular={false}
                    />
                    <MetricGridCell
                      label="Total al mes"
                      value={monthlyTotalLabel}
                      caption={monthlyTotalCaption}
                    />
                  </View>
                </View>
              ) : (
                <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                  Mueve el deslizador o elige un monto para ver el ahorro estimado.
                </Text>
              )}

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
                  {impact?.estimated
                    ? 'Cálculo aproximado; no modifica tus deudas.'
                    : 'Simulación · No modifica tus deudas.'}
                </Text>
                {canReset ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    title="Restablecer"
                    accessibilityLabel="Restablecer simulación de abono extra"
                    onPress={resetSimulator}
                    layout={{ flexShrink: 0 }}
                  />
                ) : null}
              </View>
            </View>
          ) : null}
        </View>
      ) : null}
    </AnswerFrame>
  )
}
