import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useCallback, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { MoneyInput } from '../../components/MoneyInput'
import {
  AdvancedOptions,
  Button,
  Card,
  EmptyStateCard,
  isValidISODateInput,
  SheetBackButton,
  SheetFormLayout,
  SheetHeader,
  ToggleSwitch,
} from '../../components/ui'
import { movementIcon } from '../../components/ui/TabSurface'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { pocketName } from '../../domain/pockets'
import { ruleOccurrenceEventFor } from '../../domain/ruleOccurrence'
import { vehiclePaymentSource } from '../../domain/vehicleGoalActions'
import { hapticNotification } from '../../native/haptics'
import type {
  ScreenRouteProp,
  StackNavigationProp,
  TimelineStackParamList,
} from '../../navigation/types'
import {
  useFinancialActions,
  useFinancialState,
  useProjection,
  useTodayISO,
} from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { MovementCalendar, MovementDateField } from '../movements/MovementPickers'
import { DetailRow, MovementAmount, MovementRow } from '../movements/MovementPresentation'
import { useSheetBack, useSheetDraft } from '../useSheetDraft'
import { VehiclePaymentSource } from '../vehicle/VehiclePaymentSource'
import { PaymentPocket, paymentPocket } from './PaymentPocket'

export interface PagoParcialSheetProps {
  navigation?: StackNavigationProp<TimelineStackParamList, 'PagoParcialSheet'>
  route?: ScreenRouteProp<TimelineStackParamList, 'PagoParcialSheet'>
}

type CalendarTarget = 'effective' | 'remaining'

