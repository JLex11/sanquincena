import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Badge,
  Button,
  Card,
  SegmentedControl,
  type SegmentedOption,
  SheetFormLayout,
} from '../../components/ui'
import { buildDebtPlan, type DebtStrategy } from '../../domain/debtPlan'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type {
  PlanStackParamList,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { usePayrollView } from '../../state/payrollSelectors'
import { useTheme } from '../../theme/tokens'
import { SimulationColumns } from './SimulationColumns'

const STRATEGY_OPTIONS: ReadonlyArray<SegmentedOption<DebtStrategy>> = [
  { value: 'avalanche', label: 'Avalancha' },
  { value: 'snowball', label: 'Bola de nieve' },
]

function ratioTone(ratio: number): { label: string; tone: 'primary' | 'warning' | 'error' } {
  if (ratio < 0.2) return { label: 'Sano', tone: 'primary' }
  if (ratio < 0.35) return { label: 'Ajustado', tone: 'warning' }
  return { label: 'Riesgo', tone: 'error' }
}

function Stat({
  label,
  value,
  detail,
  tone,
}: {
  label: string
  value: string
  detail?: string
  tone?: 'primary' | 'error'
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  return (
    <View layout={{ flex: 1, gap: spacing.xxs }}>
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.labelSm.fontSize}
        lineHeight={typography.labelSm.lineHeight}
        fontWeight={typography.labelSm.fontWeight}
      >
        {label}
      </Text>
      <Text
        color={
          tone === 'error' ? colors.error : tone === 'primary' ? colors.primary : colors.onSurface
        }
        fontSize={typography.titleLg.fontSize}
        lineHeight={typography.titleLg.lineHeight}
        font={fonts.tabularBold}
      >
        {value}
      </Text>
      {detail !== undefined ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.labelSm.fontSize}
          lineHeight={typography.labelSm.lineHeight}
        >
          {detail}
        </Text>
      ) : null}
    </View>
  )
}

