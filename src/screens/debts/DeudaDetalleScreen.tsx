import { SharedElement, useNavigation, useRoute } from 'nitro-ui-navigation'
import {
  ScrollView,
  ScrollViewContent,
  Text,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Badge,
  Button,
  Card,
  EmptyStateCard,
  EnteringView,
  getFloatingBottomContentOffset,
  ProgressBar,
  SegmentedControl,
  ToggleSwitch,
  useValuePulse,
} from '../../components/ui'
import { generateDebtSchedule } from '../../domain/amortization'
import {
  activeCardPlans,
  computePlanInstallmentStep,
  planLastDueDateISO,
  planMonthlyRate,
} from '../../domain/cardBilling'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { hapticImpact, hapticNotification } from '../../native/haptics'
import type {
  DebtsStackParamList,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialStore } from '../../state/FinancialStore'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../theme/tokens'

export interface DeudaDetalleScreenProps {
  navigation?: StackNavigationProp<DebtsStackParamList, 'DeudaDetalle'>
  route?: ScreenRouteProp<DebtsStackParamList, 'DeudaDetalle'>
}

const INITIAL_SCHEDULE_LIMIT = 60

function formatRateEA(rateEA: number): string {
  const pct = Number.isFinite(rateEA) ? Math.max(0, rateEA * 100) : 0
  return Number(pct.toFixed(2)).toString()
}

function safeFormatSpanishDate(dateISO: string): string {
  try {
    return formatSpanishDate(dateISO, 'medium')
  } catch {
    return dateISO
  }
}

