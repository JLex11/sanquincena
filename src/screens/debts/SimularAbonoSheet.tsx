import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useRef, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Button,
  EmptyStateCard,
  SegmentedControl,
  SheetFormLayout,
  SheetHeader,
  ToggleSwitch,
} from '../../components/ui'
import { PlanAmount, PlanLine } from '../../components/ui/PlanSummary'
import {
  generateDebtSchedule,
  hasOverdueDebtInstallment,
  simulateExtraDebtPayment,
} from '../../domain/amortization'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { operatingBalance } from '../../domain/pockets'
import { hapticNotification } from '../../native/haptics'
import type {
  DebtsStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialActions, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { SimulationColumns } from '../plan/SimulationColumns'

export interface SimularAbonoSheetProps {
  navigation?: StackNavigationProp<DebtsStackParamList, 'SimularAbonoSheet'>
  route?: ScreenRouteProp<DebtsStackParamList, 'SimularAbonoSheet'>
}

export function SimularAbonoSheet({
  navigation: propNavigation,
  route: propRoute,
}: SimularAbonoSheetProps) {
  const hookNavigation =
    useNavigation<StackNavigationProp<DebtsStackParamList, 'SimularAbonoSheet'>>()
  const hookRoute = useRoute<ScreenRouteProp<DebtsStackParamList, 'SimularAbonoSheet'>>()
  const navigation = propNavigation ?? hookNavigation
  const route = propRoute ?? hookRoute
  const { debtId } = route.params
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const { recordExtraDebtPayment } = useFinancialActions()
  const { colors, spacing, typography } = useTheme()

  const debt = useMemo(() => state.debts.find((d) => d.id === debtId), [state.debts, debtId])

  const [extraAmount, setExtraAmount] = useState<number>(0)
  const [deductFromOperating, setDeductFromOperating] = useState<boolean>(true)
  const [errorMessage, setErrorMessage] = useState<string | undefined>(undefined)

  const cappedExtra = useMemo(() => {
    if (!debt || debt.balance <= 0 || extraAmount <= 0) return 0
    return Math.min(extraAmount, debt.balance)
  }, [debt, extraAmount])

  const overdueDate = useMemo(() => {
    if (!debt || debt.balance <= 0) return undefined
    const startDate = debt.scheduleStartDateISO ?? state.anchorDateISO
    if (!hasOverdueDebtInstallment(debt, startDate, todayISO)) return undefined
    return generateDebtSchedule(debt, startDate, 1).rows[0]?.dateISO
  }, [debt, state.anchorDateISO, todayISO])

  const simulation = useMemo(() => {
    if (!debt || overdueDate) return null
    return simulateExtraDebtPayment(
      debt,
      cappedExtra,
      debt.scheduleStartDateISO ?? state.anchorDateISO,
    )
  }, [debt, cappedExtra, overdueDate, state.anchorDateISO])

  const submittingRef = useRef(false)
  if (!debt || overdueDate || !simulation) {
    return (
      <View layout={{ flex: 1 }} style={{ background: colors.surfaceContainerLowest }}>
        <SheetHeader
          title="Simular abono extra"
          respectSafeAreaTop={false}
          onClose={() => navigation.goBack()}
        />
        <View
          layout={{
            flex: 1,
            justifyContent: 'center',
            paddingHorizontal: spacing.lg,
          }}
        >
          <EmptyStateCard
            title={overdueDate ? 'Hay cuotas vencidas pendientes' : 'Deuda no encontrada'}
            description={
              overdueDate
                ? `Registra primero la cuota vencida el ${formatSpanishDate(overdueDate, 'medium')} en el detalle de la deuda. Así el abono no se aplicará retroactivamente.`
                : 'No fue posible cargar la deuda seleccionada.'
            }
            primaryAction={{
              label: 'Cerrar',
              onPress: () => navigation.goBack(),
            }}
          />
        </View>
      </View>
    )
  }

  const isCapped = extraAmount > debt.balance && debt.balance > 0
  const isSettled = debt.balance <= 0
  const remainingAfterExtra = Math.max(0, debt.balance - simulation.cappedExtraAmount)
  const months = (n: number | null) =>
    n === null ? 'No disponible' : n + (n === 1 ? ' mes' : ' meses')
  const presetActions = [
    { label: '25%', value: Math.round(debt.balance * 0.25) },
    { label: '50%', value: Math.round(debt.balance * 0.5) },
    { label: 'Liquidar todo', value: Math.round(debt.balance) },
  ]
  const changeAmount = (amount: number) => {
    setExtraAmount(amount)
    setErrorMessage(undefined)
  }

  const handleRegister = () => {
    if (submittingRef.current) return
    if (isSettled || cappedExtra <= 0) {
      hapticNotification('warning')
      setErrorMessage('Ingresa un monto mayor a $0 para registrar el abono.')
      return
    }
    submittingRef.current = true
    const record = recordExtraDebtPayment(debt.id, cappedExtra, {
      dateISO: todayISO,
      deductFromOperating,
    })
    if (!record) {
      submittingRef.current = false
      hapticNotification('error')
      setErrorMessage('No se pudo registrar el abono en esta deuda.')
      return
    }
    hapticNotification('success')
    navigation.goBack()
  }

  return (
    <SheetFormLayout
      wide
      title="Simular abono extra"
      onClose={() => navigation.goBack()}
      footer={
        <Button
          title="Registrar abono"
          variant="primary"
          fullWidth
          disabled={isSettled || cappedExtra <= 0}
          onPress={handleRegister}
        />
      }
    >
      <SimulationColumns
        first={
          <>
            <PlanAmount
              label="Ahorro estimado en intereses"
              value={
                simulation.interestSaved === null
                  ? 'No disponible'
                  : formatCOP(simulation.interestSaved)
              }
            />
            <View layout={{ gap: spacing.sm }} isUserInteractionEnabled={!isSettled}>
              <PlanLine
                title={debt.name}
                subtitle="Saldo de capital"
                icon={
                  debt.kind === 'credit_card' ? 'debts' : /moto/i.test(debt.name) ? 'moto' : 'bank'
                }
                value={formatCOP(debt.balance)}
              />
              <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
              <MoneyInput
                label="Abono extra a capital"
                value={extraAmount}
                dimmed={isSettled}
                onChangeValue={changeAmount}
                error={errorMessage}
                hint={
                  isCapped
                    ? `Abono ajustado al saldo pendiente (${formatCOP(debt.balance)}).`
                    : undefined
                }
              />
              {!isSettled ? (
                <SegmentedControl
                  variant="inset"
                  fullWidth
                  value={String(presetActions.findIndex((p) => p.value === extraAmount))}
                  options={presetActions.map((p, i) => ({ value: String(i), label: p.label }))}
                  onChange={(value) => changeAmount(presetActions[Number(value)]!.value)}
                />
              ) : null}
            </View>
          </>
        }
        second={
          <>
            <View layout={{ gap: spacing.xs }}>
              <Text {...typography.titleLg} color={colors.onSurface}>
                Después del abono
              </Text>
              <PlanLine icon="wallet" title="Nuevo saldo" value={formatCOP(remainingAfterExtra)} />
              <PlanLine
                icon="calendar"
                title="Plazo restante"
                value={months(simulation.simulatedMonths)}
              />
              <PlanLine
                icon="clock"
                title="Tiempo que ahorras"
                value={months(simulation.monthsSaved)}
              />
              {simulation.monthsSaved === null ? (
                <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                  {`Al menos un escenario supera los ${simulation.horizonMonths} meses de la proyección.`}
                </Text>
              ) : null}
            </View>
            <View layout={{ gap: spacing.xs }}>
              <ToggleSwitch
                disabled={isSettled}
                label="Descontar de Cuenta operativa"
                value={deductFromOperating}
                onValueChange={setDeductFromOperating}
              />
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                {deductFromOperating
                  ? `Saldo operativo disponible: ${formatCOP(operatingBalance(state))}`
                  : 'Solo reduce el saldo de la deuda sin mover tu bolsillo Cuenta operativa.'}
              </Text>
            </View>
            {isSettled || cappedExtra <= 0 ? (
              <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                {isSettled
                  ? 'Esta deuda ya está pagada.'
                  : 'Ingresa un abono mayor a $0 para registrarlo.'}
              </Text>
            ) : null}
          </>
        }
      />
    </SheetFormLayout>
  )
}
