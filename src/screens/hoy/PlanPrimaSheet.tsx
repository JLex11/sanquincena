import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useEffect, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import {
  announceAccessibility,
  Button,
  SegmentedControl,
  SelectField,
  type SelectOption,
  SheetFormLayout,
} from '../../components/ui'
import { AllocationRow, AllocationTotal } from '../../components/ui/AllocationRow'
import { PlanAmount } from '../../components/ui/PlanSummary'
import { hasOverdueDebtInstallment } from '../../domain/amortization'
import { debtScheduleTotal } from '../../domain/cardBilling'
import { formatCOP } from '../../domain/format'
import { operatingPocket } from '../../domain/pockets'
import { hapticNotification } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialActions, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { allocationPreview } from './allocationPreview'
import {
  allocationConfirmationDecision,
  allocationConfirmationKey,
  possibleRecordedIncome,
} from './incomeAllocationConfirmation'

export function PlanPrimaSheet() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList, 'PlanPrimaSheet'>>()
  const route = useRoute<ScreenRouteProp<RootStackParamList, 'PlanPrimaSheet'>>()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const { applyIncomeAllocation } = useFinancialActions()
  const { colors, spacing, typography } = useTheme()

  const activeDebts = state.debts.filter((debt) => debt.active && debt.balance > 0)
  const activeGoals = (state.goals ?? []).filter((goal) => goal.status === 'active')
  const [source, setSource] = useState<'income' | 'operating'>('income')
  const [income, setAmount] = useState(route.params?.amount ?? 0)
  const existing = source === 'operating'
  const amount = existing ? operatingPocket(state).balance : income
  const saving = useRef(false)
  const [debtId, setDebtId] = useState(route.params?.debtId ?? activeDebts[0]?.id ?? '')
  const [debtAmount, setDebtAmount] = useState(route.params?.debtAmount ?? 0)
  const [goalId, setGoalId] = useState(route.params?.goalId ?? activeGoals[0]?.id ?? '')
  const [goalAmount, setGoalAmount] = useState(route.params?.goalAmount ?? 0)
  const [confirmedKey, setConfirmedKey] = useState<string>()
  const [error, setError] = useState<{
    field: 'income' | 'debt' | 'goal' | 'total'
    message: string
  }>()
  const incomeRef = useRef<MoneyInputHandle>(null)
  const debtRef = useRef<MoneyInputHandle>(null)
  const goalRef = useRef<MoneyInputHandle>(null)
  const warningRef = useRef<ViewRef | null>(null)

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
    debt ? debtScheduleTotal(debt) : 0,
    goalAmount,
  )
  const matches = existing ? [] : possibleRecordedIncome(state.ledger ?? [], amount, todayISO)
  const confirmationKey = allocationConfirmationKey(
    {
      amount,
      dateISO: todayISO,
      debtId: selectedDebtId,
      debtAmount,
      goalId: selectedGoalId,
      goalAmount,
    },
    matches,
  )
  const needsExplicitConfirmation =
    confirmationKey !== undefined && confirmedKey === confirmationKey

  useEffect(() => {
    if (needsExplicitConfirmation) {
      announceAccessibility(
        warningRef.current,
        'Posible ingreso ya registrado hoy por el mismo monto. Confirmar agregará otro ingreso nuevo.',
      )
    }
  }, [needsExplicitConfirmation])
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
    if (saving.current) return
    if (
      (debtAmount > 0 && selectedDebtId !== debtId) ||
      (goalAmount > 0 && selectedGoalId !== goalId)
    ) {
      setError({
        field: existing ? 'total' : 'income',
        message: 'Un destino dejó de estar disponible. Revisa el reparto antes de continuar.',
      })
      return
    }
    if (existing && !debtAmount && !goalAmount) {
      setError({ field: 'total', message: 'Ingresa un abono o un aporte para repartir tu saldo.' })
      return
    }
    if (!existing && (!Number.isFinite(amount) || amount <= 0)) {
      hapticNotification('warning')
      setError({ field: 'income', message: 'Ingresa cuánto te llegó.' })
      incomeRef.current?.focus()
      return
    }
    if (overdrawnField) {
      hapticNotification('warning')
      setError({
        field: 'total',
        message: existing
          ? 'El reparto supera el saldo de la cuenta operativa.'
          : 'Lo que quieres repartir supera el ingreso.',
      })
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
    if (allocationConfirmationDecision(confirmationKey, confirmedKey) === 'warn') {
      incomeRef.current?.blur()
      debtRef.current?.blur()
      goalRef.current?.blur()
      hapticNotification('warning')
      setConfirmedKey(confirmationKey)
      return
    }
    saving.current = true
    const result = applyIncomeAllocation({
      ...(existing ? { source: 'operating' as const } : { amount }),
      dateISO: todayISO,
      ...(debtAmount > 0 ? { debt: { debtId: selectedDebtId, amount: debtAmount } } : {}),
      ...(goalAmount > 0 ? { goal: { goalId: selectedGoalId, amount: goalAmount } } : {}),
    })
    if (result.ok === false) {
      saving.current = false
      setConfirmedKey(undefined)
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
      title="Repartir dinero"
      footerPlacement={needsExplicitConfirmation ? 'fixed' : 'inline'}
      onClose={() => navigation.goBack()}
      footer={
        <View ref={warningRef} layout={{ gap: spacing.md }}>
          {needsExplicitConfirmation ? (
            <Text {...typography.bodyMd} color={colors.onSurface}>
              Ya registraste {formatCOP(amount)} hoy. Si es el mismo ingreso, usa tu saldo actual.
            </Text>
          ) : null}
          <Button
            title={
              existing
                ? 'Repartir desde mi saldo'
                : needsExplicitConfirmation
                  ? 'Confirmar ingreso nuevo'
                  : 'Registrar y repartir'
            }
            leftIcon={
              <Icon
                name="check"
                layout={{ width: 20, height: 20 }}
                style={{ tintColor: colors.onPrimary }}
              />
            }
            fullWidth
            onPress={confirm}
          />
          {needsExplicitConfirmation ? (
            <Button
              title="Usar mi saldo actual"
              variant="secondary"
              fullWidth
              onPress={() => {
                setConfirmedKey(undefined)
                setSource('operating')
              }}
            />
          ) : null}
        </View>
      }
    >
      <View layout={{ gap: spacing.lg }}>
        <SegmentedControl
          fullWidth
          options={[
            { value: 'income', label: 'Ingreso nuevo' },
            { value: 'operating', label: 'Saldo actual' },
          ]}
          value={source}
          onChange={(value) => {
            setConfirmedKey(undefined)
            setError(undefined)
            setSource(value)
          }}
        />
        <PlanAmount
          label={existing ? 'Saldo después del reparto' : 'Del ingreso te quedarían'}
          value={formatCOP(remaining)}
        />
        <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
          {existing
            ? `Tienes ${formatCOP(amount)} en la cuenta operativa. El reparto saldrá de ahí sin sumar otro ingreso.`
            : 'Se sumará un ingreso nuevo. Si ya lo registraste, elige «Saldo actual».'}
        </Text>
        {!existing ? (
          <MoneyInput
            ref={incomeRef}
            error={error?.field === 'income' ? error.message : undefined}
            label="¿Cuánto te llegó? *"
            value={amount}
            onChangeValue={(value) => {
              setConfirmedKey(undefined)
              setAmount(value)
              clearError('income')
            }}
          />
        ) : null}
        <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
        {activeDebts.length || activeGoals.length ? (
          <Text {...typography.titleLg} color={colors.onSurface}>
            Reparto
          </Text>
        ) : null}
        {activeDebts.length > 0 ? (
          <View layout={{ gap: spacing.sm }}>
            <SelectField
              icon="debts"
              label="Abono a deuda"
              options={debtOptions}
              value={selectedDebtId}
              onChange={(value) => {
                setConfirmedKey(undefined)
                setDebtId(value)
                setDebtAmount(0)
                clearError('debt')
              }}
            />
            <AllocationRow
              icon="loan"
              label="Abono"
              inputRef={debtRef}
              error={error?.field === 'debt' ? error.message : undefined}
              value={debtAmount}
              onChange={(value) => {
                setConfirmedKey(undefined)
                setDebtAmount(value)
                clearError('debt')
              }}
              hint={
                debtAmount > appliedDebt
                  ? `Solo se abonarán ${formatCOP(appliedDebt)}, el saldo pendiente.`
                  : undefined
              }
            />
          </View>
        ) : null}
        {activeGoals.length > 0 ? (
          <View layout={{ gap: spacing.sm }}>
            <SelectField
              icon="target"
              label="Ahorro"
              options={goalOptions}
              value={selectedGoalId}
              onChange={(value) => {
                setConfirmedKey(undefined)
                setGoalId(value)
                setGoalAmount(0)
                clearError('goal')
              }}
            />
            <AllocationRow
              icon="piggyBank"
              label="Aporte"
              inputRef={goalRef}
              error={error?.field === 'goal' ? error.message : undefined}
              value={goalAmount}
              onChange={(value) => {
                setConfirmedKey(undefined)
                setGoalAmount(value)
                clearError('goal')
              }}
            />
          </View>
        ) : null}
        {!activeDebts.length && !activeGoals.length ? (
          <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
            {existing
              ? 'Necesitas una deuda o meta activa para repartir tu saldo.'
              : 'No tienes deudas ni metas activas. El ingreso queda en tu cuenta operativa.'}
          </Text>
        ) : null}
        {error?.field === 'total' ? (
          <Text {...typography.bodySm} color={colors.error}>
            {error.message}
          </Text>
        ) : null}
        <AllocationTotal label="Total distribuido" value={appliedDebt + goalAmount} />
      </View>
    </SheetFormLayout>
  )
}