export function DeudaDetalleScreen({
  navigation: propNavigation,
  route: propRoute,
}: DeudaDetalleScreenProps) {
  const hookNavigation = useNavigation<StackNavigationProp<DebtsStackParamList, 'DeudaDetalle'>>()
  const hookRoute = useRoute<ScreenRouteProp<DebtsStackParamList, 'DeudaDetalle'>>()
  const navigation = propNavigation ?? hookNavigation
  const route = propRoute ?? hookRoute
  const { debtId } = route.params
  const {
    state,
    deleteDebt,
    payDebtInstallment,
    undoDebtInstallment,
    reverseCardPurchase,
    setDebtStatementOverride,
  } = useFinancialStore()
  const { colors, spacing, radii, typography, fonts } = useTheme()
  const insets = useSafeAreaInsets()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const [showAllRows, setShowAllRows] = useState(false)
  const [confirmation, setConfirmation] = useState<'pay' | 'undo' | 'delete' | null>(null)
  const [operationMessage, setOperationMessage] = useState<string | null>(null)
  const [operationError, setOperationError] = useState<string | null>(null)
  const [alreadyIncluded, setAlreadyIncluded] = useState(false)
  const [payMode, setPayMode] = useState<'scheduled' | 'full' | 'custom'>('scheduled')
  const [customPayAmount, setCustomPayAmount] = useState(0)
  const [editingStatement, setEditingStatement] = useState(false)
  const [statementAmount, setStatementAmount] = useState(0)

  const debt = useMemo(() => state.debts.find((d) => d.id === debtId), [state.debts, debtId])
  const balanceRef = useRef<ViewRef | null>(null)
  useValuePulse(balanceRef, { value: debt?.balance, peakScale: 1.03 })

  useLayoutEffect(() => {
    navigation.setOptions({
      sharedElementId: `debt-${debtId}`,
      title: debt ? debt.name : 'Detalle de deuda',
    })
  }, [navigation, debtId, debt])

  const schedule = useMemo(
    () =>
      debt ? generateDebtSchedule(debt, debt.scheduleStartDateISO ?? state.anchorDateISO) : null,
    [debt, state.anchorDateISO],
  )

  if (!debt || !schedule) {
    return (
      <View
        layout={{
          flex: 1,
          justifyContent: 'center',
          paddingHorizontal: spacing.pageMargin,
        }}
        style={{ background: colors.background }}
      >
        <EmptyStateCard
          title="Deuda no encontrada"
          description="Esta deuda fue eliminada o ya no se encuentra disponible."
          primaryAction={{
            label: 'Volver',
            onPress: () => navigation.goBack(),
          }}
        />
      </View>
    )
  }

  const isSettled = debt.balance <= 0
  const isCreditCard = debt.kind === 'credit_card'
  const isNegAmort = !isSettled && schedule.negativeAmortization
  const visibleRows = showAllRows ? schedule.rows : schedule.rows.slice(0, INITIAL_SCHEDULE_LIMIT)
  const reversedExtraPayments = [...debt.extraPayments].reverse()
  const activePlans = activeCardPlans(debt)
  const activePlanRows = activePlans.map((plan) => {
    const remainingCount = Math.max(1, plan.installmentsTotal - plan.installmentsPaid)
    return {
      plan,
      step: computePlanInstallmentStep(
        plan.remainingPrincipal,
        remainingCount,
        planMonthlyRate(plan, debt.annualRateEA),
      ),
      lastDue: planLastDueDateISO(plan, debt.paymentDay),
    }
  })
  const activePlansMonthlyTotal = activePlanRows.reduce((total, row) => total + row.step.payment, 0)
  const nextInstallment = schedule.rows[0]
  const lastPayment = debt.payments?.findLast((payment) => !payment.reversed)
  const fullPayoffAmount = nextInstallment
    ? nextInstallment.startingBalance + nextInstallment.interest
    : debt.balance
  const hasStatementOverride =
    isCreditCard &&
    nextInstallment !== undefined &&
    debt.currentStatementOverride?.dueDateISO === nextInstallment.dateISO

  const resolvedCustomPayAmount =
    isCreditCard && payMode === 'full'
      ? fullPayoffAmount
      : isCreditCard && payMode === 'custom'
        ? customPayAmount
        : undefined

  const executePayment = (action: 'pay' | 'undo') => {
    const result =
      action === 'pay'
        ? payDebtInstallment(
            debt.id,
            nextInstallment?.dateISO,
            !alreadyIncluded,
            resolvedCustomPayAmount,
          )
        : undoDebtInstallment(debt.id)
    setConfirmation(null)
    if (!result.ok) {
      hapticNotification('error')
      setOperationMessage(null)
      setOperationError(result.error ?? 'No fue posible completar la operación.')
      return
    }
    hapticNotification('success')
    setOperationError(null)
    setOperationMessage(action === 'pay' ? 'Cuota registrada.' : 'Pago de cuota deshecho.')
    if (action === 'pay') {
      setAlreadyIncluded(false)
      setPayMode('scheduled')
      setCustomPayAmount(0)
    }
  }

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentInsetAdjustmentBehavior="automatic"
      layout={{ flex: 1 }}
      style={{ background: colors.background }}
    >
      <ScrollViewContent
        layout={{
          paddingHorizontal: spacing.pageMargin,
          paddingTop: spacing.lg,
          paddingBottom: getFloatingBottomContentOffset(insets.bottom),
          gap: spacing.lg,
        }}
      >
        <SharedElement id={`debt-${debt.id}`}>
          <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                gap: spacing.md,
              }}
            >
              <View layout={{ flex: 1, gap: spacing.xs }}>
                <View
                  layout={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: spacing.xs,
                  }}
                >
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.headlineMd.fontSize}
                    lineHeight={typography.headlineMd.lineHeight}
                    fontWeight={typography.headlineMd.fontWeight}
                    layout={{ flexShrink: 1 }}
                  >
                    {debt.name}
                  </Text>
                  <Badge
                    label={debt.kind === 'credit_card' ? 'Tarjeta' : 'Préstamo'}
                    tone="neutral"
                  />
                </View>

                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight={typography.bodySm.fontWeight}
                >
                  {`Tasa ${formatRateEA(debt.annualRateEA)}% E.A. · Corte día ${debt.cutoffDay} · Pago día ${debt.paymentDay}`}
                </Text>
              </View>
            </View>

            <View layout={{ gap: spacing.xxs }}>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight={typography.labelMd.fontWeight}
              >
                Saldo pendiente
              </Text>
              <View ref={balanceRef}>
                <Text
                  color={isSettled ? colors.primary : colors.onSurface}
                  font={fonts.tabularBold}
                  fontSize={typography.displayLgMobile.fontSize}
                  lineHeight={typography.displayLgMobile.lineHeight}
                >
                  {formatCOP(debt.balance)}
                </Text>
              </View>
            </View>

            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />

            <View
              layout={{
                flexDirection: 'row',
                gap: spacing.md,
              }}
            >
              <View layout={{ flex: 1, gap: spacing.xxs }}>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.labelSm.fontSize}
                  lineHeight={typography.labelSm.lineHeight}
                  fontWeight={typography.labelSm.fontWeight}
                >
                  {isCreditCard ? 'Próxima cuota' : 'Cuota mensual'}
                </Text>
                <Text
                  color={colors.onSurface}
                  font={fonts.tabularBold}
                  fontSize={typography.titleMd.fontSize}
                  lineHeight={typography.titleMd.lineHeight}
                >
                  {formatCOP(nextInstallment?.payment ?? debt.monthlyPayment)}
                </Text>
              </View>

              <View layout={{ flex: 1, gap: spacing.xxs }}>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.labelSm.fontSize}
                  lineHeight={typography.labelSm.lineHeight}
                  fontWeight={typography.labelSm.fontWeight}
                >
                  Plazo restante
                </Text>
                <Text
                  color={isNegAmort ? colors.error : colors.primary}
                  fontSize={typography.titleMd.fontSize}
                  lineHeight={typography.titleMd.lineHeight}
                  fontWeight="semibold"
                >
                  {isSettled
                    ? 'Saldada'
                    : isNegAmort || schedule.payoffMonths === null
                      ? 'No amortiza'
                      : `${schedule.payoffMonths} ${schedule.payoffMonths === 1 ? 'mes' : 'meses'}`}
                </Text>
              </View>

              <View layout={{ flex: 1, gap: spacing.xxs }}>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.labelSm.fontSize}
                  lineHeight={typography.labelSm.lineHeight}
                  fontWeight={typography.labelSm.fontWeight}
                >
                  Interés total
                </Text>
                <Text
                  color={colors.onSurface}
                  font={fonts.tabularBold}
                  fontSize={typography.titleMd.fontSize}
                  lineHeight={typography.titleMd.lineHeight}
                >
                  {formatCOP(schedule.totalInterest)}
                </Text>
              </View>
            </View>

            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelSm.fontSize}
              lineHeight={typography.labelSm.lineHeight}
              fontWeight={typography.labelSm.fontWeight}
            >
              Las cuotas se detienen automáticamente al llegar a $0.
            </Text>

            {isNegAmort ? (
              <View
                layout={{
                  padding: spacing.sm,
                  ...hairlineBorderLayout(1),
                }}
                style={{
                  background: colors.errorContainer,
                  cornerRadius: radii.sm,
                  ...hairlineBorderStyle(colors, colors.error),
                }}
              >
                <Text
                  color={colors.onErrorContainer}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight={typography.bodySm.fontWeight}
                >
                  Advertencia: la cuota actual no cubre los intereses mensuales generados por la
                  tasa E.A., por lo que el capital no disminuye.
                </Text>
              </View>
            ) : null}
          </Card>
        </SharedElement>

        <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.sm }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight={typography.titleLg.fontWeight}
          >
            Pago de cuota
          </Text>
          {nextInstallment ? (
            <>
              <Text
                color={colors.onSurface}
                fontSize={typography.bodyMd.fontSize}
                fontWeight={typography.bodyMd.fontWeight}
                lineHeight={typography.bodyMd.lineHeight}
              >
                {`Próxima cuota: ${formatCOP(nextInstallment.payment)} · ${safeFormatSpanishDate(nextInstallment.dateISO)}${hasStatementOverride ? ' (extracto ajustado)' : ''}`}
              </Text>
              {isCreditCard ? (
                <View layout={{ gap: spacing.sm }}>
                  {editingStatement ? (
                    <View layout={{ gap: spacing.xs }}>
                      <MoneyInput
                        label="Valor real del extracto de este mes"
                        value={statementAmount}
                        onChangeValue={setStatementAmount}
                      />
                      <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
                        <Button
                          title="Guardar extracto"
                          variant="secondary"
                          size="sm"
                          layout={{ flex: 1 }}
                          onPress={() => {
                            const res = setDebtStatementOverride(debt.id, {
                              dueDateISO: nextInstallment.dateISO,
                              amount: statementAmount,
                            })
                            if (!res.ok) {
                              setOperationError(res.error ?? 'No se pudo ajustar el extracto.')
                              return
                            }
                            setOperationError(null)
                            setOperationMessage('Extracto del mes ajustado.')
                            setEditingStatement(false)
                          }}
                        />
                        <Button
                          title="Cancelar"
                          variant="ghost"
                          size="sm"
                          onPress={() => setEditingStatement(false)}
                        />
                      </View>
                    </View>
                  ) : (
                    <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
                      <Button
                        title={
                          hasStatementOverride ? 'Cambiar extracto' : 'Ajustar extracto del mes'
                        }
                        variant="tonal"
                        size="sm"
                        onPress={() => {
                          setStatementAmount(nextInstallment.payment)
                          setEditingStatement(true)
                        }}
                      />
                      {hasStatementOverride ? (
                        <Button
                          title="Restaurar cálculo"
                          variant="ghost"
                          size="sm"
                          onPress={() => {
                            setDebtStatementOverride(debt.id, undefined)
                            setOperationMessage('Se restauró el cálculo estimado del mes.')
                          }}
                        />
                      ) : null}
                    </View>
                  )}

                  <SegmentedControl<'scheduled' | 'full' | 'custom'>
                    fullWidth
                    options={[
                      { value: 'scheduled', label: 'Cuota del mes' },
                      { value: 'full', label: 'Pago total' },
                      { value: 'custom', label: 'Otro valor' },
                    ]}
                    value={payMode}
                    onChange={(nextMode) => {
                      setPayMode(nextMode)
                      setConfirmation(null)
                      if (nextMode === 'custom' && customPayAmount <= 0) {
                        setCustomPayAmount(nextInstallment.payment)
                      }
                    }}
                  />

                  {payMode === 'custom' ? (
                    <MoneyInput
                      label="Monto a pagar"
                      value={customPayAmount}
                      onChangeValue={setCustomPayAmount}
                    />
                  ) : null}
                </View>
              ) : null}
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
              >
                {alreadyIncluded
                  ? 'Se actualizará la deuda sin descontar de nuevo la cuenta operativa.'
                  : 'Al registrar el pago se descontará el importe de la cuenta operativa y se actualizará el saldo de la deuda.'}
              </Text>
              <ToggleSwitch
                label="El pago ya está incluido en mi saldo real"
                value={alreadyIncluded}
                onValueChange={(value) => {
                  setAlreadyIncluded(value)
                  setConfirmation(null)
                }}
              />
              <Button
                title={
                  confirmation === 'pay' ? 'Confirmar pago de cuota' : 'Registrar pago de cuota'
                }
                variant="primary"
                fullWidth
                onPress={() => {
                  if (confirmation === 'pay') {
                    hapticImpact('medium')
                    executePayment('pay')
                    return
                  }
                  setOperationError(null)
                  setOperationMessage(null)
                  setConfirmation('pay')
                }}
              />
            </>
          ) : (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              fontWeight={typography.bodySm.fontWeight}
              lineHeight={typography.bodySm.lineHeight}
            >
              {isSettled ? 'No hay cuotas pendientes.' : 'Activa la deuda para registrar cuotas.'}
            </Text>
          )}
          {lastPayment ? (
            <>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
              >
                {`Última cuota registrada: ${formatCOP(lastPayment.payment)} · vencimiento ${safeFormatSpanishDate(lastPayment.dueDateISO)}. Puedes deshacerla si el saldo no cambió después.`}
              </Text>
              <Button
                title={confirmation === 'undo' ? 'Confirmar deshacer pago' : 'Deshacer último pago'}
                variant="secondary"
                fullWidth
                onPress={() => {
                  if (confirmation === 'undo') {
                    hapticImpact('medium')
                    executePayment('undo')
                    return
                  }
                  setOperationError(null)
                  setOperationMessage(null)
                  setConfirmation('undo')
                }}
              />
            </>
          ) : null}
          {confirmation === 'pay' || confirmation === 'undo' ? (
            <EnteringView key={confirmation} layout={{ gap: spacing.sm }}>
              {confirmation === 'undo' && lastPayment ? (
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  fontWeight={typography.bodySm.fontWeight}
                  lineHeight={typography.bodySm.lineHeight}
                >
                  {lastPayment.cashDebited
                    ? 'Se restaurará el saldo anterior y el importe descontado a la cuenta operativa.'
                    : 'Se restaurará el saldo anterior de la deuda. El saldo conciliado de la cuenta operativa no cambiará.'}
                </Text>
              ) : null}
              <Button
                title="Cancelar"
                variant="ghost"
                fullWidth
                onPress={() => setConfirmation(null)}
              />
            </EnteringView>
          ) : null}
          {operationError ? (
            <EnteringView key={operationError}>
              <Text
                color={colors.error}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                {operationError}
              </Text>
            </EnteringView>
          ) : null}
          {operationMessage ? (
            <EnteringView key={operationMessage}>
              <Text
                color={colors.primary}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                {operationMessage}
              </Text>
            </EnteringView>
          ) : null}
        </Card>

        <View layout={{ gap: spacing.sm }}>
          <Button
            title="Simular abono extra"
            variant="primary"
            fullWidth
            disabled={isSettled}
            onPress={() => navigation.navigate('SimularAbonoSheet', { debtId: debt.id })}
          />
          <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
            <Button
              title="Editar"
              variant="secondary"
              layout={{ flex: 1 }}
              onPress={() => rootNavigation.navigate('DeudaFormSheet', { debtId: debt.id })}
            />
            <Button
              title="Eliminar"
              variant="destructive"
              layout={{ flex: 1 }}
              onPress={() => setConfirmation('delete')}
            />
          </View>
          {confirmation === 'delete' ? (
            <>
              <Text
                color={colors.error}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
              >
                Se eliminarán la deuda y su historial. Esta acción no se puede deshacer.
              </Text>
              <Button
                title="Confirmar eliminación"
                variant="destructive"
                fullWidth
                onPress={() => {
                  deleteDebt(debt.id)
                  navigation.goBack()
                }}
              />
              <Button
                title="Cancelar"
                variant="ghost"
                fullWidth
                onPress={() => setConfirmation(null)}
              />
            </>
          ) : null}
        </View>

        {isCreditCard && activePlans.length > 0 ? (
          <View layout={{ gap: spacing.sm }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleLg.fontSize}
              lineHeight={typography.titleLg.lineHeight}
              fontWeight={typography.titleLg.fontWeight}
            >
              Compras en cuotas activas
            </Text>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
            >
              {`${activePlans.length} ${activePlans.length === 1 ? 'compra' : 'compras'} · ${formatCOP(activePlansMonthlyTotal)} al mes`}
            </Text>
            <Card variant="surface" padding={0}>
              {activePlanRows.map(({ plan, step, lastDue }, idx) => {
                return (
                  <View key={plan.id}>
                    <View
                      layout={{
                        paddingHorizontal: spacing.lg,
                        paddingVertical: spacing.md,
                        gap: spacing.xs,
                      }}
                    >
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
                          fontSize={typography.titleMd.fontSize}
                          lineHeight={typography.titleMd.lineHeight}
                          fontWeight={typography.titleMd.fontWeight}
                          layout={{ flex: 1 }}
                        >
                          {plan.title}
                        </Text>
                        <Text
                          color={colors.onSurface}
                          font={fonts.tabularBold}
                          fontSize={typography.titleMd.fontSize}
                          lineHeight={typography.titleMd.lineHeight}
                        >
                          {`${formatCOP(step.payment)}/mes`}
                        </Text>
                      </View>
                      <Text
                        color={colors.onSurfaceVariant}
                        fontSize={typography.bodySm.fontSize}
                        fontWeight={typography.bodySm.fontWeight}
                        lineHeight={typography.bodySm.lineHeight}
                      >
                        {`${plan.category} · Cuota ${plan.installmentsPaid}/${plan.installmentsTotal} · Saldo ${formatCOP(plan.remainingPrincipal)} · Termina ${safeFormatSpanishDate(lastDue)}`}
                      </Text>
                      <ProgressBar
                        value={
                          plan.installmentsTotal > 0
                            ? plan.installmentsPaid / plan.installmentsTotal
                            : 0
                        }
                        height={4}
                        tone="primary"
                      />
                      {plan.installmentsPaid === 0 ? (
                        <View layout={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                          <Button
                            title="Revertir compra"
                            variant="ghost"
                            size="sm"
                            onPress={() => {
                              const res = reverseCardPurchase(debt.id, plan.id)
                              if (!res.ok) {
                                setOperationError(res.error ?? 'No se pudo revertir la compra.')
                                return
                              }
                              setOperationError(null)
                              setOperationMessage(`Compra "${plan.title}" revertida.`)
                            }}
                          />
                        </View>
                      ) : null}
                    </View>
                    {idx < activePlans.length - 1 ? (
                      <View
                        layout={{ height: 1, marginHorizontal: spacing.lg }}
                        style={{ background: colors.outlineVariant }}
                      />
                    ) : null}
                  </View>
                )
              })}
            </Card>
          </View>
        ) : null}

        <View layout={{ gap: spacing.sm }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight={typography.titleLg.fontWeight}
          >
            Historial de abonos extra
          </Text>

          {reversedExtraPayments.length === 0 ? (
            <Card variant="low" padding={spacing.md}>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                No has registrado abonos extraordinarios a capital todavía.
              </Text>
            </Card>
          ) : (
            <Card variant="surface" padding={0}>
              {reversedExtraPayments.map((ep, idx) => (
                <View key={ep.id}>
                  {idx > 0 ? (
                    <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                  ) : null}
                  <View
                    layout={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingHorizontal: spacing.lg,
                      paddingVertical: spacing.md,
                      gap: spacing.md,
                    }}
                  >
                    <View layout={{ flex: 1, gap: spacing.xxs }}>
                      <Text
                        color={colors.onSurface}
                        fontSize={typography.titleMd.fontSize}
                        lineHeight={typography.titleMd.lineHeight}
                        fontWeight={typography.titleMd.fontWeight}
                      >
                        {safeFormatSpanishDate(ep.dateISO)}
                      </Text>
                      <Text
                        color={colors.onSurfaceVariant}
                        fontSize={typography.bodySm.fontSize}
                        lineHeight={typography.bodySm.lineHeight}
                        fontWeight={typography.bodySm.fontWeight}
                      >
                        {ep.deductFromOperating === false
                          ? 'Sin descuento de Cuenta operativa'
                          : 'Descontado de Cuenta operativa'}
                      </Text>
                    </View>
                    <Text
                      color={colors.primary}
                      font={fonts.tabularBold}
                      fontSize={typography.titleMd.fontSize}
                      lineHeight={typography.titleMd.lineHeight}
                    >
                      {formatCOP(ep.amount)}
                    </Text>
                  </View>
                </View>
              ))}
            </Card>
          )}
        </View>

        <View layout={{ gap: spacing.sm }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight={typography.titleLg.fontWeight}
          >
            Amortización mensual
          </Text>

          {schedule.rows.length === 0 ? (
            <Card variant="low" padding={spacing.md}>
              <Text
                color={colors.primary}
                fontSize={typography.bodyMd.fontSize}
                lineHeight={typography.bodyMd.lineHeight}
                fontWeight="semibold"
              >
                Esta deuda ya llegó a $0 y no generará más cuotas.
              </Text>
            </Card>
          ) : (
            <>
              <Card variant="surface" padding={0}>
                {visibleRows.map((row, idx) => (
                  <View key={String(row.monthIndex)}>
                    {idx > 0 ? (
                      <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                    ) : null}
                    <View
                      layout={{
                        paddingHorizontal: spacing.lg,
                        paddingVertical: spacing.md,
                        gap: spacing.xs,
                      }}
                    >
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
                          fontSize={typography.titleMd.fontSize}
                          lineHeight={typography.titleMd.lineHeight}
                          fontWeight={typography.titleMd.fontWeight}
                        >
                          {`Cuota #${row.monthIndex} · ${safeFormatSpanishDate(row.dateISO)}`}
                        </Text>
                        <Text
                          color={row.endingBalance === 0 ? colors.primary : colors.onSurface}
                          font={fonts.tabularBold}
                          fontSize={typography.labelMd.fontSize}
                          lineHeight={typography.labelMd.lineHeight}
                        >
                          {`Saldo: ${formatCOP(row.endingBalance)}`}
                        </Text>
                      </View>

                      <View
                        layout={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: spacing.sm,
                        }}
                      >
                        <Text
                          color={colors.primary}
                          font={fonts.tabularRegular}
                          fontSize={typography.labelSm.fontSize}
                          lineHeight={typography.labelSm.lineHeight}
                        >
                          {`Capital: ${formatCOP(row.principal)}`}
                        </Text>
                        <Text
                          color={row.principal <= 0 ? colors.error : colors.onSurfaceVariant}
                          font={fonts.tabularRegular}
                          fontSize={typography.labelSm.fontSize}
                          lineHeight={typography.labelSm.lineHeight}
                        >
                          {`Interés: ${formatCOP(row.interest)}`}
                        </Text>
                        <Text
                          color={colors.onSurfaceVariant}
                          font={fonts.tabularRegular}
                          fontSize={typography.labelSm.fontSize}
                          lineHeight={typography.labelSm.lineHeight}
                        >
                          {`Cuota: ${formatCOP(row.payment)}`}
                        </Text>
                      </View>
                    </View>
                  </View>
                ))}
              </Card>

              {schedule.rows.length > INITIAL_SCHEDULE_LIMIT && !showAllRows ? (
                <Button
                  title={`Ver todas las cuotas (${schedule.rows.length})`}
                  variant="subtle"
                  fullWidth
                  onPress={() => setShowAllRows(true)}
                />
              ) : null}
            </>
          )}
        </View>
      </ScrollViewContent>
    </ScrollView>
  )
}
