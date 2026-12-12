import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useRef, useState } from 'react'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import {
  Button,
  Card,
  FormChapter,
  SelectField,
  type SelectOption,
  SheetFormLayout,
} from '../../components/ui'
import { hasOverdueDebtInstallment } from '../../domain/amortization'
import { formatCOP } from '../../domain/format'
import { hapticNotification } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialActions, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { allocationPreview } from './allocationPreview'

function SummaryRow({
  label,
  value,
  tone,
}: {
  label: string
  value: number
  tone?: 'primary' | 'error'
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.sm,
      }}
    >
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        layout={{ flexShrink: 1 }}
      >
        {label}
      </Text>
      <Text
        color={
          tone === 'error' ? colors.error : tone === 'primary' ? colors.primary : colors.onSurface
        }
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        font={fonts.tabularBold}
      >
        {formatCOP(value)}
      </Text>
    </View>
  )
}

export function PlanPrimaSheet() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList, 'PlanPrimaSheet'>>()
  const route = useRoute<ScreenRouteProp<RootStackParamList, 'PlanPrimaSheet'>>()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const { applyIncomeAllocation } = useFinancialActions()
  const { colors, spacing, typography } = useTheme()

  const activeDebts = state.debts.filter((debt) => debt.active && debt.balance > 0)
  const activeGoals = (state.goals ?? []).filter((goal) => goal.status === 'active')
  const [amount, setAmount] = useState(route.params?.amount ?? 0)
  const [debtId, setDebtId] = useState(activeDebts[0]?.id ?? '')
  const [debtAmount, setDebtAmount] = useState(0)
  const [goalId, setGoalId] = useState(activeGoals[0]?.id ?? '')
  const [goalAmount, setGoalAmount] = useState(0)
  const [error, setError] = useState<{
    field: 'income' | 'debt' | 'goal' | 'total'
    message: string
  }>()
  const incomeRef = useRef<MoneyInputHandle>(null)
  const debtRef = useRef<MoneyInputHandle>(null)
  const goalRef = useRef<MoneyInputHandle>(null)

  const selectedDebtId = activeDebts.some((debt) => debt.id === debtId)
    ? debtId
    : (activeDebts[0]?.id ?? '')
  const selectedGoalId = activeGoals.some((goal) => goal.id === goalId)
    ? goalId
    : (activeGoals[0]?.id ?? '')
  const debt = activeDebts.find((item) => item.id === selectedDebtId)
  const { remaining, appliedDebt, overdrawnField } = allocationPreview(
    amount,
    debtAmount,
    debt?.balance ?? 0,
    goalAmount,
  )
  const clearError = (field: 'income' | 'debt' | 'goal') => {
    if (error?.field === field || error?.field === 'total') setError(undefined)
  }

  const debtOptions: ReadonlyArray<SelectOption<string>> = activeDebts.map((debt) => ({
    value: debt.id,
    label: debt.name,
    detail: `Saldo ${formatCOP(debt.balance, { compact: true })} · cuota ${formatCOP(debt.monthlyPayment, { compact: true })}`,
  }))
  const goalOptions: ReadonlyArray<SelectOption<string>> = activeGoals.map((goal) => ({
    value: goal.id,
    label: goal.title,
    detail: formatCOP(goal.targetAmount, { compact: true }),
  }))

  const confirm = () => {
    if (!Number.isFinite(amount) || amount <= 0) {
      hapticNotification('warning')
      setError({ field: 'income', message: 'Ingresa cuánto te llegó.' })
      incomeRef.current?.focus()
      return
    }
    if (overdrawnField) {
      hapticNotification('warning')
      setError({ field: 'total', message: 'Lo que quieres repartir supera el ingreso.' })
      const first = overdrawnField === 'debt' ? debtRef : goalRef
      first.current?.focus()
      return
    }
    if (
      debtAmount > 0 &&
      debt &&
      hasOverdueDebtInstallment(debt, debt.scheduleStartDateISO ?? state.anchorDateISO, todayISO)
    ) {
      hapticNotification('warning')
      setError({ field: 'debt', message: 'Primero pon al día la cuota atrasada de esta deuda.' })
      debtRef.current?.focus()
      return
    }
    const result = applyIncomeAllocation({
      amount,
      dateISO: todayISO,
      title: 'Ingreso extra',
      category: 'Ingresos',
      ...(debtAmount > 0 ? { debt: { debtId: selectedDebtId, amount: debtAmount } } : {}),
      ...(goalAmount > 0 ? { goal: { goalId: selectedGoalId, amount: goalAmount } } : {}),
    })
    if (result.ok === false) {
      hapticNotification('error')
      setError({
        field: goalAmount > 0 ? 'goal' : debtAmount > 0 ? 'debt' : 'income',
        message: result.error,
      })
      return
    }
    hapticNotification('success')
    navigation.goBack()
  }

  return (
    <SheetFormLayout
      title="Reparte tu ingreso"
      subtitle="Suma la plata una vez y decide a dónde va antes de que se mezcle con lo demás."
      onClose={() => navigation.goBack()}
      footer={
        <View layout={{ gap: spacing.sm }}>
          <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
            <Button title="Cancelar" variant="secondary" onPress={() => navigation.goBack()} />
            <Button
              title="Repartir ingreso"
              variant="primary"
              layout={{ flex: 1 }}
              onPress={confirm}
            />
          </View>
        </View>
      }
    >
      <View layout={{ gap: spacing.lg }}>
        <FormChapter title="Ingreso" />
        <MoneyInput
          ref={incomeRef}
          error={error?.field === 'income' ? error.message : undefined}
          label="¿Cuánto te llegó? *"
          value={amount}
          onChangeValue={(value) => {
            setAmount(value)
            clearError('income')
          }}
          hint="Prima, bono, venta o cualquier ingreso que no esté en tu plan."
        />

        <FormChapter title="Reparto" />
        {activeDebts.length > 0 ? (
          <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              fontWeight={typography.titleMd.fontWeight}
            >
              Pagar deuda
            </Text>
            <SelectField
              label="¿A cuál?"
              options={debtOptions}
              value={selectedDebtId}
              onChange={(value) => {
                setDebtId(value)
                setDebtAmount(0)
                clearError('debt')
              }}
            />
            <MoneyInput
              label="Abono"
              ref={debtRef}
              error={error?.field === 'debt' ? error.message : undefined}
              value={debtAmount}
              onChangeValue={(value) => {
                setDebtAmount(value)
                clearError('debt')
              }}
              hint={
                debtAmount > appliedDebt
                  ? `Solo se abonarán ${formatCOP(appliedDebt)}, el saldo pendiente.`
                  : 'Se descuenta del saldo y se registra en tu historial.'
              }
            />
          </Card>
        ) : null}

        {activeGoals.length > 0 ? (
          <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              fontWeight={typography.titleMd.fontWeight}
            >
              Apartar para una meta
            </Text>
            <SelectField
              label="¿Cuál meta?"
              options={goalOptions}
              value={selectedGoalId}
              onChange={(value) => {
                setGoalId(value)
                setGoalAmount(0)
                clearError('goal')
              }}
            />
            <MoneyInput
              label="Aporte"
              ref={goalRef}
              error={error?.field === 'goal' ? error.message : undefined}
              value={goalAmount}
              onChangeValue={(value) => {
                setGoalAmount(value)
                clearError('goal')
              }}
              hint="Se mueve a la cuenta de la meta y deja de contar como disponible."
            />
          </Card>
        ) : null}

        {activeDebts.length === 0 && activeGoals.length === 0 ? (
          <Card variant="low" padding={spacing.lg}>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
            >
              No tienes deudas ni metas activas. El ingreso queda en tu cuenta operativa.
            </Text>
          </Card>
        ) : null}

        <FormChapter title="Resumen" />
        <Card variant="low" padding={spacing.lg} layout={{ gap: spacing.sm }}>
          {error?.field === 'total' ? (
            <Text {...typography.bodySm} color={colors.error}>
              {error.message}
            </Text>
          ) : null}
          <SummaryRow label="Ingreso" value={amount} tone="primary" />
          <SummaryRow label="A deuda" value={appliedDebt} />
          <SummaryRow label="A meta" value={goalAmount} />
          <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
          <SummaryRow
            label="Queda en tu cuenta"
            value={remaining}
            tone={remaining < 0 ? 'error' : 'primary'}
          />
        </Card>

        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
        >
          Si este ingreso ya estaba registrado en tu plan, no lo repartas aquí para no contarlo dos
          veces.
        </Text>
      </View>
    </SheetFormLayout>
  )
}
