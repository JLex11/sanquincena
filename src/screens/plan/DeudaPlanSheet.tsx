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
import { useExperience, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { usePayrollView } from '../../state/payrollSelectors'
import { useTheme } from '../../theme/tokens'
import { SimulationColumns } from './SimulationColumns'

const STRATEGY_OPTIONS: ReadonlyArray<SegmentedOption<DebtStrategy>> = [
  { value: 'avalanche', label: 'Mayor tasa' },
  { value: 'snowball', label: 'Menor saldo' },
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
  const advanced = useExperience() === 'advanced'
  const todayISO = useTodayISO()
  const payroll = usePayrollView()
  const { colors, spacing, typography } = useTheme()
  const [strategy, setStrategy] = useState<DebtStrategy>('avalanche')
  const [extraMonthly, setExtraMonthly] = useState(0)
  const monthlyIncome = payroll.calculation?.netSalary.net ?? payroll.detectedMonthly ?? 0

  const plan = useMemo(
    () =>
      buildDebtPlan(state.debts, {
        strategy,
        extraMonthly,
        monthlyIncome,
        todayISO,
      }),
    [state.debts, strategy, extraMonthly, monthlyIncome, todayISO],
  )

  if (plan.items.length === 0) {
    return (
      <SheetFormLayout
        title="Plan de pago"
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
          Agrega una deuda para estimar cuándo terminarías de pagar.
        </Text>
      </SheetFormLayout>
    )
  }

  const ratio = plan.debtToIncomeRatio
  const signal = ratio !== null ? ratioTone(ratio) : null
  const hasRouteDebt =
    route.params?.debtId !== undefined &&
    plan.items.some((item) => item.debtId === route.params?.debtId)
  const selectedDebtId = hasRouteDebt ? route.params!.debtId! : plan.targetDebtId
  const target = plan.items.find((item) => item.debtId === selectedDebtId)
  const multiple = plan.items.length > 1
  const showInterest = advanced || plan.totalInterest > 0
  const savings = [
    plan.monthsSaved && plan.monthsSaved > 0
      ? `${plan.monthsSaved} ${plan.monthsSaved === 1 ? 'mes' : 'meses'}`
      : null,
    plan.interestSaved > 0 ? `${formatCOP(plan.interestSaved)} en intereses` : null,
  ]
    .filter(Boolean)
    .join(' y ')

  return (
    <SheetFormLayout
      wide
      title="Plan de pago"
      subtitle={multiple ? undefined : target?.name}
      onClose={() => navigation.goBack()}
      footer={
        <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button title="Cerrar" variant="secondary" onPress={() => navigation.goBack()} />
          {target !== undefined ? (
            <Button
              layout={{ flex: 1, paddingHorizontal: spacing.sm }}
              title="Simular abono"
              accessibilityLabel={`Simular abono a ${target.name}`}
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
              {multiple && (advanced || plan.baselineInterest > 0) ? (
                <View layout={{ gap: spacing.sm }}>
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.labelMd.fontSize}
                    lineHeight={typography.labelMd.lineHeight}
                    fontWeight={typography.labelMd.fontWeight}
                  >
                    ¿Qué deuda pagar primero?
                  </Text>
                  <SegmentedControl<DebtStrategy>
                    options={STRATEGY_OPTIONS}
                    value={strategy}
                    onChange={setStrategy}
                    fullWidth
                  />
                  {advanced ? (
                    <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                      {strategy === 'avalanche'
                        ? 'Avalancha · Prioriza la deuda con la tasa más alta.'
                        : 'Bola de nieve · Prioriza la deuda más pequeña.'}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              <MoneyInput
                label="Abono extra al mes"
                value={extraMonthly}
                onChangeValue={setExtraMonthly}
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
                    Terminarías de pagar
                  </Text>
                  {advanced && signal !== null ? (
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
                    ? formatSpanishDate(plan.debtFreeDateISO, advanced ? 'medium' : 'monthYear')
                    : 'Sin fecha de pago estimada'}
                </Text>

                <View layout={{ flexDirection: 'row', gap: spacing.md }}>
                  <Stat
                    label={
                      advanced
                        ? 'Cuotas y cargos'
                        : plan.extraMonthly > 0
                          ? 'Cuotas + extra'
                          : 'Pago total/mes'
                    }
                    value={formatCOP(plan.monthlyCommitted + (advanced ? 0 : plan.extraMonthly), {
                      compact: advanced,
                    })}
                    detail={
                      advanced && ratio !== null
                        ? `${Math.round(ratio * 100)}% de tu ingreso`
                        : undefined
                    }
                  />
                  {showInterest ? (
                    <Stat
                      label="Interés total"
                      value={
                        plan.debtFreeDateISO
                          ? formatCOP(plan.totalInterest, { compact: true })
                          : '—'
                      }
                    />
                  ) : null}
                  {advanced ? (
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
                  ) : null}
                </View>
                {!advanced && plan.monthsSaved !== null && savings ? (
                  <Text {...typography.bodyMd} color={colors.primary}>
                    {`Ahorrarías ${savings}.`}
                  </Text>
                ) : null}
                {plan.debtFreeDateISO ? (
                  <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                    {showInterest
                      ? 'Estimación con las cuotas y cargos registrados; los pagos reales pueden variar.'
                      : 'Estimación sin intereses, con los cargos registrados; los pagos reales pueden variar.'}
                  </Text>
                ) : null}

                {plan.stuckDebtIds.length > 0 ? (
                  <Text
                    color={colors.error}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                  >
                    Las cuotas no alcanzan para terminar de pagar en el plazo simulado. Prueba con
                    un abono mayor.
                  </Text>
                ) : null}
              </Card>

              {multiple || advanced ? (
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
                      accessibilityLabel={`Simular abono a ${item.name}`}
                      onPress={() =>
                        navigation.navigate('SimularAbonoSheet', { debtId: item.debtId })
                      }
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
                            {advanced && item.debtId === plan.targetDebtId ? (
                              <Badge label="Primera" tone="primary" size="sm" />
                            ) : null}
                          </View>
                          <Text
                            color={colors.onSurfaceVariant}
                            fontSize={typography.bodySm.fontSize}
                            lineHeight={typography.bodySm.lineHeight}
                            numberOfLines={1}
                          >
                            {advanced
                              ? `${formatCOP(item.balance)} · ${Number((item.annualRateEA * 100).toFixed(2))}% E.A.`
                              : formatCOP(item.balance)}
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
                              ? formatSpanishDate(item.payoffDateISO)
                              : 'Sin fecha'}
                          </Text>
                          {advanced ? (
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
                          ) : null}
                        </View>
                      </View>
                    </Card>
                  ))}
                </View>
              ) : null}
            </>
          }
        />
      </View>
    </SheetFormLayout>
  )
}
