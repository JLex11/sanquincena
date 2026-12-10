import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useCallback, useLayoutEffect, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  AdvancedOptions,
  Button,
  Card,
  EmptyStateCard,
  isValidISODateInput,
  SheetFormLayout,
  SheetHeader,
  ToggleSwitch,
} from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { pocketName } from '../../domain/pockets'
import { ruleOccurrenceEventFor } from '../../domain/ruleOccurrence'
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
import { BackToMovement, MovementCalendar, MovementDateField } from '../movements/MovementPickers'

export interface PagoParcialSheetProps {
  navigation?: StackNavigationProp<TimelineStackParamList, 'PagoParcialSheet'>
  route?: ScreenRouteProp<TimelineStackParamList, 'PagoParcialSheet'>
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  const { colors, spacing, typography, fonts } = useTheme()

  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: spacing.xs,
        gap: spacing.md,
      }}
    >
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodyMd.fontSize}
        lineHeight={typography.bodyMd.lineHeight}
        fontWeight={typography.bodyMd.fontWeight}
      >
        {label}
      </Text>
      <Text
        color={colors.onSurface}
        font={fonts.tabularBold}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        fontWeight={typography.titleMd.fontWeight}
        textAlign="end"
        layout={{ flexShrink: 1 }}
      >
        {value}
      </Text>
    </View>
  )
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

  const expectedAbs = Math.abs(event?.expectedAmount ?? event?.amount ?? 0)
  const receivedAbs = Math.abs(event?.paidAmount ?? 0)
  const remainingAbs = Math.abs(
    event?.remainingAmount ??
      (event?.expectedAmount ?? event?.amount ?? 0) - (event?.paidAmount ?? 0),
  )

  const [amount, setAmount] = useState<number>(() => remainingAbs)
  const [dateText, setDateText] = useState<string>(() => todayISO)
  const [remainingDateText, setRemainingDateText] = useState<string>(
    () => snapshot?.remainingExpectedDateISO ?? '',
  )
  const [alreadyIncluded, setAlreadyIncluded] = useState(false)
  const [closeWithAmount, setCloseWithAmount] = useState(false)

  const [amountError, setAmountError] = useState<string | undefined>()
  const [dateError, setDateError] = useState<string | undefined>()
  const [remainingDateError, setRemainingDateError] = useState<string | undefined>()
  const [operationError, setOperationError] = useState<string | undefined>()
  const [context, setContext] = useState<'form' | 'calendar'>('form')
  const [calendarTarget, setCalendarTarget] = useState<CalendarTarget>('effective')
  const [advancedOpen, setAdvancedOpen] = useState(Boolean(snapshot?.remainingExpectedDateISO))
  const [, setCalendarRevision] = useState(0)

  const handleClose = useCallback(() => {
    navigation.goBack()
  }, [navigation])

  useLayoutEffect(() => {
    navigation.setOptions({
      onAndroidBackPress: context === 'form' ? undefined : () => setContext('form'),
    })
    return () => navigation.setOptions({ onAndroidBackPress: undefined })
  }, [context, navigation])

  const handleAmountChanged = useCallback((nextAmount: number) => {
    setAmount(nextAmount)
    setAmountError(undefined)
  }, [])

  const openCalendar = useCallback((target: CalendarTarget) => {
    setCalendarTarget(target)
    setAdvancedOpen(true)
    setContext('calendar')
  }, [])

  const handleSave = useCallback(() => {
    if (isComplete) return

    const trimmedDate = dateText.trim()
    const trimmedRemaining = remainingDateText.trim()

    if (!Number.isFinite(amount) || amount <= 0) {
      setAmountError('Ingresa un monto mayor a $0.')
      return
    }

    if (!isValidISODateInput(trimmedDate)) {
      setDateError('Usa una fecha válida en formato AAAA-MM-DD.')
      return
    }

    if (trimmedRemaining.length > 0 && !isValidISODateInput(trimmedRemaining)) {
      setRemainingDateError('Usa una fecha válida en formato AAAA-MM-DD.')
      return
    }

    const result = registerOccurrencePartialPayment(occurrenceKey, {
      amount: Math.round(amount),
      dateISO: trimmedDate,
      affectBalance: !alreadyIncluded,
      ...(trimmedRemaining.length > 0
        ? { remainingDateISO: trimmedRemaining }
        : snapshot?.remainingExpectedDateISO !== undefined
          ? { remainingDateISO: null }
          : {}),
      closeWithAmount,
    })
    if (!result.ok) {
      setOperationError(result.error ?? 'No se pudo registrar el pago parcial.')
      return
    }
    navigation.goBack()
  }, [
    isComplete,
    amount,
    dateText,
    remainingDateText,
    alreadyIncluded,
    closeWithAmount,
    occurrenceKey,
    registerOccurrencePartialPayment,
    navigation,
    snapshot?.remainingExpectedDateISO,
  ])

  if (!event) {
    return (
      <View layout={{ flex: 1 }} style={{ background: colors.background }}>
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
            description="Esta ocurrencia ya no está presente en la proyección actual."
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
      subtitle={context === 'calendar' ? undefined : 'Registra un pago parcial de este movimiento.'}
      onClose={() => (context === 'calendar' ? setContext('form') : handleClose())}
      rightAction={
        context === 'calendar' ? (
          <BackToMovement label="Volver al pago parcial" onPress={() => setContext('form')} />
        ) : undefined
      }
      footer={
        context === 'calendar' ? undefined : (
          <View layout={{ gap: spacing.xs }}>
            {operationError ? (
              <Text
                color={colors.error}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                {operationError}
              </Text>
            ) : null}
            <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
              <Button
                title="Cancelar"
                variant="secondary"
                layout={{ flex: 1 }}
                onPress={handleClose}
              />
              <Button
                title="Registrar pago"
                variant="primary"
                layout={{ flex: 1 }}
                disabled={isComplete}
                onPress={handleSave}
              />
            </View>
          </View>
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
          <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.xs }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleLg.fontSize}
              lineHeight={typography.titleLg.lineHeight}
              fontWeight={typography.titleLg.fontWeight}
            >
              {event.title}
            </Text>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
            >
              {formatSpanishDate(event.scheduledDateISO, 'medium')}
            </Text>
            <SummaryRow label="Programado" value={formatCOP(expectedAbs)} />
            <SummaryRow label="Ya recibido" value={formatCOP(receivedAbs)} />
            <SummaryRow label="Falta" value={formatCOP(remainingAbs)} />
          </Card>

          {isComplete ? (
            <Card variant="warning" padding={spacing.md}>
              <Text
                color={colors.onWarningContainer}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                Esta ocurrencia ya está pagada por completo: no puedes registrar más pagos
                parciales.
              </Text>
            </Card>
          ) : null}

          <MoneyInput
            value={amount}
            onChangeValue={handleAmountChanged}
            label="Monto de este pago"
            dimmed={isComplete}
            error={amountError}
          />

          <MovementDateField
            label="Fecha de este pago"
            value={dateText}
            dimmed={isComplete}
            error={dateError}
            actions={[]}
            open={false}
            onToggle={() => {}}
            onCalendar={() => openCalendar('effective')}
          />

          <ToggleSwitch
            value={alreadyIncluded}
            onValueChange={setAlreadyIncluded}
            disabled={isComplete}
            label="Ya incluido en mi saldo"
            accessibilityLabel="Ya incluido en mi saldo"
          />
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            {alreadyIncluded
              ? 'Solo se registrará en el historial: el saldo no cambia.'
              : event.kind === 'income'
                ? `Se sumará a «${pocketName(state, event.pocketId)}» al confirmar.`
                : `Se descontará de «${pocketName(state, event.pocketId)}» al confirmar.`}
          </Text>

          <AdvancedOptions
            defaultOpen={advancedOpen}
            openWhen={Boolean(remainingDateError)}
            onExpandedChange={(isOpen) => {
              setAdvancedOpen(isOpen)
              setCalendarRevision((revision) => revision + 1)
            }}
          >
            <MovementDateField
              label="Fecha esperada del resto"
              value={remainingDateText}
              placeholder="Sin fecha definida"
              hint="Opcional. Con «Limpiar fecha esperada» se quita la fecha, si ya había una."
              dimmed={isComplete}
              error={remainingDateError}
              actions={[]}
              open={false}
              onToggle={() => {}}
              onCalendar={() => openCalendar('remaining')}
            />

            {remainingDateText.trim().length > 0 ? (
              <Button
                title="Limpiar fecha esperada"
                variant="subtle"
                size="sm"
                disabled={isComplete}
                onPress={() => {
                  setRemainingDateText('')
                  setRemainingDateError(undefined)
                }}
              />
            ) : null}
          </AdvancedOptions>

          <ToggleSwitch
            value={closeWithAmount}
            onValueChange={setCloseWithAmount}
            disabled={isComplete}
            label="Cerrar la ocurrencia con este monto como total"
            accessibilityLabel="Cerrar la ocurrencia con este monto como total"
          />
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            Úsalo cuando el total recibido debe quedar distinto al monto programado.
          </Text>
        </>
      )}
    </SheetFormLayout>
  )
}
