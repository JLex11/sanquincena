import { ContactPicker } from 'app-contactpicker'
import { Text, type TextInputRef, View } from 'nitro-ui-renderer'
import { useCallback, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import {
  Button,
  EnteringView,
  type FieldQuickAction,
  isValidISODateInput,
  SegmentedControl,
  SheetBackButton,
  SheetFormLayout,
  TextField,
} from '../../components/ui'
import { FormRow } from '../../components/ui/FormRow'
import { addDaysISO, formatCOP } from '../../domain/format'
import { OPERATING_POCKET_ID, pocketName } from '../../domain/pockets'
import { hasSplitCollection, normalizeDebtorKey } from '../../domain/receivable'
import { hapticNotification } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialActions, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useProfileRegistry } from '../../state/ProfileStore'
import { useTheme } from '../../theme/tokens'
import { MovementCalendar, MovementDateField } from '../movements/MovementPickers'
import { useSheetBack, useSheetDraft } from '../useSheetDraft'
import { CollectionChoice } from './CollectionChoice'
import { usePartyActions } from './usePartyActions'

export interface PorCobrarFormSheetProps {
  navigation: StackNavigationProp<RootStackParamList, 'PorCobrarFormSheet'>
  route: ScreenRouteProp<RootStackParamList, 'PorCobrarFormSheet'>
}

interface FormErrors {
  debtor?: string
  amount?: string
  expectedDateISO?: string
}
type Context = 'form' | 'calendar' | 'delete'

