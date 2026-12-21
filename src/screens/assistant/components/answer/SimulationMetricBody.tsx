import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useMemo, useRef, useState } from 'react'
import { Icon } from '../../../../assets/icons'
import { AmountSlider, Button, SegmentedControl } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { SimulationParams, WhatIfMode } from '../../../../domain/chat/query/types'
import { formatCOP, formatSpanishDate } from '../../../../domain/format'
import type { Debt } from '../../../../domain/types'
import { useTheme } from '../../../../theme/tokens'
import { AnswerAmount, AnswerDivider, AnswerFrame, MetricGridCell } from './answerParts'
import {
  computeWhatIfResult,
  simulationMonthsLabel,
  simulationPresetAmounts,
  suggestedSimulationMax,
} from './simulationModel'

const EXPENSE_INCOME_OPTIONS = [
  { value: 'expense', label: 'Gasto' },
  { value: 'income', label: 'Ingreso' },
] as const

export interface InteractiveSimulationAnswerProps {
  params: SimulationParams
  debts?: readonly Debt[]
  todayISO?: string
  pulseEnabled: boolean
}

export function InteractiveSimulationAnswer({
  params,
  debts,
  todayISO,
  pulseEnabled,
}: InteractiveSimulationAnswerProps) {
  const { colors, spacing, typography } = useTheme()
  const amountRef = useRef<ViewRef | null>(null)
  const summaryRef = useRef<ViewRef | null>(null)
  const [amount, setAmount] = useState(() => Math.max(0, Math.round(params.initialAmount)))
  const [committedAmount, setCommittedAmount] = useState(() =>
    Math.max(0, Math.round(params.initialAmount)),
  )
  // Last preview of the active slider gesture. The release can land in the
  // same frame as the final drag move, when AmountSlider reports the previous
  // frame's value; the last preview is the one the user saw on screen.
  const amountPreviewRef = useRef<number | null>(null)
  const [mode, setMode] = useState<WhatIfMode>(params.mode)

  const suggestedMax = useMemo(() => suggestedSimulationMax(params), [params])
  const presets = useMemo(() => simulationPresetAmounts(params), [params])
  const result = useMemo(
    () => computeWhatIfResult(params, amount, mode, debts, todayISO),
    [amount, debts, mode, params, todayISO],
  )

  const isDebtMode = mode === 'debt_payment'
  const canToggleMode = params.mode === 'expense' || params.mode === 'income'
  const canReset = amount !== Math.round(params.initialAmount) || mode !== params.mode
  const heroLabel = result.remaining < 0 ? 'Faltante' : 'Disponible después'
  const heroAmountLabel = formatCOP(Math.abs(result.remaining))
  const sliderLabel =
    mode === 'income'
      ? 'Ingreso hipotético'
      : mode === 'debt_payment'
        ? 'Abono extra mensual'
        : 'Gasto hipotético'
  const days = params.daysUntilNextPayday ?? 0

  const { useValuePulse } =
    require('../../../../components/ui/useValuePulse') as typeof import('../../../../components/ui/useValuePulse')
  useValuePulse(amountRef, {
    value: committedAmount === amount ? `${mode}|${committedAmount}` : undefined,
    enabled: pulseEnabled,
  })
  useAccessibility(
    summaryRef,
    `${result.scenarioTitle}. ${heroLabel}: ${heroAmountLabel}. ${result.explanation}`,
    'text',
    true,
    false,
    () => {},
  )

  // Commit settles slider and pulse on the same number: the last preview when
  // the gesture just ended, or the reported value for typed/restored amounts.
  const commitAmount = (value: number) => {
    const final = amountPreviewRef.current ?? value
    amountPreviewRef.current = null
    setAmount(final)
    setCommittedAmount(final)
  }

  const applyPreset = (preset: number) => {
    setAmount(preset)
    setCommittedAmount(preset)
  }

  const handleModeChange = (next: 'expense' | 'income') => {
    setMode(next)
    setCommittedAmount(amount)
  }

  const reset = () => {
    amountPreviewRef.current = null
    const initial = Math.max(0, Math.round(params.initialAmount))
    setAmount(initial)
    setCommittedAmount(initial)
    setMode(params.mode)
  }

  const payoffLabel = result.debtImpact?.payoffDateISO
    ? formatSpanishDate(result.debtImpact.payoffDateISO, 'medium')
    : 'No estimable'

  return (
    <AnswerFrame
      title={result.scenarioTitle}
      leading={
        <Icon
          name="target"
          layout={{ width: 18, height: 18, flexShrink: 0 }}
          resizeMode="contain"
          style={{ tintColor: colors.onSurfaceVariant }}
        />
      }
      headerRef={summaryRef}
    >
      <View layout={{ gap: spacing.xxs }}>
        <Text {...typography.labelMd} color={colors.onSurfaceVariant} numberOfLines={1}>
          {heroLabel}
        </Text>
        <View ref={amountRef} layout={{ alignSelf: 'flex-start' }}>
          <AnswerAmount label={heroAmountLabel} tone={result.tone} />
        </View>
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          {result.explanation}
        </Text>
      </View>

      <AnswerDivider />

      <View layout={{ gap: spacing.sm }}>
        <AmountSlider
          label={sliderLabel}
          value={amount}
          suggestedMax={suggestedMax}
          onChange={(value) => {
            amountPreviewRef.current = value
            setAmount(value)
          }}
          onChangeEnd={commitAmount}
        />

        {presets.length > 0 ? (
          <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
            {presets.map((preset) => (
              <Button
                key={preset}
                variant={amount === preset ? 'tonal' : 'subtle'}
                size="sm"
                title={formatCOP(preset)}
                accessibilityLabel={`Simular con ${formatCOP(preset)}`}
                onPress={() => applyPreset(preset)}
                layout={{ flex: 1 }}
              />
            ))}
          </View>
        ) : null}

        {canToggleMode ? (
          <SegmentedControl
            options={EXPENSE_INCOME_OPTIONS}
            value={mode === 'income' ? 'income' : 'expense'}
            onChange={handleModeChange}
            fullWidth
          />
        ) : null}
      </View>

      <AnswerDivider />

      {isDebtMode && result.debtImpact ? (
        <View layout={{ gap: spacing.md }}>
          <View layout={{ flexDirection: 'row', gap: spacing.lg }}>
            <MetricGridCell
              label="Interés ahorrado"
              value={
                result.debtImpact.interestSaved > 0
                  ? formatCOP(result.debtImpact.interestSaved)
                  : 'Sin ahorro'
              }
              tone={result.debtImpact.interestSaved > 0 ? 'positive' : 'default'}
              tabular={result.debtImpact.interestSaved > 0}
            />
            <MetricGridCell
              label="Plazo"
              value={simulationMonthsLabel(result.debtImpact)}
              tone={
                result.debtImpact.monthsSaved !== null && result.debtImpact.monthsSaved > 0
                  ? 'positive'
                  : 'default'
              }
              tabular={false}
            />
          </View>
          <View layout={{ flexDirection: 'row', gap: spacing.lg }}>
            <MetricGridCell label="Disponible antes" value={formatCOP(params.availableBefore)} />
            <MetricGridCell label="Libre de deudas" value={payoffLabel} tabular={false} />
          </View>
        </View>
      ) : (
        <View layout={{ flexDirection: 'row', gap: spacing.lg }}>
          <MetricGridCell label="Disponible antes" value={formatCOP(params.availableBefore)} />
          {result.dailyPerDay !== null ? (
            <MetricGridCell
              label="Por día"
              value={formatCOP(result.dailyPerDay)}
              caption={`Faltan ${days} días`}
              tone="positive"
            />
          ) : (
            <MetricGridCell
              label="Diferencia"
              value={formatCOP(result.signedDelta, { signed: true })}
              tone={
                result.signedDelta === 0
                  ? 'default'
                  : result.signedDelta > 0
                    ? 'positive'
                    : 'negative'
              }
            />
          )}
        </View>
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
          Simulación · No modifica tus datos.
        </Text>
        {canReset ? (
          <Button
            variant="ghost"
            size="sm"
            title="Restablecer"
            accessibilityLabel="Restablecer simulación"
            onPress={reset}
            layout={{ flexShrink: 0 }}
          />
        ) : null}
      </View>
    </AnswerFrame>
  )
}
