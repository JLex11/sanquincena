import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, useKeyboardInset, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Button,
  Card,
  EmptyStateCard,
  SheetFormLayout,
  SheetHeader,
  ToggleSwitch,
} from '../../components/ui'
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
  const { colors, spacing, typography, fonts } = useTheme()
  const keyboardInset = useKeyboardInset()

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
  const compact = keyboardInset > 0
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
    if (isSettled || cappedExtra <= 0) {
      hapticNotification('warning')
      setErrorMessage('Ingresa un monto mayor a $0 para registrar el abono.')
      return
    }
    const record = recordExtraDebtPayment(debt.id, cappedExtra, {
      dateISO: todayISO,
      deductFromOperating,
    })
    if (!record) {
      hapticNotification('error')
      setErrorMessage('No se pudo registrar el abono en esta deuda.')
      return
    }
    hapticNotification('success')
    navigation.goBack()
  }

  return (
    <SheetFormLayout
      title="Simular abono extra"
      subtitle={`${debt.name} · Saldo ${formatCOP(debt.balance)}`}
      onClose={() => navigation.goBack()}
      footer={
        <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button title="Cerrar" variant="secondary" onPress={() => navigation.goBack()} />
          <Button
            title="Registrar abono"
            variant="primary"
            layout={{ flex: 1 }}
            disabled={isSettled || cappedExtra <= 0}
            onPress={handleRegister}
          />
        </View>
      }
    >
      <View layout={{ gap: spacing.sm }} isUserInteractionEnabled={!isSettled}>
        <MoneyInput
          label="Abono extraordinario a capital *"
          value={extraAmount}
          dimmed={isSettled}
          onChangeValue={changeAmount}
          error={errorMessage}
          hint={
            isCapped
              ? `Abono ajustado al saldo pendiente (${formatCOP(debt.balance)}).`
              : `Puedes abonar hasta ${formatCOP(debt.balance)}.`
          }
          autoFocus={!isSettled}
        />
        {!isSettled ? (
          <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {presetActions.map(({ label, value }) => (
              <Button
                key={label}
                title={label}
                size="sm"
                variant={value === extraAmount ? 'tonal' : 'subtle'}
                accessibilityLabel={`${label}, ${formatCOP(value)}${value === extraAmount ? ', seleccionado' : ''}`}
                onPress={() => changeAmount(value)}
              />
            ))}
          </View>
        ) : null}
      </View>

      <Card
        variant="container"
        padding={compact ? spacing.md : spacing.lg}
        layout={{ gap: compact ? spacing.sm : spacing.md }}
      >
        <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
          <View layout={{ flexGrow: 1, gap: spacing.xs }}>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
            >
              Tiempo ahorrado
            </Text>
            <Text
              color={colors.primary}
              font={fonts.tabularBold}
              fontSize={typography.headlineMd.fontSize}
              lineHeight={typography.headlineMd.lineHeight}
            >
              {simulation.monthsSaved === null
                ? 'No disponible'
                : `${simulation.monthsSaved} ${simulation.monthsSaved === 1 ? 'mes' : 'meses'}`}
            </Text>
            {!compact ? (
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelSm.fontSize}
                lineHeight={typography.labelSm.lineHeight}
                fontWeight={typography.labelSm.fontWeight}
              >
                {simulation.monthsSaved === null
                  ? simulation.baselineMonths === null && simulation.simulatedMonths !== null
                    ? `Con el abono: ${simulation.simulatedMonths} meses. Sin abono no se liquida en ${simulation.horizonMonths} meses.`
                    : `No se puede calcular el ahorro total: al menos un escenario no se liquida en ${simulation.horizonMonths} meses.`
                  : `De ${simulation.baselineMonths} a ${simulation.simulatedMonths} meses`}
              </Text>
            ) : null}
          </View>

          <View layout={{ flexGrow: 1, gap: spacing.xs }}>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
            >
              Intereses ahorrados
            </Text>
            <Text
              color={colors.primary}
              font={fonts.tabularBold}
              fontSize={typography.headlineMd.fontSize}
              lineHeight={typography.headlineMd.lineHeight}
            >
              {simulation.interestSaved === null
                ? 'No disponible'
                : formatCOP(simulation.interestSaved)}
            </Text>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelSm.fontSize}
              lineHeight={typography.labelSm.lineHeight}
              fontWeight={typography.labelSm.fontWeight}
            >
              {`Nuevo saldo: ${formatCOP(remainingAfterExtra)}`}
            </Text>
          </View>
        </View>
      </Card>

      <Card variant="low" padding={spacing.md} layout={{ gap: spacing.xs }}>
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
            : 'Solo reduce el saldo de la deuda sin mover tu Cuenta operativa.'}
        </Text>
      </Card>
      {isSettled || cappedExtra <= 0 ? (
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          {isSettled
            ? 'Esta deuda ya está pagada.'
            : 'Ingresa un abono mayor a $0 para registrarlo.'}
        </Text>
      ) : null}
    </SheetFormLayout>
  )
}
