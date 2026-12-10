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
  TextField,
  ToggleSwitch,
} from '../../components/ui'
import { formatSpanishDate } from '../../domain/format'
import type { OccurrenceException } from '../../domain/types'
import type {
  ScreenRouteProp,
  StackNavigationProp,
  TimelineStackParamList,
} from '../../navigation/types'
import { useFinancialActions, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { BackToMovement, MovementCalendar, MovementDateField } from '../movements/MovementPickers'

export interface ExcepcionPuntualSheetProps {
  navigation?: StackNavigationProp<TimelineStackParamList, 'ExcepcionPuntualSheet'>
  route?: ScreenRouteProp<TimelineStackParamList, 'ExcepcionPuntualSheet'>
}

export function ExcepcionPuntualSheet({
  navigation: propNavigation,
  route: propRoute,
}: ExcepcionPuntualSheetProps) {
  const hookNavigation =
    useNavigation<StackNavigationProp<TimelineStackParamList, 'ExcepcionPuntualSheet'>>()
  const hookRoute = useRoute<ScreenRouteProp<TimelineStackParamList, 'ExcepcionPuntualSheet'>>()
  const navigation = propNavigation ?? hookNavigation
  const route = propRoute ?? hookRoute

  const { ruleId, originalDateISO } = route.params
  const exceptionKey = `${ruleId}:${originalDateISO}`

  const { colors, spacing, typography } = useTheme()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const { setOccurrenceException, removeOccurrenceException } = useFinancialActions()

  const rule = state.rules.find((r) => r.id === ruleId)
  const existingException = state.exceptions[exceptionKey]
  const isPaid = state.paidOccurrenceKeys[exceptionKey] === true

  const [titleText, setTitleText] = useState<string>(
    () => existingException?.overrideTitle ?? rule?.title ?? '',
  )
  const [amount, setAmount] = useState<number>(
    () => existingException?.overrideAmount ?? rule?.amount ?? 0,
  )
  const [dateText, setDateText] = useState<string>(
    () => existingException?.overrideDateISO ?? originalDateISO,
  )
  const [skipped, setSkipped] = useState<boolean>(() => Boolean(existingException?.skipped))

  const [titleError, setTitleError] = useState<string | undefined>()
  const [amountError, setAmountError] = useState<string | undefined>()
  const [dateError, setDateError] = useState<string | undefined>()
  const [operationError, setOperationError] = useState<string | undefined>()
  const [context, setContext] = useState<'form' | 'calendar'>('form')
  const [advancedOpen, setAdvancedOpen] = useState(
    Boolean(existingException?.overrideDateISO || existingException?.overrideTitle),
  )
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

  const handleSave = useCallback(() => {
    if (!rule || isPaid) return

    const trimmedTitle = titleText.trim()
    const trimmedDate = dateText.trim()

    if (!skipped && trimmedTitle.length === 0) {
      setTitleError('Ingresa una descripción para esta ocurrencia.')
      return
    }

    if (!isValidISODateInput(trimmedDate)) {
      setDateError('Usa una fecha válida en formato AAAA-MM-DD.')
      return
    }

    if (!skipped && (!Number.isFinite(amount) || amount <= 0)) {
      setAmountError('Ingresa un monto mayor a $0.')
      return
    }

    const roundedAmount = Math.round(amount)
    const sameTitle = trimmedTitle.length === 0 || trimmedTitle === rule.title
    const sameAmount = roundedAmount === Math.round(rule.amount)
    const sameDate = trimmedDate === originalDateISO

    if (!skipped && sameTitle && sameAmount && sameDate) {
      const result = removeOccurrenceException(exceptionKey)
      if (!result.ok) {
        setOperationError(result.error)
        return
      }
      navigation.goBack()
      return
    }

    const nextException: OccurrenceException = {
      key: exceptionKey,
      ruleId: rule.id,
      originalDateISO,
      ...(skipped ? { skipped: true } : {}),
      ...(!sameAmount && roundedAmount > 0 ? { overrideAmount: roundedAmount } : {}),
      ...(!sameDate ? { overrideDateISO: trimmedDate } : {}),
      ...(!sameTitle && trimmedTitle.length > 0 ? { overrideTitle: trimmedTitle } : {}),
    }

    const result = setOccurrenceException(nextException)
    if (!result.ok) {
      setOperationError(result.error)
      return
    }
    navigation.goBack()
  }, [
    rule,
    titleText,
    dateText,
    skipped,
    amount,
    originalDateISO,
    exceptionKey,
    removeOccurrenceException,
    setOccurrenceException,
    navigation,
    isPaid,
  ])

  const handleRestoreRule = useCallback(() => {
    if (isPaid) return
    const result = removeOccurrenceException(exceptionKey)
    if (!result.ok) {
      setOperationError(result.error)
      return
    }
    navigation.goBack()
  }, [removeOccurrenceException, exceptionKey, isPaid, navigation])

  if (!rule) {
    return (
      <View layout={{ flex: 1 }} style={{ background: colors.background }}>
        <SheetHeader title="Excepción puntual" onClose={handleClose} respectSafeAreaTop={false} />
        <View
          layout={{
            flex: 1,
            paddingHorizontal: spacing.pageMargin,
            paddingTop: spacing.xl,
          }}
        >
          <EmptyStateCard
            title="Regla no encontrada"
            description="El movimiento recurrente asociado ya no existe."
            primaryAction={{ label: 'Cerrar', onPress: handleClose }}
          />
        </View>
      </View>
    )
  }

  return (
    <SheetFormLayout
      title={context === 'calendar' ? 'Elegir fecha' : 'Excepción puntual'}
      subtitle={
        context === 'calendar'
          ? undefined
          : `${rule.title} · ${formatSpanishDate(originalDateISO, 'short')}`
      }
      onClose={() => (context === 'calendar' ? setContext('form') : handleClose())}
      rightAction={
        context === 'calendar' ? (
          <BackToMovement label="Volver a la excepción" onPress={() => setContext('form')} />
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
            {isPaid ? (
              <Text
                color={colors.error}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                Marca esta ocurrencia como pendiente antes de editarla u omitirla.
              </Text>
            ) : null}
            <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
              {existingException ? (
                <Button
                  title="Restaurar regla"
                  variant="secondary"
                  layout={{ flex: 1 }}
                  disabled={isPaid}
                  onPress={handleRestoreRule}
                />
              ) : (
                <Button
                  title="Cancelar"
                  variant="secondary"
                  layout={{ flex: 1 }}
                  onPress={handleClose}
                />
              )}
              <Button
                title={skipped ? 'Omitir ocurrencia' : 'Guardar excepción'}
                variant="primary"
                layout={{ flex: 1 }}
                disabled={isPaid}
                onPress={handleSave}
              />
            </View>
          </View>
        )
      }
    >
      {context === 'calendar' ? (
        <MovementCalendar
          value={isValidISODateInput(dateText) ? dateText : todayISO}
          today={todayISO}
          onMonthChange={() => setCalendarRevision((revision) => revision + 1)}
          onSelect={(date) => {
            setDateText(date)
            setDateError(undefined)
            setContext('form')
          }}
        />
      ) : (
        <>
          <Card variant="low" padding={spacing.md}>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
            >
              Solo aplica a esta ocurrencia. La regla recurrente mensual o semestral no se
              modificará.
            </Text>
          </Card>

          <Card variant="surface" padding={spacing.md}>
            <ToggleSwitch
              value={skipped}
              onValueChange={(nextSkipped) => {
                setSkipped(nextSkipped)
                if (nextSkipped) {
                  setTitleError(undefined)
                  setAmountError(undefined)
                }
              }}
              label="Omitir esta vez"
            />
          </Card>

          {skipped ? (
            <Card variant="warning" padding={spacing.md}>
              <Text
                color={colors.onWarningContainer}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                Ocurrencia marcada como omitida: no sumará ni restará dinero en tu proyección.
                Puedes desactivar "Omitir esta vez" para editar monto o fecha.
              </Text>
            </Card>
          ) : null}

          <MoneyInput
            value={amount}
            onChangeValue={handleAmountChanged}
            label="Monto para esta ocurrencia"
            dimmed={skipped}
            hint={skipped ? 'Inactivo mientras la ocurrencia esté omitida.' : undefined}
            error={skipped ? undefined : amountError}
          />

          <AdvancedOptions
            defaultOpen={advancedOpen}
            openWhen={Boolean(dateError || titleError)}
            onExpandedChange={(isOpen) => {
              setAdvancedOpen(isOpen)
              setCalendarRevision((revision) => revision + 1)
            }}
          >
            <MovementDateField
              label="Fecha de esta ocurrencia"
              value={dateText}
              dimmed={skipped}
              error={skipped ? undefined : dateError}
              actions={[]}
              open={false}
              onToggle={() => {}}
              onCalendar={() => {
                setAdvancedOpen(true)
                setContext('calendar')
              }}
            />

            <TextField
              label="Nombre para esta ocurrencia"
              value={titleText}
              placeholder={rule.title}
              dimmed={skipped}
              onChangeText={(nextText) => {
                setTitleText(nextText)
                if (titleError) setTitleError(undefined)
              }}
              error={skipped ? undefined : titleError}
            />
          </AdvancedOptions>
        </>
      )}
    </SheetFormLayout>
  )
}
