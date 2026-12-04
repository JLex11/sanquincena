import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Button,
  Card,
  SegmentedControl,
  type SegmentedOption,
  SheetFormLayout,
} from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { projectCashFlow } from '../../domain/projection'
import type { SimulationPatch } from '../../domain/types'
import type { ResumenStackParamList, StackNavigationProp } from '../../navigation/types'
import { useFinancialStore } from '../../state/FinancialStore'
import { useTheme } from '../../theme/tokens'
import {
  emptyScenario,
  firstMonthlyScenarioDate,
  hasScenarioChanges,
  type Scenario,
  scenarioKind,
  suggestedScenario,
} from './scenarios'

type DeltaSign = 'add' | 'sub'
const signs: ReadonlyArray<SegmentedOption<DeltaSign>> = [
  { value: 'add', label: 'Recibir hoy (+)' },
  { value: 'sub', label: 'Gastar hoy (-)' },
]

export function WhatIfSheet() {
  const {
    state,
    todayISO,
    horizonDays,
    projectionHorizonDays,
    projection,
    simulation,
    setSimulation,
  } = useFinancialStore()
  const { colors, spacing, typography } = useTheme()
  const navigation = useNavigation<StackNavigationProp<ResumenStackParamList, 'WhatIfSheet'>>()
  const [kind, setKind] = useState<Scenario | null>(() =>
    simulation.enabled ? scenarioKind(simulation) : null,
  )
  const [draft, setDraft] = useState<SimulationPatch>(() =>
    simulation.enabled ? { ...simulation } : emptyScenario(),
  )
  const [sign, setSign] = useState<DeltaSign>(() =>
    simulation.oneTimeDeltaToday < 0 ? 'sub' : 'add',
  )
  const hasDebts = state.debts.some((debt) => debt.active && debt.balance > 0)

  const preview = useMemo(
    () =>
      projectCashFlow(state, {
        startDateISO: todayISO,
        horizonDays: projectionHorizonDays,
        simulation: { ...draft, enabled: true },
      }),
    [state, todayISO, projectionHorizonDays, draft],
  )

  const update = (patch: Partial<SimulationPatch>) =>
    setDraft((current) => ({ ...current, ...patch }))
  const select = (next: Scenario) => {
    setKind(next)
    setDraft(next === 'custom' ? emptyScenario() : suggestedScenario(next))
    setSign('add')
  }
  const monthlyDate = formatSpanishDate(firstMonthlyScenarioDate(todayISO), 'medium')
  const hasChanges = hasScenarioChanges(draft)
  const canApply = kind !== null && hasChanges && !preview.error && !projection.error
  const debtInterest = (result: typeof projection) =>
    result.timelineEvents.reduce(
      (total, event) => total + (event.source === 'debt' ? (event.interestAmount ?? 0) : 0),
      0,
    )
  const bodyText = {
    color: colors.onSurfaceVariant,
    fontSize: typography.bodySm.fontSize,
    lineHeight: typography.bodySm.lineHeight,
  }

  return (
    <SheetFormLayout
      title="Explorar escenarios"
      subtitle="Prueba cambios y compara el resultado sin modificar tus datos."
      onClose={() => navigation.goBack()}
      footer={
        kind !== null ? (
          <Button
            title="Ver en mi proyección"
            variant="primary"
            disabled={!canApply}
            onPress={() => {
              if (!canApply) return
              setSimulation({ ...draft, enabled: true })
              navigation.goBack()
            }}
          />
        ) : undefined
      }
    >
      {kind === null ? (
        <>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
          >
            ¿Qué te gustaría explorar?
          </Text>
          <Text {...bodyText}>Los montos son ejemplos; puedes cambiarlos antes de comparar.</Text>
          <Card variant="surface" padding={spacing.md} layout={{ gap: spacing.sm }}>
            <Text {...bodyText}>
              Ejemplo: $100.000 más disponibles al mes, por ingresos o menores gastos.
            </Text>
            <Button
              title="Más dinero cada mes"
              variant="secondary"
              onPress={() => select('income')}
            />
          </Card>
          <Card variant="surface" padding={spacing.md} layout={{ gap: spacing.sm }}>
            <Text {...bodyText}>Una compra o un imprevisto hoy</Text>
            <Button
              title="Gastar $500.000 hoy"
              variant="secondary"
              onPress={() => select('purchase')}
            />
          </Card>
          {hasDebts ? (
            <Card variant="surface" padding={spacing.md} layout={{ gap: spacing.sm }}>
              <Text {...bodyText}>Ejemplo: $100.000 más al mes para tus deudas.</Text>
              <Button
                title="Abonar más a deudas"
                variant="secondary"
                onPress={() => select('debt')}
              />
            </Card>
          ) : null}
          <Button
            title="Crear escenario personalizado"
            variant="ghost"
            onPress={() => select('custom')}
          />
        </>
      ) : (
        <>
          <Button title="Cambiar escenario" variant="ghost" onPress={() => setKind(null)} />
          {kind === 'income' ? (
            <MoneyInput
              label="Dinero adicional disponible al mes"
              value={draft.extraMonthlyIncome}
              onChangeValue={(value) => update({ extraMonthlyIncome: value })}
              hint={`Puede ser un ingreso extra o una reducción de gastos. Se aplica cada mes desde el ${monthlyDate}.`}
            />
          ) : kind === 'purchase' ? (
            <MoneyInput
              label="Gasto de hoy"
              value={Math.abs(draft.oneTimeDeltaToday)}
              onChangeValue={(value) => update({ oneTimeDeltaToday: -value })}
              hint="Se descuenta una sola vez, hoy."
            />
          ) : kind === 'debt' ? (
            <MoneyInput
              label="Abono extra mensual a deudas"
              value={draft.extraDebtMonthlyPayment}
              onChangeValue={(value) => update({ extraDebtMonthlyPayment: value })}
              hint="Se reparte entre las deudas activas, priorizando las de mayor tasa entre las cuotas del mismo mes. Comienza en sus próximas cuotas."
            />
          ) : (
            <>
              <MoneyInput
                label="Más dinero disponible al mes"
                value={draft.extraMonthlyIncome}
                onChangeValue={(value) => update({ extraMonthlyIncome: value })}
                hint={`Por ingresos adicionales o menores gastos. Se aplica cada mes desde el ${monthlyDate}.`}
              />
              <MoneyInput
                label="Gasto extra mensual"
                value={draft.extraMonthlyExpense}
                onChangeValue={(value) => update({ extraMonthlyExpense: value })}
                hint={`Se aplica cada mes desde el ${monthlyDate}.`}
              />
              <View layout={{ gap: spacing.sm }}>
                <SegmentedControl<DeltaSign>
                  options={signs}
                  value={sign}
                  onChange={(value) => {
                    setSign(value)
                    update({
                      oneTimeDeltaToday:
                        value === 'sub'
                          ? -Math.abs(draft.oneTimeDeltaToday)
                          : Math.abs(draft.oneTimeDeltaToday),
                    })
                  }}
                  fullWidth
                />
                <MoneyInput
                  label="Cambio por una sola vez"
                  value={Math.abs(draft.oneTimeDeltaToday)}
                  onChangeValue={(value) =>
                    update({ oneTimeDeltaToday: sign === 'sub' ? -value : value })
                  }
                />
              </View>
              {hasDebts || draft.extraDebtMonthlyPayment > 0 ? (
                <MoneyInput
                  label="Abono extra mensual a deudas"
                  value={draft.extraDebtMonthlyPayment}
                  onChangeValue={(value) => update({ extraDebtMonthlyPayment: value })}
                  hint="Se reparte entre las deudas activas, priorizando las de mayor tasa entre las cuotas del mismo mes."
                />
              ) : null}
              {draft.remuneratedRateOverrideEA !== undefined ? (
                <Text
                  {...bodyText}
                >{`Este escenario conserva la tasa simulada de ${(draft.remuneratedRateOverrideEA * 100).toFixed(1)}% E.A.`}</Text>
              ) : null}
              <Button
                title="Limpiar campos"
                variant="ghost"
                disabled={!hasChanges}
                onPress={() => {
                  setDraft(emptyScenario())
                  setSign('add')
                }}
              />
            </>
          )}
          {preview.error || projection.error ? (
            <Card variant="warning" padding={spacing.md}>
              <Text
                {...bodyText}
              >{`No se puede calcular la comparación: ${preview.error ?? projection.error} Reduce los valores o revisa tus datos. Tus cambios siguen aquí.`}</Text>
            </Card>
          ) : hasChanges ? (
            <Card variant="low" padding={spacing.md} layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.titleMd.fontSize}
                lineHeight={typography.titleMd.lineHeight}
                fontWeight={typography.titleMd.fontWeight}
              >
                Comparación
              </Text>
              {projection.lowestPoint && preview.lowestPoint ? (
                <Text
                  {...bodyText}
                >{`Saldo más bajo: ${formatCOP(projection.lowestPoint.total)} actual → ${formatCOP(preview.lowestPoint.total)} con este escenario.`}</Text>
              ) : null}
              {state.liquidityFloor > 0 ? (
                <Text
                  {...bodyText}
                >{`Días bajo tu mínimo: ${projection.floorBreaches.length} actual → ${preview.floorBreaches.length} con este escenario.`}</Text>
              ) : null}
              {draft.extraDebtMonthlyPayment > 0 && hasDebts ? (
                <Text
                  {...bodyText}
                >{`Intereses de deuda en este período: ${formatCOP(debtInterest(projection))} actual → ${formatCOP(debtInterest(preview))} con este escenario.`}</Text>
              ) : null}
              <Text
                {...bodyText}
              >{`Saldo al final de ${horizonDays === 90 ? '90 días' : '12 meses'}: ${formatCOP(projection.projectedEndTotal)} actual → ${formatCOP(preview.projectedEndTotal)} con este escenario.`}</Text>
              <Text {...bodyText}>Es una simulación temporal; tus datos no cambian.</Text>
            </Card>
          ) : (
            <Text {...bodyText}>Ingresa un monto para ver la comparación.</Text>
          )}
        </>
      )}
    </SheetFormLayout>
  )
}