export function PagoParcialSheet({
  navigation: propNavigation,
  route: propRoute,
}: PagoParcialSheetProps) {
  const hookNavigation =
    useNavigation<StackNavigationProp<TimelineStackParamList, 'PagoParcialSheet'>>()
  const hookRoute = useRoute<ScreenRouteProp<TimelineStackParamList, 'PagoParcialSheet'>>()
  const navigation = propNavigation ?? hookNavigation
  const route = propRoute ?? hookRoute

  const { occurrenceKey } = route.params

  const { colors, spacing, typography } = useTheme()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const yearProjection = useProjection('year')
  const projection = useProjection()
  const { registerOccurrencePartialPayment } = useFinancialActions()

  const event =
    yearProjection.timelineEvents.find(
      (item) => item.key === occurrenceKey && item.source === 'rule',
    ) ??
    projection.timelineEvents.find(
      (item) => item.key === occurrenceKey && item.source === 'rule',
    ) ??
    ruleOccurrenceEventFor(state, occurrenceKey)

  const snapshot = state.paidOccurrenceSnapshots?.[occurrenceKey]
  const isComplete = state.paidOccurrenceKeys[occurrenceKey] === true

  const expectedAbs = Math.abs(
    snapshot?.expectedAmount ?? event?.expectedAmount ?? event?.amount ?? 0,
  )
  const receivedAbs = Math.abs(event?.paidAmount ?? snapshot?.amount ?? 0)
  const remainingAbs = Math.abs(event?.remainingAmount ?? expectedAbs - receivedAbs)

  const [amount, setAmount] = useState<number>(() => remainingAbs)
  const [dateText, setDateText] = useState<string>(() => todayISO)
  const [remainingDateText, setRemainingDateText] = useState<string>(
    () => snapshot?.remainingExpectedDateISO ?? '',
  )
  const [alreadyIncluded, setAlreadyIncluded] = useState(false)
  const [operating, setOperating] = useState(false)
  const source = alreadyIncluded
    ? undefined
    : vehiclePaymentSource(state, occurrenceKey, Math.round(amount), operating)
  const [closeWithAmount, setCloseWithAmount] = useState(false)
  const [selectedId, setSelectedId] = useState<string>()
  const payment =
    !alreadyIncluded && event?.kind === 'expense'
      ? paymentPocket(
          state,
          amount - (source?.topUp ?? 0),
          event.pocketId,
          selectedId,
          source?.pocketId ?? snapshot?.pocketId,
        )
      : undefined

  const [amountError, setAmountError] = useState<string | undefined>()
  const [dateError, setDateError] = useState<string | undefined>()
  const [remainingDateError, setRemainingDateError] = useState<string | undefined>()
  const [operationError, setOperationError] = useState<string | undefined>()
  const [context, setContext] = useState<'form' | 'calendar'>('form')
  const [calendarTarget, setCalendarTarget] = useState<CalendarTarget>('effective')
  const [advancedOpen, setAdvancedOpen] = useState(Boolean(snapshot?.remainingExpectedDateISO))
  const [, setCalendarRevision] = useState(0)

  const returnToForm = useCallback(() => setContext('form'), [])
  const calendarBack = context === 'calendar' ? returnToForm : undefined
  const handleClose = useSheetBack(navigation, calendarBack, calendarBack)
  const [recovered, setRecovered] = useState(false)
  const { recovery, clearDraft } = useSheetDraft(
    `partial-payment:${occurrenceKey}:${remainingAbs}`,
    {
      amount,
      dateText,
      remainingDateText,
      alreadyIncluded,
      operating,
      closeWithAmount,
      selectedId,
    },
    (saved) => {
      setAmount(saved.amount)
      setDateText(saved.dateText)
      setRemainingDateText(saved.remainingDateText)
      setAlreadyIncluded(saved.alreadyIncluded)
      setOperating(saved.operating)
      setSelectedId(saved.selectedId)
      setCloseWithAmount(saved.closeWithAmount)
      setAdvancedOpen(Boolean(saved.remainingDateText || saved.closeWithAmount))
      setRecovered(true)
      setAmountError(undefined)
      setDateError(undefined)
      setRemainingDateError(undefined)
      setOperationError(undefined)
    },
  )

  const handleAmountChanged = useCallback((nextAmount: number) => {
    setAmount(nextAmount)
    setAmountError(undefined)
    setOperationError(undefined)
  }, [])

  const openCalendar = useCallback((target: CalendarTarget) => {
    setCalendarTarget(target)
    if (target === 'remaining') setAdvancedOpen(true)
    setContext('calendar')
  }, [])

  const submittingRef = useRef(false)
  const handleSave = useCallback(() => {
    if (submittingRef.current || isComplete) return

    const trimmedDate = dateText.trim()
    const trimmedRemaining = remainingDateText.trim()

    const invalidAmount =
      !Number.isFinite(amount) || amount <= 0
        ? 'Ingresa un monto mayor a $0.'
        : !closeWithAmount && amount > remainingAbs
          ? `El pago supera lo que falta (${formatCOP(remainingAbs)}).`
          : undefined
    const invalidDate = !isValidISODateInput(trimmedDate)
    const invalidRemaining = trimmedRemaining.length > 0 && !isValidISODateInput(trimmedRemaining)
    setAmountError(invalidAmount)
    setDateError(invalidDate ? 'Elige una fecha válida.' : undefined)
    setRemainingDateError(invalidRemaining ? 'Elige una fecha válida.' : undefined)
    if (invalidAmount || invalidDate || invalidRemaining) {
      hapticNotification('warning')
      return
    }

    submittingRef.current = true
    const result = registerOccurrencePartialPayment(
      occurrenceKey,
      {
        amount: Math.round(amount),
        dateISO: trimmedDate,
        affectBalance: !alreadyIncluded,
        ...(payment?.paymentPocketId ? { paymentPocketId: payment.paymentPocketId } : {}),
        ...(trimmedRemaining.length > 0
          ? { remainingDateISO: trimmedRemaining }
          : snapshot?.remainingExpectedDateISO !== undefined
            ? { remainingDateISO: null }
            : {}),
        closeWithAmount,
      },
      source,
    )
    if (!result.ok) {
      submittingRef.current = false
      hapticNotification('error')
      setOperationError(result.error ?? 'No se pudo registrar el pago parcial.')
      return
    }
    hapticNotification('success')
    clearDraft()
    navigation.goBack()
  }, [
    clearDraft,
    isComplete,
    remainingAbs,
    amount,
    dateText,
    remainingDateText,
    alreadyIncluded,
    closeWithAmount,
    occurrenceKey,
    registerOccurrencePartialPayment,
    payment?.paymentPocketId,
    source,
    navigation,
    snapshot?.remainingExpectedDateISO,
  ])

  if (!event) {
    return (
      <View layout={{ flex: 1 }} style={{ background: colors.surfaceContainerLowest }}>
        <SheetHeader title="Pago parcial" onClose={handleClose} respectSafeAreaTop={false} />
        <View
          layout={{
            flex: 1,
            paddingHorizontal: spacing.pageMargin,
            paddingTop: spacing.xl,
          }}
        >
          <EmptyStateCard
            title="Movimiento no encontrado"
            description="Este movimiento ya no aparece en tu proyección."
            primaryAction={{ label: 'Cerrar', onPress: handleClose }}
          />
        </View>
      </View>
    )
  }

  const calendarValue = calendarTarget === 'effective' ? dateText : remainingDateText

  return (
    <SheetFormLayout
      title={context === 'calendar' ? 'Elegir fecha' : 'Pago parcial'}
      onClose={handleClose}
      leftAction={
        context === 'calendar' ? (
          <SheetBackButton label="Volver al pago parcial" onPress={() => setContext('form')} />
        ) : undefined
      }
      recovery={!isComplete && context === 'form' && recovery}
      footer={
        context === 'calendar' ? undefined : (
          <Button
            title={payment?.impact?.overdrawn ? 'Dejar en negativo' : 'Registrar pago'}
            fullWidth
            disabled={isComplete || Boolean(payment && !payment.pocket)}
            onPress={handleSave}
            leftIcon={
              <Icon
                name="check"
                resizeMode="contain"
                layout={{ width: 18, height: 18 }}
                style={{ tintColor: colors.onPrimary }}
              />
            }
          />
        )
      }
    >
      {context === 'calendar' ? (
        <MovementCalendar
          value={isValidISODateInput(calendarValue) ? calendarValue : todayISO}
          today={todayISO}
          onMonthChange={() => setCalendarRevision((revision) => revision + 1)}
          onSelect={(date) => {
            if (calendarTarget === 'effective') {
              setDateText(date)
              setDateError(undefined)
            } else {
              setRemainingDateText(date)
              setRemainingDateError(undefined)
            }
            setContext('form')
          }}
        />
      ) : (
        <>
          <MovementAmount
            label={event.kind === 'income' ? 'Quedaría por recibir' : 'Quedaría por pagar'}
            amount={formatCOP(
              closeWithAmount && amount > 0 ? 0 : Math.max(0, remainingAbs - Math.round(amount)),
            )}
            color={colors.primary}
          />
          <View>
            <MovementRow
              title={event.title}
              icon={movementIcon(
                event.title,
                event.category,
                event.kind === 'income' ? 'in' : 'out',
              )}
              amount={formatCOP(expectedAbs)}
              subtitle={[formatSpanishDate(event.scheduledDateISO), event.category]
                .filter(Boolean)
                .join(' · ')}
            />
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <DetailRow
              label={event.kind === 'income' ? 'Ya recibido' : 'Ya pagado'}
              value={formatCOP(receivedAbs)}
              icon="checkCircle"
              tabular
            />
            <DetailRow label="Pendiente" value={formatCOP(remainingAbs)} icon="clock" tabular />
          </View>

          {isComplete ? (
            <Card variant="warning" padding={spacing.md}>
              <Text
                color={colors.onWarningContainer}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                Este movimiento ya está pagado.
              </Text>
            </Card>
          ) : null}

          <View layout={{ gap: spacing.lg }} isUserInteractionEnabled={!isComplete}>
            <MoneyInput
              value={amount}
              onChangeValue={handleAmountChanged}
              label="Monto de este pago *"
              dimmed={isComplete}
              error={amountError ?? operationError}
            />

            <MovementRow
              title="Fecha del pago"
              icon="calendar"
              disabled={isComplete}
              value={
                todayISO === dateText
                  ? 'Hoy'
                  : isValidISODateInput(dateText)
                    ? formatSpanishDate(dateText)
                    : 'Elegir fecha'
              }
              onPress={() => openCalendar('effective')}
            />
            {dateError ? (
              <Text {...typography.bodySm} color={colors.error}>
                {dateError}
              </Text>
            ) : null}
            {payment ? (
              <PaymentPocket
                occurrenceKey={occurrenceKey}
                payment={payment}
                onSelect={(id) => {
                  setSelectedId(id)
                  setOperationError(undefined)
                }}
              />
            ) : !alreadyIncluded && !source ? (
              <MovementRow
                title={event.kind === 'income' ? 'Destino' : 'Origen'}
                icon="wallet"
                value={pocketName(state, snapshot?.pocketId ?? event.pocketId)}
              />
            ) : null}

            <ToggleSwitch
              value={alreadyIncluded}
              onValueChange={setAlreadyIncluded}
              disabled={isComplete}
              label="Ya incluido en mi saldo"
              accessibilityLabel="Ya incluido en mi saldo"
            />
            {source ? (
              <VehiclePaymentSource
                source={source}
                operating={operating}
                onChange={(value) => {
                  setOperating(value)
                  setOperationError(undefined)
                }}
              />
            ) : null}
            {!payment ? (
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                {alreadyIncluded
                  ? 'Solo se registrará en el historial: el saldo no cambia.'
                  : event.kind === 'income'
                    ? `Se sumarán ${formatCOP(amount)} a «${pocketName(state, snapshot?.pocketId ?? event.pocketId)}» al confirmar.`
                    : `Se descontarán ${formatCOP(amount)} de «${pocketName(state, source?.pocketId ?? snapshot?.pocketId ?? event.pocketId)}» al confirmar.`}
              </Text>
            ) : null}

            <AdvancedOptions
              key={recovered ? 'recovered' : 'initial'}
              title="Saldo pendiente"
              defaultOpen={advancedOpen}
              openWhen={Boolean(remainingDateError)}
              onExpandedChange={(isOpen) => {
                setAdvancedOpen(isOpen)
                setCalendarRevision((revision) => revision + 1)
              }}
            >
              <MovementDateField
                label="Fecha del próximo pago"
                value={remainingDateText}
                placeholder="Sin fecha definida"
                dimmed={isComplete}
                error={remainingDateError}
                actions={[]}
                open={false}
                onToggle={() => {}}
                onCalendar={() => openCalendar('remaining')}
              />

              {remainingDateText.trim().length > 0 ? (
                <Button
                  title="Quitar fecha"
                  variant="subtle"
                  size="sm"
                  disabled={isComplete}
                  onPress={() => {
                    setRemainingDateText('')
                    setRemainingDateError(undefined)
                  }}
                />
              ) : null}
              <ToggleSwitch
                value={closeWithAmount}
                onValueChange={(value) => {
                  setCloseWithAmount(value)
                  if (amount > remainingAbs) setAmountError(undefined)
                }}
                disabled={isComplete}
                label="Dar por pagado el total con este monto"
                accessibilityLabel="Dar por pagado el total con este monto"
              />
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                Úsalo si el total {event.kind === 'income' ? 'recibido' : 'pagado'} es distinto al
                monto programado.
              </Text>
            </AdvancedOptions>
          </View>
        </>
      )}
    </SheetFormLayout>
  )
}
