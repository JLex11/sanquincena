import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useCallback, useMemo, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  AdvancedOptions,
  Button,
  Card,
  EmptyStateCard,
  type FieldQuickAction,
  formatIsoDateBeforeChange,
  isValidISODateInput,
  SheetFormLayout,
  SheetHeader,
  TextField,
  ToggleSwitch,
} from '../../components/ui'
import { addDaysISO, formatSpanishDate } from '../../domain/format'
import type { OccurrenceException } from '../../domain/types'
import type {
  ScreenRouteProp,
  StackNavigationProp,
  TimelineStackParamList,
} from '../../navigation/types'
import { useFinancialActions, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'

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

  const handleClose = useCallback(() => {
    navigation.goBack()
  }, [navigation])

  const handleDateBeforeChange = useCallback(
    (edit: { text: string; proposedText: string }) =>
      formatIsoDateBeforeChange(edit.text, edit.proposedText),
    [],
  )

  const handleAmountChanged = useCallback((nextAmount: number) => {
    setAmount(nextAmount)
    setAmountError(undefined)
  }, [])

  const dateQuickActions: ReadonlyArray<FieldQuickAction> = useMemo(() => {
    const plus7 = addDaysISO(originalDateISO, 7)
    const items: FieldQuickAction[] = [
      {
        label: 'Original',
        active: dateText === originalDateISO,
        onPress: () => {
          setDateText(originalDateISO)
          setDateError(undefined)
        },
      },
    ]
    if (todayISO !== originalDateISO) {
      items.push({
        label: 'Hoy',
        active: dateText === todayISO,
        onPress: () => {
          setDateText(todayISO)
          setDateError(undefined)
        },
      })
    }
    items.push({
      label: '+7 días',
      active: dateText === plus7,
      onPress: () => {
        setDateText(plus7)
        setDateError(undefined)
      },
    })
    return items
  }, [dateText, originalDateISO, todayISO])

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
      title="Excepción puntual"
      subtitle={`${rule.title} · ${formatSpanishDate(originalDateISO, 'short')}`}
      onClose={handleClose}
      footer={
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
      }
    >
      <Card variant="low" padding={spacing.md}>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
        >
          Solo aplica a esta ocurrencia. La regla recurrente mensual o semestral no se modificará.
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
            Ocurrencia marcada como omitida: no sumará ni restará dinero en tu proyección. Puedes
            desactivar "Omitir esta vez" para editar monto o fecha.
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
        defaultOpen={Boolean(
          existingException?.overrideDateISO || existingException?.overrideTitle,
        )}
        openWhen={Boolean(dateError || titleError)}
      >
        <TextField
          label="Fecha de esta ocurrencia"
          value={dateText}
          placeholder="AAAA-MM-DD"
          accessibilityLabel="Fecha de esta ocurrencia, AAAA-MM-DD"
          dimmed={skipped}
          onBeforeTextChange={handleDateBeforeChange}
          onChangeText={(nextText) => {
            setDateText(nextText)
            if (dateError) setDateError(undefined)
          }}
          quickActions={skipped ? undefined : dateQuickActions}
          error={dateError}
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
    </SheetFormLayout>
  )
}
