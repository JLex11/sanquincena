import { SharedElement, useNavigation, useRoute } from 'nitro-ui-navigation'
import {
  ScrollView,
  ScrollViewContent,
  Text,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { memo, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Button,
  Card,
  EmptyStateCard,
  EnteringView,
  FloatingBackButton,
  FloatingHeader,
  type FloatingHeaderAction,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  InlineNotice,
  ProgressBar,
  SegmentedControl,
  ToggleSwitch,
  useScrollingHeader,
} from '../../components/ui'
import {
  AdaptiveListDetail,
  useAdaptiveContentInsets,
  useAdaptiveLayout,
} from '../../components/ui/Adaptive'
import { PlanAmount, PlanLine } from '../../components/ui/PlanSummary'
import { ConnectedSurface } from '../../components/ui/TabSurface'
import { generateDebtSchedule, hasOverdueDebtInstallment } from '../../domain/amortization'
import {
  activeCardPlans,
  computePlanInstallmentStep,
  planLastDueDateISO,
  planMonthlyRate,
} from '../../domain/cardBilling'
import { debtGroupPayments } from '../../domain/debtGroup'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { findOpenDebtPayment, ledgerPrimaryPocketId } from '../../domain/ledger'
import { OPERATING_POCKET_ID, pocketName } from '../../domain/pockets'
import { hapticNotification } from '../../native/haptics'
import type {
  DebtsStackParamList,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import {
  useExperience,
  useFinancialActions,
  useFinancialState,
  useTodayISO,
} from '../../state/financialSelectors'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../theme/tokens'
import { DebtStatementSyncPanel } from './DebtStatementSyncPanel'
import { InstallmentChart, type InstallmentChartSelection } from './InstallmentChart'

export interface DeudaDetalleScreenProps {
  navigation?: StackNavigationProp<DebtsStackParamList, 'DeudaDetalle'>
  route?: ScreenRouteProp<DebtsStackParamList, 'DeudaDetalle'>
}

const INITIAL_SCHEDULE_LIMIT = 60

type ScheduleRow = ReturnType<typeof generateDebtSchedule>['rows'][number]

const DetailCard = memo(PlanAmount)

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

const EXIT_MOUNT_GRACE_MS = 30

/**
 * Exit-mount per motion.md ("la superficie sobrevive a su salida"), with
 * PopupMenu as the reference: the children stay mounted while they fade
 * out and unmount only after surfaceExit + grace, so a surface never
 * disappears in the same render that replaces it. Reopening during the exit
 * cancels the timer and animates back from the current state. Re-entry fades
 * and lifts like EnteringView; animateFirstMount=false keeps the initial
 * mount silent (the shared-element flight already covers entry).
 */
function ExitMountView({
  visible,
  animateFirstMount = true,
  children,
}: {
  visible: boolean
  animateFirstMount?: boolean
  children: ReactNode
}) {
  const { motion } = useTheme()
  const [mounted, setMounted] = useState(visible)
  const surfaceRef = useRef<ViewRef | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const enteredRef = useRef(false)

  useEffect(() => {
    if (!visible) return
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    setMounted(true)
  }, [visible])

  useEffect(
    () => () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
    },
    [],
  )

  useLayoutEffect(() => {
    if (!mounted) return
    const view = surfaceRef.current
    if (!view) return
    if (visible) {
      if (enteredRef.current || animateFirstMount) {
        view.opacity = 0
        view.setTranslation(0, 6, 0)
        view
          .animate(motion.surfaceEnter, motion.curve, () => {
            view.opacity = 1
            view.setTranslation(0, 0, 0)
          })
          .startAnimation()
      }
      enteredRef.current = true
      return
    }
    view
      .animate(motion.surfaceExit, motion.curve, () => {
        view.opacity = 0
        view.setTranslation(0, 6, 0)
      })
      .startAnimation()
    closeTimerRef.current = setTimeout(
      () => {
        closeTimerRef.current = null
        setMounted(false)
      },
      motion.surfaceExit * 1000 + EXIT_MOUNT_GRACE_MS,
    )
  }, [animateFirstMount, mounted, motion.curve, motion.surfaceEnter, motion.surfaceExit, visible])

  if (!mounted) return null
  return <View ref={surfaceRef}>{children}</View>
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
  const stack = navigation.getState()
  const origin = stack.routes[stack.routes.findIndex((item) => item.key === route.key) - 1]
  return (
    <DebtDetail
      key={debtId}
      navigation={navigation}
      debtId={debtId}
      fromCollection={origin?.name === 'DeudasHome'}
    />
  )
}

function DebtDetail({
  navigation,
  debtId,
  fromCollection,
}: {
  fromCollection: boolean
  navigation: StackNavigationProp<DebtsStackParamList, 'DeudaDetalle'>
  debtId: string
}) {
  const layout = useAdaptiveLayout()
  const contentInsets = useAdaptiveContentInsets()
  const state = useFinancialState()
  const simple = useExperience() === 'simple'
  const [optionsOpen, setOptionsOpen] = useState(false)
  const showOptions = !simple || optionsOpen
  const {
    deleteDebt,
    payDebtInstallment,
    undoDebtInstallment,
    reverseCardPurchase,
    setDebtStatementOverride,
    syncDebtStatement,
  } = useFinancialActions()
  const { colors, spacing, radii, typography, fonts } = useTheme()
  const insets = useSafeAreaInsets()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const [confirmation, setConfirmation] = useState<'pay' | 'undo' | 'delete' | null>(null)
  const [operationMessage, setOperationMessage] = useState<string | null>(null)
  const [operationError, setOperationError] = useState<string | null>(null)
  const [alreadyIncluded, setAlreadyIncluded] = useState(false)
  const [payMode, setPayMode] = useState<'scheduled' | 'full' | 'custom'>('scheduled')
  const [customPayAmount, setCustomPayAmount] = useState(0)
  const [editingStatement, setEditingStatement] = useState(false)
  const [statementAmount, setStatementAmount] = useState(0)
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [syncOpen, setSyncOpen] = useState(false)
  const [syncMessage, setSyncMessage] = useState<string | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [tableOpen, setTableOpen] = useState(false)
  // Elevated so the chart exploration (index, simulated abono) survives the
  // payment panel open/close instead of resetting on remount.
  const [chartSelection, setChartSelection] = useState<InstallmentChartSelection>({
    index: 0,
    simOpen: false,
    extra: 0,
  })
  const header = useScrollingHeader()
  const contentRef = useRef<ViewRef | null>(null)

  const debt = useMemo(() => state.debts.find((d) => d.id === debtId), [state.debts, debtId])
  useLayoutEffect(() => {
    navigation.setOptions({
      title: debt?.name ?? 'Detalle de la deuda',
      sharedElementId: `debt-${debtId}`,
    })
  }, [navigation, debtId, debt?.name])

  const schedule = useMemo(
    () =>
      debt ? generateDebtSchedule(debt, debt.scheduleStartDateISO ?? state.anchorDateISO) : null,
    [debt, state.anchorDateISO],
  )
  const todayISO = useTodayISO()
  // Registration always happens in the sheet; the ref keeps the callback out
  // of the simulation memo's dependencies.
  const openAbonoSheet = useRef<() => void>(() => {})
  openAbonoSheet.current = () => navigation.navigate('SimularAbonoSheet', { debtId })
  const abono = useMemo(() => {
    if (!debt || !schedule || debt.balance <= 0) return undefined
    // A payment made today must not apply to installments that fell due
    // earlier: same guard the simulation sheet enforces.
    const first = schedule.rows[0]
    if (!first || first.dateISO < todayISO) return undefined
    return {
      debt,
      baseline: schedule,
      onRegister: () => openAbonoSheet.current(),
    }
  }, [debt, schedule, todayISO])
  // "Registrar pago siempre vuelve al próximo vencimiento": the elevated
  // selection survives the panel, so any schedule change starts it over.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the schedule identity is the reset trigger
  useEffect(() => {
    setChartSelection({ index: 0, simOpen: false, extra: 0 })
  }, [schedule])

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
  const openInstallment =
    lastPayment?.remainingInstallment && lastPayment.dueDateISO === nextInstallment?.dateISO
  const groupId = lastPayment?.bankGroupId
  const splitAction = (id?: string) =>
    id ? () => rootNavigation.navigate('RepartoDeudaSheet', { groupId: id }) : undefined
  const transferTotal = groupId
    ? debtGroupPayments(state, groupId).reduce((sum, { payment }) => sum + payment.payment, 0)
    : 0
  const fullPayoffAmount = nextInstallment
    ? nextInstallment.startingBalance + nextInstallment.interest
    : debt.balance
  const hasStatementOverride =
    isCreditCard &&
    nextInstallment !== undefined &&
    debt.currentStatementOverride?.dueDateISO === nextInstallment.dateISO
  const overdueInstallment = hasOverdueDebtInstallment(
    debt,
    debt.scheduleStartDateISO ?? state.anchorDateISO,
    todayISO,
  )

  const resolvedCustomPayAmount =
    isCreditCard && payMode === 'full'
      ? fullPayoffAmount
      : payMode === 'custom'
        ? customPayAmount
        : undefined
  const limit = isCreditCard ? fullPayoffAmount : (nextInstallment?.payment ?? 0)
  const invalidAmount = payMode === 'custom' && (customPayAmount <= 0 || customPayAmount > limit)
  const remaining =
    payMode === 'custom' && !invalidAmount && nextInstallment
      ? Math.max(0, nextInstallment.payment - customPayAmount)
      : 0

  const executePayment = (action: 'pay' | 'undo') => {
    const result =
      action === 'pay'
        ? payDebtInstallment(
            debt.id,
            nextInstallment?.dateISO,
            !alreadyIncluded,
            resolvedCustomPayAmount,
          )
        : undoDebtInstallment(debt.id, lastPayment?.id)
    setConfirmation(null)
    if (!result.ok) {
      hapticNotification('error')
      setOperationMessage(null)
      setOperationError(result.error ?? 'No fue posible completar la operación.')
      return
    }
    hapticNotification('success')
    setOperationError(null)
    setOperationMessage(
      action === 'pay'
        ? remaining
          ? `Abono registrado. Faltan ${formatCOP(remaining)} para completar la cuota.`
          : 'Cuota registrada.'
        : groupId
          ? 'Transferencia deshecha en todas las deudas.'
          : 'Pago de cuota deshecho.',
    )
    if (action === 'pay') {
      setAlreadyIncluded(false)
      setPayMode('scheduled')
      setCustomPayAmount(0)
    }
  }

  const payments = debt.payments?.filter((p) => !p.reversed).reverse() ?? []
  const statementSyncs = [...(debt.statementSyncs ?? [])].reverse()
  const hasHistory =
    payments.length > 0 || reversedExtraPayments.length > 0 || statementSyncs.length > 0
  const account = pocketName(state, OPERATING_POCKET_ID)
  const paymentAccount = (id: string) => {
    const entry = findOpenDebtPayment(state, debt.id, id)
    return pocketName(state, (entry && ledgerPrimaryPocketId(entry)) ?? OPERATING_POCKET_ID)
  }
  const zeroRateHint =
    debt.annualRateEA === 0 && !isSettled
      ? activePlans.some((plan) => planMonthlyRate(plan, debt.annualRateEA) > 0)
        ? 'Solo se incluyen intereses de compras en cuotas'
        : 'Cálculo sin intereses'
      : undefined
  const completed = payments.filter((payment) => !payment.remainingInstallment).length
  const total = schedule.payoffMonths === null ? null : completed + schedule.payoffMonths
  const finalDate = schedule.payoffMonths ? schedule.rows.at(-1)?.dateISO : undefined
  const heroHint =
    paymentOpen && nextInstallment
      ? [
          openInstallment
            ? `Falta para completar cuota · ${formatCOP(nextInstallment.payment)}`
            : overdueInstallment
              ? `Cuota vencida ${formatCOP(nextInstallment.payment)}`
              : `Próxima cuota ${formatCOP(nextInstallment.payment)}`,
          safeFormatSpanishDate(nextInstallment.dateISO),
          hasStatementOverride
            ? 'Según tu extracto'
            : total && !simple
              ? `Cuota ${completed + 1} de ${total}`
              : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : undefined
  const icon = isCreditCard ? 'debts' : /moto/i.test(debt.name) ? 'moto' : 'bank'
  const split = layout.supportsColumns
  const showPicker = fromCollection && layout.supportsTwoPanes
  const top = getFloatingHeaderContentOffset(insets.top, false, layout.headerMode === 'compact')
  const bottom = getFloatingBottomContentOffset(insets.bottom, layout.adaptive)
  const showInterestTotal = !!schedule.payoffMonths
  const terms = (
    <>
      <View layout={{ gap: spacing.md, paddingBottom: spacing.md }}>
        <Text {...typography.titleLg} color={colors.onSurface}>
          {showInterestTotal ? 'Intereses estimados por pagar' : 'Saldo pendiente'}
        </Text>
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: spacing.sm,
            justifyContent: 'space-between',
          }}
        >
          <Text {...typography.headlineMd} font={fonts.tabularBold} color={colors.onSurface}>
            {formatCOP(showInterestTotal ? schedule.totalInterest : debt.balance)}
          </Text>
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            {isSettled
              ? 'Saldada'
              : total
                ? simple
                  ? `${schedule.payoffMonths} ${schedule.payoffMonths === 1 ? 'cuota estimada' : 'cuotas estimadas'} por pagar`
                  : `${completed} de ${total} cuotas`
                : isNegAmort
                  ? 'La deuda no baja'
                  : 'Sin plazo definido'}
          </Text>
        </View>
        {total && completed ? <ProgressBar value={completed / total} /> : null}
        {simple && zeroRateHint ? (
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            {zeroRateHint}
          </Text>
        ) : null}
      </View>
    </>
  )
  const calculation = (
    <>
      {!simple || debt.annualRateEA > 0 ? (
        <PlanLine
          icon="percent"
          title={simple ? 'Interés anual' : 'Interés efectivo anual (E.A.)'}
          value={`${formatRateEA(debt.annualRateEA).replace('.', ',')} %`}
        />
      ) : null}
      <PlanLine icon="wallet" title="Bolsillo" value={account} />
      {finalDate ? (
        <PlanLine
          icon="calendar"
          title="Última cuota estimada"
          value={formatSpanishDate(finalDate, 'monthYear')}
        />
      ) : null}
    </>
  )
  const detail = (
    <View layout={{ flex: 1 }} style={{ background: colors.canvas }}>
      <View ref={contentRef} layout={{ flex: 1 }}>
        <ScrollView
          layout={{ flex: 1, marginTop: split ? top : 0 }}
          contentInsetAdjustmentBehavior="never"
          onScroll={split ? undefined : header.onScroll}
          showsVerticalScrollIndicator={false}
        >
          <ScrollViewContent
            layout={{
              paddingBottom: bottom,
              paddingLeft: split ? spacing.pageMargin : 0,
              paddingRight: (split ? spacing.pageMargin : 0) + contentInsets.right,
            }}
          >
            <View
              layout={{
                paddingTop: split ? spacing.md : top,
                paddingHorizontal: spacing.lg + spacing.xs,
                paddingBottom: spacing.lg + spacing.xs,
                gap: spacing.md,
              }}
              style={{
                background: colors.primaryContainer,
                ...(split ? { cornerRadius: spacing.lg } : {}),
              }}
            >
              <SharedElement id={`debt-${debtId}`}>
                <DetailCard
                  hero
                  icon={icon}
                  label={isSettled ? 'Deuda pagada' : 'Saldo actual'}
                  value={formatCOP(debt.balance)}
                  hint={overdueInstallment ? undefined : heroHint}
                />
              </SharedElement>
              {overdueInstallment && heroHint ? (
                <Text {...typography.bodyMd} color={colors.error} textAlign="center">
                  {heroHint}
                </Text>
              ) : null}
              {nextInstallment ? (
                <ExitMountView visible={!paymentOpen} animateFirstMount={false}>
                  <InstallmentChart
                    rows={schedule.rows}
                    completed={completed}
                    partial={!!openInstallment}
                    statement={hasStatementOverride}
                    overdue={overdueInstallment}
                    abono={abono}
                    selection={chartSelection}
                    onSelectionChange={setChartSelection}
                  />
                </ExitMountView>
              ) : null}
              {nextInstallment || lastPayment ? (
                <Button
                  fullWidth
                  title={
                    paymentOpen
                      ? 'Cerrar opciones de pago'
                      : nextInstallment
                        ? schedule.rows.length > 1 && !openInstallment
                          ? 'Registrar próxima cuota'
                          : 'Registrar pago'
                        : 'Revisar último pago'
                  }
                  leftIcon={
                    !paymentOpen && nextInstallment ? (
                      <Icon
                        name="check"
                        layout={{ width: 20, height: 20 }}
                        style={{ tintColor: colors.onPrimary }}
                      />
                    ) : undefined
                  }
                  onPress={() => {
                    setPaymentOpen(!paymentOpen)
                    setSyncOpen(false)
                    setConfirmation(null)
                  }}
                />
              ) : null}
            </View>
            {split ? <View layout={{ height: spacing.sm }} /> : null}
            <ConnectedSurface detached={split} backdropColor={colors.primaryContainer}>
              {!isCreditCard ? (
                <>
                  <PlanLine
                    icon="timeline"
                    title="Actualizar mi crédito"
                    subtitle="Ajustar saldo y próxima fecha sin registrar un pago"
                    expanded={syncOpen}
                    onPress={() => {
                      setSyncOpen(!syncOpen)
                      setSyncMessage(null)
                      setPaymentOpen(false)
                      setConfirmation(null)
                    }}
                  />
                  {syncOpen ? (
                    <DebtStatementSyncPanel
                      debt={debt}
                      todayISO={todayISO}
                      suggestedDateISO={nextInstallment?.dateISO}
                      sync={syncDebtStatement}
                      onCancel={() => setSyncOpen(false)}
                      onSuccess={() => {
                        setSyncOpen(false)
                        setSyncMessage('Crédito actualizado. No se registró ningún pago.')
                      }}
                    />
                  ) : null}
                  {syncMessage ? (
                    <Text {...typography.bodyMd} color={colors.primary}>
                      {syncMessage}
                    </Text>
                  ) : null}
                </>
              ) : null}
              {confirmation === 'delete' ? (
                <View layout={{ gap: spacing.sm, paddingBottom: spacing.md }}>
                  <Text {...typography.titleMd} color={colors.error}>
                    ¿Eliminar esta deuda?
                  </Text>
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
                      hapticNotification('success')
                      navigation.goBack()
                    }}
                  />
                  <Button
                    title="Cancelar"
                    variant="ghost"
                    fullWidth
                    onPress={() => setConfirmation(null)}
                  />
                </View>
              ) : null}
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
                    La cuota no alcanza para reducir tu deuda después de pagar los intereses.
                  </Text>
                </View>
              ) : null}
              {paymentOpen ? (
                <EnteringView key="payment-panel">
                  <View layout={{ gap: spacing.sm, paddingBottom: spacing.lg }}>
                    {nextInstallment ? (
                      <>
                        {isCreditCard && !openInstallment ? (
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
                                        setOperationError(
                                          res.error ?? 'No se pudo ajustar el extracto.',
                                        )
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
                                    hasStatementOverride
                                      ? 'Cambiar extracto'
                                      : 'Ajustar extracto del mes'
                                  }
                                  variant="tonal"
                                  size="sm"
                                  onPress={() => {
                                    setConfirmation(null)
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
                                      setConfirmation(null)
                                      setDebtStatementOverride(debt.id, undefined)
                                      setOperationMessage(
                                        'Se restauró el cálculo estimado del mes.',
                                      )
                                    }}
                                  />
                                ) : null}
                              </View>
                            )}
                          </View>
                        ) : null}
                        <SegmentedControl<'scheduled' | 'full' | 'custom'>
                          fullWidth
                          variant="inset"
                          options={[
                            {
                              value: 'scheduled',
                              label: openInstallment ? 'Completar cuota' : 'Cuota del mes',
                            },
                            ...(isCreditCard
                              ? [{ value: 'full' as const, label: 'Pago total' }]
                              : []),
                            {
                              value: 'custom',
                              label: isCreditCard ? 'Otro valor' : 'Abonar a cuota',
                            },
                          ]}
                          value={payMode}
                          onChange={(nextMode) => {
                            setPayMode(nextMode)
                            setConfirmation(null)
                            if (isCreditCard && nextMode === 'custom' && customPayAmount <= 0) {
                              setCustomPayAmount(nextInstallment.payment)
                            }
                          }}
                        />

                        {payMode === 'custom' ? (
                          <MoneyInput
                            label="Monto a pagar"
                            error={
                              customPayAmount > limit
                                ? `El máximo es ${formatCOP(limit)}.`
                                : undefined
                            }
                            value={customPayAmount}
                            onChangeValue={(amount) => {
                              setCustomPayAmount(amount)
                              setConfirmation(null)
                            }}
                          />
                        ) : null}
                        {!invalidAmount ? (
                          <Text
                            color={colors.onSurfaceVariant}
                            fontSize={typography.bodySm.fontSize}
                            fontWeight={typography.bodySm.fontWeight}
                            lineHeight={typography.bodySm.lineHeight}
                          >
                            {remaining
                              ? `${alreadyIncluded ? '' : `Desde ${account} · `}Quedarán ${formatCOP(remaining)} de la cuota del ${safeFormatSpanishDate(nextInstallment.dateISO)}.`
                              : alreadyIncluded
                                ? 'Solo se actualizará la deuda.'
                                : `Se descontarán ${formatCOP(resolvedCustomPayAmount ?? nextInstallment.payment)} de ${account}.`}
                          </Text>
                        ) : null}
                        <ToggleSwitch
                          label="Ya desconté este pago de mi bolsillo"
                          value={alreadyIncluded}
                          onValueChange={(value) => {
                            setAlreadyIncluded(value)
                            setConfirmation(null)
                          }}
                        />
                        <Button
                          title={
                            confirmation === 'pay'
                              ? 'Confirmar pago'
                              : remaining
                                ? 'Registrar abono a cuota'
                                : 'Registrar cuota'
                          }
                          disabled={invalidAmount}
                          variant="primary"
                          fullWidth
                          onPress={() => {
                            if (confirmation === 'pay') {
                              // executePayment owns the result cue (success/error);
                              // a confirm cue here would fire twice on Android.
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
                        {isSettled
                          ? 'No hay cuotas pendientes.'
                          : 'Activa la deuda para registrar cuotas.'}
                      </Text>
                    )}
                    {lastPayment ? (
                      <>
                        {groupId ? (
                          <PlanLine
                            icon="debts"
                            title="Ver reparto"
                            subtitle={`${lastPayment.remainingInstallment ? 'Último abono' : 'Último pago'} · ${safeFormatSpanishDate(lastPayment.paidDateISO)}`}
                            value={formatCOP(lastPayment.payment)}
                            onPress={splitAction(groupId)}
                          />
                        ) : (
                          <Text
                            color={colors.onSurfaceVariant}
                            fontSize={typography.bodySm.fontSize}
                            fontWeight={typography.bodySm.fontWeight}
                            lineHeight={typography.bodySm.lineHeight}
                          >
                            {`${lastPayment.remainingInstallment ? 'Último abono' : 'Último pago'} · ${formatCOP(lastPayment.payment)} · ${safeFormatSpanishDate(lastPayment.paidDateISO)}`}
                          </Text>
                        )}
                        <Button
                          title={
                            confirmation === 'undo'
                              ? 'Confirmar deshacer pago'
                              : groupId
                                ? 'Deshacer transferencia'
                                : 'Deshacer último pago'
                          }
                          variant="secondary"
                          fullWidth
                          onPress={() => {
                            if (confirmation === 'undo') {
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
                            {groupId
                              ? `Se deshará la transferencia completa de ${formatCOP(transferTotal)}. ${lastPayment.cashDebited ? `El dinero volverá a ${paymentAccount(lastPayment.id)}.` : 'El saldo de tus cuentas no cambiará.'}`
                              : lastPayment.cashDebited
                                ? `Se restaurará la deuda y se devolverá el monto a ${paymentAccount(lastPayment.id)}.`
                                : 'Se restaurará la deuda sin cambiar el saldo de tu cuenta.'}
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
                    {operationError ? <InlineNotice tone="error" message={operationError} /> : null}
                    {operationMessage ? (
                      <InlineNotice tone="success" message={operationMessage} />
                    ) : null}
                  </View>
                </EnteringView>
              ) : null}
              {!paymentOpen && operationError ? (
                <InlineNotice tone="error" message={operationError} />
              ) : null}
              {split ? null : (
                <>
                  {terms}
                  <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                </>
              )}
              {hasHistory ? (
                <PlanLine
                  icon="clock"
                  title={
                    statementSyncs.length
                      ? 'Historial de pagos y actualizaciones'
                      : 'Historial de pagos'
                  }
                  expanded={historyOpen}
                  onPress={() => setHistoryOpen(!historyOpen)}
                />
              ) : null}
              {hasHistory && historyOpen ? (
                <EnteringView key="payment-history">
                  <View layout={{ gap: spacing.sm }}>
                    {statementSyncs.map((sync) => (
                      <PlanLine
                        key={sync.id}
                        icon="timeline"
                        title={`Crédito actualizado · ${safeFormatSpanishDate(sync.dateISO)}`}
                        subtitle={`Saldo ${formatCOP(sync.previousBalance)} → ${formatCOP(sync.balance)} · Próxima cuota ${safeFormatSpanishDate(sync.nextPaymentDateISO)} · Sin pago`}
                      />
                    ))}
                    {payments.map((payment) => (
                      <PlanLine
                        key={payment.id}
                        title={`${payment.remainingInstallment ? 'Abono · ' : ''}${safeFormatSpanishDate(payment.paidDateISO)}`}
                        subtitle={
                          payment.bankGroupId
                            ? 'Ver reparto'
                            : payment.cashDebited
                              ? paymentAccount(payment.id)
                              : 'Incluido en el saldo'
                        }
                        onPress={splitAction(payment.bankGroupId)}
                        value={formatCOP(payment.payment)}
                        icon="checkCircle"
                      />
                    ))}
                    {reversedExtraPayments.length ? (
                      <View layout={{ gap: spacing.sm, paddingBottom: spacing.lg }}>
                        <Text {...typography.titleLg} color={colors.onSurface}>
                          Abonos extra
                        </Text>
                        <Card variant="surface" padding={0}>
                          {reversedExtraPayments.map((ep, idx) => (
                            <View key={ep.id}>
                              {idx > 0 ? (
                                <View
                                  layout={{ height: 1 }}
                                  style={{ background: colors.outlineVariant }}
                                />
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
                                      ? 'Incluido en el saldo'
                                      : `Descontado de ${account}`}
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
                      </View>
                    ) : null}
                  </View>
                </EnteringView>
              ) : null}
              {isCreditCard && activePlans.length > 0 ? (
                <View layout={{ gap: spacing.sm, paddingBottom: spacing.lg }}>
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
                                      setOperationError(
                                        res.error ?? 'No se pudo revertir la compra.',
                                      )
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

              {simple ? (
                <PlanLine
                  icon="timeline"
                  title="Cálculo y más opciones"
                  expanded={optionsOpen}
                  onPress={() => {
                    setOptionsOpen(!optionsOpen)
                    if (confirmation === 'delete') setConfirmation(null)
                  }}
                />
              ) : null}
              {showOptions ? (
                <>
                  {calculation}
                  {schedule.rows.length > 0 ? (
                    <PlanLine
                      icon="timeline"
                      title={simple ? 'Cuotas previstas' : 'Tabla de amortización'}
                      expanded={tableOpen}
                      onPress={() => setTableOpen(!tableOpen)}
                    />
                  ) : null}
                  {tableOpen && schedule.rows.length > 0 ? (
                    <View layout={{ gap: spacing.sm }}>
                      <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                        {[
                          isCreditCard ? `Corte el día ${debt.cutoffDay}` : '',
                          `Pago el día ${debt.paymentDay}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                      <AmortizationTable key={debtId} rows={schedule.rows} />
                    </View>
                  ) : null}
                </>
              ) : null}
            </ConnectedSurface>
          </ScrollViewContent>
        </ScrollView>
      </View>
      <FloatingHeader
        scroll={header}
        title={debt.name}
        blurSourceRef={contentRef}
        showSidebarButton={false}
        leftContent={<FloatingBackButton label="Volver" onPress={() => navigation.goBack()} />}
        actions={{
          menuAccessibilityLabel: 'Opciones de la deuda',
          items: [
            {
              id: 'edit',
              label: 'Editar deuda',
              icon: 'edit',
              onPress: () => rootNavigation.navigate('DeudaFormSheet', { debtId: debt.id }),
            },
            ...(!isSettled
              ? [
                  {
                    id: 'simulate',
                    label: 'Simular abono extra',
                    icon: 'compare' as const,
                    onPress: () => navigation.navigate('SimularAbonoSheet', { debtId: debt.id }),
                  },
                ]
              : []),
            {
              id: 'delete',
              label: 'Eliminar deuda',
              icon: 'trash',
              destructive: true,
              onPress: () => {
                hapticNotification('warning')
                setConfirmation('delete')
              },
            },
          ] satisfies FloatingHeaderAction[],
        }}
      />
    </View>
  )
  return (
    <AdaptiveListDetail
      focusDetail
      enabled={split}
      detail={detail}
      list={
        <ScrollView
          layout={{ flex: 1, marginTop: insets.top }}
          contentInsetAdjustmentBehavior="never"
          showsVerticalScrollIndicator={false}
          style={{ background: colors.canvas }}
        >
          <ScrollViewContent
            layout={{
              paddingTop: layout.headerMode === 'compact' ? spacing.md : spacing.lg,
              paddingBottom: bottom,
              paddingHorizontal: spacing.pageMargin,
            }}
          >
            {showPicker ? (
              <>
                <Text
                  {...typography.titleLg}
                  color={colors.onSurface}
                  layout={{ paddingBottom: spacing.md }}
                >
                  Deudas
                </Text>
                {state.debts.map((item) => (
                  <View
                    key={item.id}
                    style={{
                      background: item.id === debtId ? colors.primaryContainer : colors.surface,
                      cornerRadius: spacing.md,
                    }}
                    layout={{ paddingHorizontal: spacing.sm }}
                  >
                    <PlanLine
                      title={item.name}
                      icon={item.kind === 'credit_card' ? 'debts' : 'bank'}
                      subtitle={item.id === debtId ? 'Seleccionada' : formatCOP(item.balance)}
                      onPress={() => navigation.setParams({ debtId: item.id })}
                    />
                  </View>
                ))}
                <View
                  layout={{ height: 1, marginVertical: spacing.lg }}
                  style={{ background: colors.outlineVariant }}
                />
              </>
            ) : null}
            {terms}
          </ScrollViewContent>
        </ScrollView>
      }
    />
  )
}

const AmortizationTable = memo(function AmortizationTable({ rows }: { rows: ScheduleRow[] }) {
  const { colors, spacing, typography, fonts } = useTheme()
  const [showAllRows, setShowAllRows] = useState(false)
  const visible = showAllRows ? rows : rows.slice(0, INITIAL_SCHEDULE_LIMIT)
  return (
    <>
      <View layout={{ paddingBottom: spacing.sm }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.titleLg.fontSize}
          lineHeight={typography.titleLg.lineHeight}
          fontWeight={typography.titleLg.fontWeight}
        >
          Amortización mensual
        </Text>
      </View>
      {rows.length === 0 ? (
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
        <Card padding={0}>
          {visible.map((row, index) => (
            <View key={row.monthIndex}>
              {index > 0 ? (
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
                    flexWrap: 'wrap',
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
                    flexWrap: 'wrap',
                    gap: spacing.xs,
                  }}
                >
                  <Text
                    color={colors.primary}
                    font={fonts.tabularRegular}
                    fontSize={typography.labelSm.fontSize}
                    lineHeight={typography.labelSm.lineHeight}
                  >
                    {`Cap.: ${formatCOP(row.principal)}`}
                  </Text>
                  <Text
                    color={row.principal <= 0 ? colors.error : colors.onSurfaceVariant}
                    font={fonts.tabularRegular}
                    fontSize={typography.labelSm.fontSize}
                    lineHeight={typography.labelSm.lineHeight}
                  >
                    {`Int.: ${formatCOP(row.interest)}`}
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
      )}
      {visible.length < rows.length ? (
        <View layout={{ paddingTop: spacing.sm }}>
          <Button
            title={`Ver todas las cuotas (${rows.length})`}
            variant="subtle"
            fullWidth
            onPress={() => setShowAllRows(true)}
          />
        </View>
      ) : null}
    </>
  )
})