export function PorCobrarFormSheet({ navigation, route }: PorCobrarFormSheetProps) {
  const state = useFinancialState()
  const { isBusiness } = useProfileRegistry()
  const account = pocketName(state, OPERATING_POCKET_ID)
  const todayISO = useTodayISO()
  const { upsertReceivable, deleteReceivable } = useFinancialActions()
  const { colors, spacing, typography } = useTheme()
  const existing = state.receivables.find((item) => item.id === route.params?.receivableId)
  const prefill = route.params?.prefill
  const [debtor, setDebtor] = useState(existing?.debtor ?? prefill?.debtor ?? '')
  const [contactPhone, setContactPhone] = useState(existing?.contactPhone ?? '')
  const contactPicker = useMemo(() => {
    try {
      return new ContactPicker()
    } catch {
      return null
    }
  }, [])
  const pickContact = useCallback(async () => {
    if (contactPicker === null) return
    try {
      const picked = await contactPicker.pickContact()
      if (picked === null) return
      setDebtor(picked.displayName)
      setContactPhone(picked.phoneNumber)
      setErrors((previous) => ({ ...previous, debtor: undefined }))
    } catch {
      // Picker unavailable on this build: manual entry still works.
    }
  }, [contactPicker])
  const [title, setTitle] = useState(existing?.title ?? prefill?.title ?? '')
  const [amount, setAmount] = useState(existing?.amount ?? prefill?.amount ?? 0)
  const [date, setDate] = useState(
    existing?.expectedDateISO ?? prefill?.expectedDateISO ?? addDaysISO(todayISO, 15),
  )
  const [deductFromBalance, setDeductFromBalance] = useState(false)
  const [reverseOnDelete, setReverseOnDelete] = useState(true)
  const [errors, setErrors] = useState<FormErrors>({})
  const changeDebtor = (value: string) => {
    if (normalizeDebtorKey(value) !== normalizeDebtorKey(debtor)) setContactPhone('')
    setDebtor(value)
    setErrors((previous) => ({ ...previous, debtor: undefined }))
  }
  const debtorActions = usePartyActions(state, debtor, changeDebtor)
  const debtorRef = useRef<TextInputRef>(null)
  const amountRef = useRef<MoneyInputHandle>(null)
  const [context, setContext] = useState<Context>('form')
  const [dateActionsOpen, setDateActionsOpen] = useState(false)
  const [, setCalendarRevision] = useState(0)

  const returnToForm = useCallback(() => {
    setContext('form')
  }, [])

  const hasPendingDisbursement = Boolean(
    existing && !existing.collected && (existing.disbursementDebit ?? 0) > 0,
  )

  const setSelectedDate = useCallback((value: string) => {
    setDate(value)
    setErrors((previous) => ({ ...previous, expectedDateISO: undefined }))
  }, [])
  const dateActions: ReadonlyArray<FieldQuickAction> = useMemo(
    () => [
      { label: 'Hoy', active: date === todayISO, onPress: () => setSelectedDate(todayISO) },
      {
        label: '+15 días',
        active: date === addDaysISO(todayISO, 15),
        onPress: () => setSelectedDate(addDaysISO(todayISO, 15)),
      },
      {
        label: '+30 días',
        active: date === addDaysISO(todayISO, 30),
        onPress: () => setSelectedDate(addDaysISO(todayISO, 30)),
      },
    ],
    [date, todayISO, setSelectedDate],
  )

  const subviewBack = context === 'form' ? undefined : returnToForm
  const close = useSheetBack(navigation, subviewBack, subviewBack)
  const { recovery, clearDraft } = useSheetDraft(
    `receivable:${route.params?.receivableId ?? 'new'}:${JSON.stringify(prefill)}`,
    { debtor, contactPhone, title, amount, date, deductFromBalance },
    (saved) => {
      setDebtor(saved.debtor)
      setContactPhone(saved.contactPhone)
      setTitle(saved.title)
      setAmount(saved.amount)
      setDate(saved.date)
      setDeductFromBalance(saved.deductFromBalance)
      setErrors({})
    },
  )
  const submittingRef = useRef(false)
  if (existing && hasSplitCollection(existing)) {
    return (
      <SheetFormLayout title="Me deben" onClose={close}>
        <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
          Para editar o eliminar esta cuenta, deshaz primero el cobro compartido.
        </Text>
        <Button title="Cerrar" onPress={close} />
      </SheetFormLayout>
    )
  }

  const save = () => {
    if (submittingRef.current) return
    const nextErrors: FormErrors = {}
    const name = debtor.trim()
    if (!name) nextErrors.debtor = 'Ingresa el nombre de quien te debe.'
    if (!Number.isFinite(amount) || amount <= 0)
      nextErrors.amount = 'El monto por cobrar debe ser mayor a $0.'
    if (!isValidISODateInput(date)) nextErrors.expectedDateISO = 'Selecciona una fecha válida.'
    if (Object.keys(nextErrors).length) {
      hapticNotification('warning')
      setErrors(nextErrors)
      returnToForm()
      if (nextErrors.debtor) debtorRef.current?.focus()
      else if (nextErrors.amount) amountRef.current?.focus()
      return
    }
    submittingRef.current = true
    try {
      upsertReceivable({
        ...(existing ? { id: existing.id } : {}),
        debtor: name,
        contactPhone: contactPhone.replace(/[\s()-]/g, '') || undefined,
        title: title.trim() || `Préstamo a ${name}`,
        amount,
        expectedDateISO: date,
        collected: existing?.collected ?? false,
        ...(!existing ? { affectBalance: deductFromBalance } : {}),
      })
    } catch {
      submittingRef.current = false
      hapticNotification('error')
      return
    }
    hapticNotification('success')
    setErrors({})
    clearDraft()
    navigation.goBack()
  }
  const contextTitle =
    context === 'calendar'
      ? 'Elegir fecha'
      : context === 'delete'
        ? 'Eliminar cobro'
        : existing
          ? isBusiness
            ? 'Editar cuenta de cliente'
            : 'Editar cobro'
          : isBusiness
            ? 'Cuenta de cliente'
            : 'Me deben'

  return (
    <SheetFormLayout
      wide
      footerPlacement="adaptive"
      title={contextTitle}
      onClose={close}
      recovery={context === 'form' && recovery}
      footer={
        context === 'form' ? (
          <Button title={existing ? 'Guardar cambios' : 'Guardar'} fullWidth onPress={save} />
        ) : null
      }
      leftAction={
        context === 'form' ? undefined : (
          <SheetBackButton label="Volver al cobro" onPress={returnToForm} />
        )
      }
    >
      {context === 'calendar' ? (
        <EnteringView key="calendar">
          <MovementCalendar
            value={isValidISODateInput(date) ? date : todayISO}
            today={todayISO}
            showQuickDays={false}
            onMonthChange={() => setCalendarRevision((value) => value + 1)}
            onSelect={(value) => {
              setSelectedDate(value)
              returnToForm()
            }}
          />
        </EnteringView>
      ) : context === 'delete' && existing ? (
        <EnteringView key="delete" layout={{ gap: spacing.lg }}>
          {hasPendingDisbursement ? (
            <>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodyMd.fontSize}
                fontWeight={typography.bodyMd.fontWeight}
                lineHeight={typography.bodyMd.lineHeight}
              >
                Al crear «{existing.title}» se descontaron{' '}
                {formatCOP(existing.disbursementDebit ?? 0)} de {account}. ¿Qué quieres hacer con
                ese monto?
              </Text>
              <CollectionChoice
                title="Devolver al saldo"
                detail={`Sumar ${formatCOP(existing.disbursementDebit ?? 0)} a ${account}.`}
                selected={reverseOnDelete}
                onPress={() => setReverseOnDelete(true)}
              />
              <CollectionChoice
                title="Mantener descontado"
                detail={`Eliminar sin cambiar el saldo de ${account}.`}
                selected={!reverseOnDelete}
                onPress={() => setReverseOnDelete(false)}
              />
            </>
          ) : (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodyMd.fontSize}
              fontWeight={typography.bodyMd.fontWeight}
              lineHeight={typography.bodyMd.lineHeight}
            >
              ¿Eliminar «{existing.title}» de «Me deben»? Los movimientos ya registrados se
              conservan.
            </Text>
          )}
          <Button
            title="Eliminar cobro"
            fullWidth
            style={{ background: colors.error }}
            onPress={() => {
              try {
                deleteReceivable(existing.id, {
                  reverseDisbursement: hasPendingDisbursement && reverseOnDelete,
                })
              } catch {
                hapticNotification('error')
                return
              }
              hapticNotification('success')
              clearDraft()
              if (route.params?.origin === 'account') navigation.pop(2)
              else navigation.goBack()
            }}
          />
          <Button title="Conservar cobro" variant="ghost" fullWidth onPress={returnToForm} />
        </EnteringView>
      ) : (
        <EnteringView key="form" layout={{ gap: spacing.lg }}>
          <FormRow
            first={
              <>
                <TextField
                  label={isBusiness ? 'Cliente *' : '¿Quién te debe? *'}
                  accessibilityLabel={isBusiness ? 'Cliente' : '¿Quién te debe?'}
                  inputRef={debtorRef}
                  value={debtor}
                  placeholder={isBusiness ? 'Ej. Tienda La Esquina' : 'Ej. Carlos Pérez'}
                  onChangeText={changeDebtor}
                  quickActions={debtorActions}
                  quickActionLabel="Elegir"
                  error={errors.debtor}
                />
                {contactPicker !== null ? (
                  <View layout={{ gap: spacing.xxs }}>
                    <Button
                      title="Elegir de contactos"
                      variant="tonal"
                      size="sm"
                      onPress={() => void pickContact()}
                    />
                    {contactPhone.trim() !== '' ? (
                      <Text
                        color={colors.onSurfaceVariant}
                        fontSize={typography.bodySm.fontSize}
                        lineHeight={typography.bodySm.lineHeight}
                      >
                        Teléfono guardado: {contactPhone}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </>
            }
            second={
              <TextField
                label="¿Por qué? (opcional)"
                accessibilityLabel="Concepto del cobro, opcional"
                value={title}
                placeholder={debtor.trim() ? `Préstamo a ${debtor.trim()}` : 'Ej. Cena compartida'}
                onChangeText={setTitle}
              />
            }
          />
          <FormRow
            minimum={288}
            first={
              <MoneyInput
                label="¿Cuánto te debe? *"
                ref={amountRef}
                accessibilityIdentifier="movement-amount"
                value={amount}
                onChangeValue={(value) => {
                  setAmount(value)
                  setErrors((previous) => ({ ...previous, amount: undefined }))
                }}
                error={errors.amount}
              />
            }
            second={
              <MovementDateField
                label="¿Cuándo te paga? *"
                value={date}
                error={errors.expectedDateISO}
                actions={dateActions}
                compactActions
                open={dateActionsOpen}
                onToggle={() => setDateActionsOpen((value) => !value)}
                onCalendar={() => {
                  setDateActionsOpen(false)
                  setContext('calendar')
                }}
              />
            }
          />
          {existing ? (
            <Button
              title="Eliminar cobro"
              variant="destructiveGhost"
              layout={{ alignSelf: 'flex-start', paddingHorizontal: 0 }}
              leftIcon={
                <Icon
                  name="trash"
                  resizeMode="contain"
                  layout={{ width: 18, height: 18 }}
                  style={{ tintColor: colors.error }}
                />
              }
              onPress={() => {
                hapticNotification('warning')
                setReverseOnDelete(true)
                setContext('delete')
              }}
            />
          ) : (
            <View layout={{ gap: spacing.xs }}>
              <SegmentedControl
                fullWidth
                variant="inset"
                options={[
                  { value: 'existing', label: 'Ya me debía' },
                  { value: 'today', label: 'Presté hoy' },
                ]}
                value={deductFromBalance ? 'today' : 'existing'}
                onChange={(choice) => setDeductFromBalance(choice === 'today')}
              />
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
              >
                {deductFromBalance
                  ? amount > 0
                    ? `Se restarán ${formatCOP(amount)} de ${account}.`
                    : `Se descontará de ${account}.`
                  : 'Tu saldo actual se mantiene.'}
              </Text>
            </View>
          )}
        </EnteringView>
      )}
    </SheetFormLayout>
  )
}
