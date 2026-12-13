import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useCallback, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  AdvancedOptions,
  Button,
  Card,
  EmptyStateCard,
  FormChapter,
  isValidISODateInput,
  SheetBackButton,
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
import { MovementCalendar, MovementDateField } from '../movements/MovementPickers'
import { useDraftDismiss } from '../useDraftDismiss'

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

  const returnToForm = useCallback(() => setContext('form'), [])
  const dirty = Boolean(
    rule &&
      !isPaid &&
      (titleText !== (existingException?.overrideTitle ?? rule.title) ||
        amount !== (existingException?.overrideAmount ?? rule.amount) ||
        dateText !== (existingException?.overrideDateISO ?? originalDateISO) ||
        skipped !== Boolean(existingException?.skipped)),
  )
  const { close: handleClose, prompt } = useDraftDismiss(
    navigation,
    dirty,
    context === 'calendar' ? returnToForm : undefined,
  )
  const restoresRule =
    existingException &&
    rule &&
    !skipped &&
    titleText.trim() === rule.title &&
    Math.round(amount) === Math.round(rule.amount) &&
    dateText.trim() === originalDateISO

  const handleAmountChanged = useCallback((nextAmount: number) => {
    setAmount(nextAmount)
    setAmountError(undefined)
  }, [])

  const handleSave = useCallback(() => {
    if (!rule || isPaid) return

    const trimmedTitle = titleText.trim()
    const trimmedDate = dateText.trim()

    if (!skipped && trimmedTitle.length === 0) {
      setTitleError('Escribe el nombre del movimiento.')
      return
    }

    if (!isValidISODateInput(trimmedDate)) {
      setDateError('Elige una fecha válida.')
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
      <View layout={{ flex: 1 }} style={{ background: colors.surfaceContainerLowest }}>
        <SheetHeader
          title="Editar solo esta vez"
          onClose={handleClose}
          respectSafeAreaTop={false}
        />
        <View
          layout={{
            flex: 1,
            paddingHorizontal: spacing.pageMargin,
            paddingTop: spacing.xl,
          }}
        >
          <EmptyStateCard
            title="Movimiento no encontrado"
            description="El movimiento recurrente asociado ya no existe."
            primaryAction={{ label: 'Cerrar', onPress: handleClose }}
          />
        </View>
      </View>
    )
  }

  return (
    <SheetFormLayout
      title={context === 'calendar' ? 'Elegir fecha' : 'Editar solo esta vez'}
      subtitle={
        context === 'calendar'
          ? undefined
          : `${rule.title} · ${formatSpanishDate(originalDateISO, 'short')}`
      }
      onClose={() => (context === 'calendar' ? setContext('form') : handleClose())}
      leftAction={
        context === 'calendar' ? (
          <SheetBackButton label="Volver al movimiento" onPress={() => setContext('form')} />
        ) : undefined
      }
      footerPlacement={prompt ? 'fixed' : 'inline'}
      footer={
        context === 'calendar'
          ? undefined
          : (prompt ?? (
              <View layout={{ gap: spacing.xs }}>
                {restoresRule && !isPaid ? (
                  <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                    Al guardar, volverás a usar los datos originales.
                  </Text>
                ) : null}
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
                    Marca el movimiento como pendiente para poder editarlo.
                  </Text>
                ) : null}
                <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
                  {existingException ? (
                    <Button
                      title="Restaurar original"
                      variant="secondary"
                      layout={{ paddingHorizontal: spacing.sm }}
                      disabled={isPaid}
                      onPress={handleRestoreRule}
                    />
                  ) : (
                    <Button title="Cancelar" variant="secondary" onPress={handleClose} />
                  )}
                  <Button
                    title={skipped ? 'Omitir esta vez' : 'Guardar cambios'}
                    variant="primary"
                    layout={{ flex: 1, paddingHorizontal: spacing.sm }}
                    disabled={isPaid}
                    onPress={handleSave}
                  />
                </View>
              </View>
            ))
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
              Los demás movimientos no cambian.
            </Text>
          </Card>

          <FormChapter title="Movimiento" />
          <Card variant="surface" padding={spacing.md}>
            <ToggleSwitch
              disabled={isPaid}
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
                Este movimiento no afectará tu saldo. Puedes desactivar "Omitir esta vez" para
                editar monto o fecha.
              </Text>
            </Card>
          ) : null}

          <View isUserInteractionEnabled={!skipped && !isPaid} layout={{ gap: spacing.lg }}>
            <MoneyInput
              value={amount}
              onChangeValue={handleAmountChanged}
              label="Monto *"
              dimmed={skipped || isPaid}
              hint={skipped ? 'Desactiva «Omitir esta vez» para editar el monto.' : undefined}
              error={skipped ? undefined : amountError}
            />

            <AdvancedOptions
              title="Fecha y nombre"
              defaultOpen={advancedOpen}
              openWhen={Boolean(dateError || titleError)}
              onExpandedChange={(isOpen) => {
                setAdvancedOpen(isOpen)
                setCalendarRevision((revision) => revision + 1)
              }}
            >
              <MovementDateField
                label="Fecha"
                value={dateText}
                dimmed={skipped || isPaid}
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
                label="Nombre"
                value={titleText}
                placeholder={rule.title}
                dimmed={skipped || isPaid}
                onChangeText={(nextText) => {
                  setTitleText(nextText)
                  if (titleError) setTitleError(undefined)
                }}
                error={skipped ? undefined : titleError}
              />
            </AdvancedOptions>
          </View>
        </>
      )}
    </SheetFormLayout>
  )
}