export function DeudaPlanSheet() {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'DeudaPlanSheet'>>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const route = useRoute<ScreenRouteProp<PlanStackParamList, 'DeudaPlanSheet'>>()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const payroll = usePayrollView()
  const { colors, spacing, typography } = useTheme()
  const [strategy, setStrategy] = useState<DebtStrategy>('avalanche')
  const [extraMonthly, setExtraMonthly] = useState(0)
  const monthlyIncome = payroll.calculation?.netSalary.net ?? payroll.detectedMonthly ?? 0
  const activeDebts = state.debts.filter((debt) => debt.active && debt.balance > 0)

  const plan = useMemo(
    () =>
      buildDebtPlan(activeDebts, {
        strategy,
        extraMonthly,
        monthlyIncome,
        todayISO,
      }),
    [activeDebts, strategy, extraMonthly, monthlyIncome, todayISO],
  )

  if (activeDebts.length === 0) {
    return (
      <SheetFormLayout
        title="Plan de deudas"
        subtitle="Aquí verás cuándo quedas libre y cuánto interés puedes ahorrar."
        onClose={() => navigation.goBack()}
        footer={
          <Button
            title="Agregar una deuda"
            variant="primary"
            onPress={() => rootNavigation.navigate('DeudaFormSheet', {})}
          />
        }
      >
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
        >
          No tienes deudas activas. Cuando agregues una, te mostramos el orden de pago y la fecha
          libre.
        </Text>
      </SheetFormLayout>
    )
  }

  const target = plan.items.find((item) => item.debtId === plan.targetDebtId)
  const ratio = plan.debtToIncomeRatio
  const signal = ratio !== null ? ratioTone(ratio) : null
  const selectedDebtId = route.params?.debtId ?? plan.targetDebtId

  return (
    <SheetFormLayout
      wide
      title="Plan de deudas"
      subtitle="Simula pagos sin mover tu dinero."
      onClose={() => navigation.goBack()}
      footer={
        <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button title="Cerrar" variant="secondary" onPress={() => navigation.goBack()} />
          {target !== undefined ? (
            <Button
              layout={{ flex: 1, paddingHorizontal: spacing.sm }}
              title={target.name.length > 16 ? 'Abonar a la primera' : `Abonar a ${target.name}`}
              accessibilityLabel={`Abonar a ${target.name}`}
              variant="primary"
              onPress={() => navigation.navigate('SimularAbonoSheet', { debtId: target.debtId })}
            />
          ) : null}
        </View>
      }
    >
      <View layout={{ gap: spacing.lg }}>
        <SimulationColumns
          first={
            <>
              <View layout={{ gap: spacing.sm }}>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.labelMd.fontSize}
                  lineHeight={typography.labelMd.lineHeight}
                  fontWeight={typography.labelMd.fontWeight}
                >
                  Estrategia
                </Text>
                <SegmentedControl<DebtStrategy>
                  options={STRATEGY_OPTIONS}
                  value={strategy}
                  onChange={setStrategy}
                  fullWidth
                />
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                >
                  {strategy === 'avalanche'
                    ? 'Primero la deuda con la tasa más alta: suele ahorrar más intereses.'
                    : 'Primero la deuda más pequeña: te da una victoria rápida y libera una cuota.'}
                </Text>
              </View>

              <MoneyInput
                label="Abono extra al mes"
                value={extraMonthly}
                onChangeValue={setExtraMonthly}
                hint="Cuánto puedes sumar a la cuota normal cada mes."
              />
            </>
          }
          second={
            <>
              <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
                <View
                  layout={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: spacing.sm,
                  }}
                >
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.titleLg.fontSize}
                    lineHeight={typography.titleLg.lineHeight}
                    fontWeight={typography.titleLg.fontWeight}
                  >
                    Tu fecha libre
                  </Text>
                  {signal !== null ? (
                    <Badge label={signal.label} tone={signal.tone} size="sm" />
                  ) : null}
                </View>

                <Text
                  color={plan.debtFreeDateISO !== null ? colors.primary : colors.error}
                  fontSize={typography.headlineLg.fontSize}
                  lineHeight={typography.headlineLg.lineHeight}
                  fontWeight={typography.headlineLg.fontWeight}
                >
                  {plan.debtFreeDateISO !== null
                    ? `${Number(plan.debtFreeDateISO.slice(-2))} de ${formatSpanishDate(plan.debtFreeDateISO, 'monthYear')}`
                    : 'Sin fecha de pago estimada'}
                </Text>

                <View layout={{ flexDirection: 'row', gap: spacing.md }}>
                  <Stat
                    label="Cuotas al mes"
                    value={formatCOP(plan.monthlyCommitted, { compact: true })}
                    detail={
                      ratio !== null
                        ? `${Math.round(ratio * 100)}% de tu ingreso`
                        : 'Configura tu salario'
                    }
                  />
                  <Stat
                    label="Interés total"
                    value={
                      plan.debtFreeDateISO ? formatCOP(plan.totalInterest, { compact: true }) : '—'
                    }
                  />
                  <Stat
                    label="Ahorras"
                    value={
                      plan.monthsSaved !== null
                        ? formatCOP(Math.max(0, plan.interestSaved), { compact: true })
                        : '—'
                    }
                    detail={
                      plan.monthsSaved !== null && plan.monthsSaved > 0
                        ? `${plan.monthsSaved} mes${plan.monthsSaved === 1 ? '' : 'es'}`
                        : undefined
                    }
                    tone={
                      plan.monthsSaved !== null && plan.interestSaved > 0 ? 'primary' : undefined
                    }
                  />
                </View>

                {plan.stuckDebtIds.length > 0 ? (
                  <Text
                    color={colors.error}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                  >
                    Una o más deudas no se liquidan en el plazo simulado. Revisa si las cuotas
                    cubren los intereses o aumenta el abono.
                  </Text>
                ) : null}
              </Card>

              <View layout={{ gap: spacing.sm }}>
                <Text
                  color={colors.onSurface}
                  fontSize={typography.titleMd.fontSize}
                  lineHeight={typography.titleMd.lineHeight}
                  fontWeight={typography.titleMd.fontWeight}
                >
                  Orden de pago
                </Text>
                {plan.items.map((item) => (
                  <Card
                    key={item.debtId}
                    variant={item.debtId === selectedDebtId ? 'low' : 'surface'}
                    padding={spacing.md}
                    layout={{ gap: spacing.xs }}
                  >
                    <View
                      layout={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: spacing.sm,
                      }}
                    >
                      <View layout={{ flex: 1, gap: spacing.xxs }}>
                        <View
                          layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}
                        >
                          <Text
                            color={colors.onSurface}
                            fontSize={typography.titleMd.fontSize}
                            lineHeight={typography.titleMd.lineHeight}
                            fontWeight={typography.titleMd.fontWeight}
                            numberOfLines={1}
                            layout={{ flexShrink: 1 }}
                          >
                            {item.name}
                          </Text>
                          {item.debtId === plan.targetDebtId ? (
                            <Badge label="Primera" tone="primary" size="sm" />
                          ) : null}
                        </View>
                        <Text
                          color={colors.onSurfaceVariant}
                          fontSize={typography.bodySm.fontSize}
                          lineHeight={typography.bodySm.lineHeight}
                          numberOfLines={1}
                        >
                          {`${formatCOP(item.balance)} · ${Number((item.annualRateEA * 100).toFixed(2))}% E.A.`}
                        </Text>
                      </View>
                      <View layout={{ alignItems: 'flex-end', gap: spacing.xxs }}>
                        <Text
                          color={item.payoffDateISO !== null ? colors.onSurface : colors.error}
                          fontSize={typography.labelMd.fontSize}
                          lineHeight={typography.labelMd.lineHeight}
                          fontWeight={typography.labelMd.fontWeight}
                          numberOfLines={1}
                        >
                          {item.payoffDateISO !== null
                            ? formatSpanishDate(item.payoffDateISO, 'short')
                            : 'Sin fecha'}
                        </Text>
                        <Text
                          color={colors.onSurfaceVariant}
                          fontSize={typography.labelSm.fontSize}
                          lineHeight={typography.labelSm.lineHeight}
                          numberOfLines={1}
                        >
                          {item.stuck
                            ? 'Interés sin estimar'
                            : `${formatCOP(item.interest, { compact: true })} interés`}
                        </Text>
                      </View>
                    </View>
                  </Card>
                ))}
              </View>

              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                Solo se registra el abono si confirmas el pago.
              </Text>
            </>
          }
        />
      </View>
    </SheetFormLayout>
  )
}
