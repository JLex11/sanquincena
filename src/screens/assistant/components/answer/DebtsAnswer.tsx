import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { Fragment, memo, useMemo, useRef, useState } from 'react'
import { Badge, Button } from '../../../../components/ui'
import { IconTile } from '../../../../components/ui/TabSurface'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { AnswerDebtRow, ChatAnswer } from '../../../../domain/chat/query/types'
import { buildDebtPlan } from '../../../../domain/debtPlan'
import { formatCOP, formatSpanishDate, todayISODate } from '../../../../domain/format'
import type { Debt } from '../../../../domain/types'
import { useTheme } from '../../../../theme/tokens'
import { ExpandableRows } from '../ExpandableRows'
import { EVENT_PREVIEW_COUNT } from './answerLabels'
import { AnswerAmount, AnswerDivider, MetaChip } from './answerParts'
import { useAnswerPulseEnabled } from './MetricAnswer'
import type { AnswerPayDebtHandler, AnswerUndoDebtPaymentHandler } from './types'

type DebtsAnswerData = Extract<ChatAnswer, { kind: 'debts' }>

/** Extra-payment chips shown by the inline simulator. */
export const EXTRA_PAYMENT_PRESETS = [50_000, 100_000, 200_000] as const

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
): ExtraPaymentImpact | null {
  const extra = Number.isFinite(extraAmount) && extraAmount > 0 ? Math.round(extraAmount) : 0
  const activeRows = rows.filter((row) => Number.isFinite(row.balance) && row.balance > 0)
  if (extra === 0 || activeRows.length === 0) return null

  if (debts !== undefined && debts.length > 0) {
    const rowIds = new Set(activeRows.map((row) => row.debtId))
    const relevant = debts.filter(
      (debt) =>
        rowIds.has(debt.id) && debt.active && Number.isFinite(debt.balance) && debt.balance > 0,
    )
    if (relevant.length > 0) {
      const plan = buildDebtPlan(relevant, {
        strategy: 'avalanche',
        extraMonthly: extra,
        todayISO: todayISO ?? todayISODate(),
      })
      return {
        extraAmount: extra,
        monthsSaved: plan.monthsSaved,
        interestSaved: plan.stuckDebtIds.length === 0 ? Math.max(0, plan.interestSaved) : null,
        simulatedMonths: plan.months,
        estimated: false,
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
      extraAmount: extra,
      monthsSaved: null,
      interestSaved: null,
      simulatedMonths: null,
      estimated: true,
    }
  }

  const baselineMonths = Math.ceil(totalBalance / totalPayment)
  const simulatedMonths = Math.ceil(totalBalance / (totalPayment + extra))
  return {
    extraAmount: extra,
    monthsSaved: Math.max(0, baselineMonths - simulatedMonths),
    interestSaved: null,
    simulatedMonths,
    estimated: true,
  }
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
  onOpenDebts?: () => void
  onOpenDebtPlan?: () => void
  /** Full debt records; when present the estimate includes interest savings. */
  debts?: readonly Debt[]
  /** Reference date for the payoff estimate. Defaults to today. */
  todayISO?: string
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
        paddingVertical: spacing.xs,
      }}
    >
      <IconTile icon="debts" />
      <View layout={{ flex: 1, flexShrink: 1, gap: spacing.xxs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          numberOfLines={1}
        >
          {row.name}
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={1}
        >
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
  onOpenDebts,
  onOpenDebtPlan,
  debts,
  todayISO,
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

  const totalLabel = formatCOP(answer.total)
  const nextPayment = answer.nextPayment
  const nextPaymentDate = nextPayment ? formatSpanishDate(nextPayment.dateISO, 'medium') : undefined

  const canSimulate = answer.rows.some((row) => Number.isFinite(row.balance) && row.balance > 0)
  const canCollapse = answer.rows.length > EVENT_PREVIEW_COUNT
  const impact = useMemo(
    () =>
      canSimulate && simulatorOpen
        ? simulateExtraPaymentForAnswer(answer.rows, extraAmount, debts, todayISO)
        : null,
    [answer.rows, canSimulate, debts, extraAmount, simulatorOpen, todayISO],
  )

  const impactA11yLabel = impact
    ? `Abono extra de ${formatCOP(impact.extraAmount)}. Plazo: ${extraPaymentMonthsLabel(impact)}. Intereses: ${extraPaymentInterestLabel(impact)}. ${impact.estimated ? 'Cálculo aproximado; no modifica tus deudas.' : 'Cálculo estimado; no modifica tus deudas.'}`
    : undefined
  const impactPulseValue = impact ? `${impact.monthsSaved}|${impact.interestSaved}` : undefined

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

  return (
    <View layout={{ gap: spacing.md }}>
      <View ref={totalRef} layout={{ gap: spacing.xs }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight={typography.titleLg.fontWeight}
            numberOfLines={1}
            layout={{ flex: 1, flexShrink: 1 }}
          >
            {answer.title}
          </Text>
          <MetaChip label={answer.caption} />
        </View>
        <View ref={amountRef} layout={{ alignSelf: 'flex-start' }}>
          <AnswerAmount label={totalLabel} negative={answer.total < 0} />
        </View>
      </View>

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
              paddingVertical: spacing.sm,
            }}
          >
            <View layout={{ flex: 1, flexShrink: 1, gap: spacing.xxs }}>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight={typography.labelMd.fontWeight}
                numberOfLines={1}
              >
                Próximo pago
              </Text>
              <Text
                color={colors.onSurface}
                fontSize={typography.bodyMd.fontSize}
                lineHeight={typography.bodyMd.lineHeight}
                fontWeight={typography.bodyMd.fontWeight}
                numberOfLines={1}
              >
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
              paddingVertical: spacing.xs,
            }}
          >
            <Badge label="Pagado" tone="primary" size="sm" layout={{ flexShrink: 0 }} />
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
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

      {canSimulate || (nextPayment && onPayDebt) || onOpenDebts || onOpenDebtPlan ? (
        <View layout={{ gap: spacing.sm }}>
          <AnswerDivider />
          <View
            layout={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: spacing.sm,
            }}
          >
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
            {onOpenDebts ? (
              <Button
                variant="ghost"
                size="sm"
                title="Ver deudas"
                accessibilityLabel="Ver deudas y tarjetas"
                onPress={onOpenDebts}
              />
            ) : onOpenDebtPlan && !(canSimulate && simulatorOpen) ? (
              <Button
                variant="ghost"
                size="sm"
                title="Abrir plan de pago"
                accessibilityLabel="Abrir plan de pago de deudas"
                onPress={onOpenDebtPlan}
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
          </View>
          {canSimulate && simulatorOpen ? (
            <View
              layout={{ gap: spacing.sm, padding: spacing.md }}
              style={{ background: colors.surfaceContainerLow, cornerRadius: radii.md }}
            >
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
                      onPress={() => setExtraAmount(preset)}
                      layout={{ flex: 1 }}
                    />
                  )
                })}
              </View>
              {impact ? (
                <View ref={impactRef} layout={{ gap: spacing.xs }}>
                  <View layout={{ flexDirection: 'row', gap: spacing.md }}>
                    <View layout={{ flex: 1, gap: spacing.xxs }}>
                      <Text
                        color={colors.onSurfaceVariant}
                        fontSize={typography.labelMd.fontSize}
                        lineHeight={typography.labelMd.lineHeight}
                        fontWeight={typography.labelMd.fontWeight}
                        numberOfLines={1}
                      >
                        Plazo
                      </Text>
                      <Text
                        color={colors.primary}
                        fontSize={typography.titleMd.fontSize}
                        lineHeight={typography.titleMd.lineHeight}
                        fontWeight={typography.titleMd.fontWeight}
                        numberOfLines={1}
                      >
                        {extraPaymentMonthsLabel(impact)}
                      </Text>
                    </View>
                    <View layout={{ flex: 1, gap: spacing.xxs }}>
                      <Text
                        color={colors.onSurfaceVariant}
                        fontSize={typography.labelMd.fontSize}
                        lineHeight={typography.labelMd.lineHeight}
                        fontWeight={typography.labelMd.fontWeight}
                        numberOfLines={1}
                      >
                        Intereses
                      </Text>
                      <Text
                        color={colors.primary}
                        fontSize={typography.titleMd.fontSize}
                        lineHeight={typography.titleMd.lineHeight}
                        fontWeight={typography.titleMd.fontWeight}
                        numberOfLines={1}
                      >
                        {extraPaymentInterestLabel(impact)}
                      </Text>
                    </View>
                  </View>
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                    fontWeight={typography.bodySm.fontWeight}
                    numberOfLines={2}
                  >
                    {impact.estimated
                      ? 'Cálculo aproximado con el saldo y la cuota actuales; no modifica tus deudas.'
                      : 'Cálculo estimado; no modifica tus deudas.'}
                  </Text>
                  {onOpenDebtPlan ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      title="Abrir plan de pago"
                      accessibilityLabel="Abrir plan de pago de deudas"
                      onPress={onOpenDebtPlan}
                      layout={{ alignSelf: 'flex-start' }}
                    />
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}
