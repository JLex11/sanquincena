import { ContactPicker } from 'app-contactpicker'
import { Text, type TextInputRef, View } from 'nitro-ui-renderer'
import { useCallback, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import {
  Button,
  Card,
  type FieldQuickAction,
  FormChapter,
  isValidISODateInput,
  SheetBackButton,
  SheetFormLayout,
  TextField,
  ToggleSwitch,
} from '../../components/ui'
import { FormRow } from '../../components/ui/FormRow'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { addDaysISO, formatCOP, formatSpanishDate } from '../../domain/format'
import { getPocket } from '../../domain/pockets'
import {
  activeReceivableCollections,
  isReceivablePartiallyCollected,
  receivableCollectedAmount,
  receivableRemainingAmount,
} from '../../domain/receivable'
import { hapticNotification, hapticSelection } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialActions, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import {
  MovementCalendar,
  MovementContextRow,
  MovementDateField,
} from '../movements/MovementPickers'
import { useSheetBack, useSheetDraft } from '../useSheetDraft'

export interface PorCobrarFormSheetProps {
  navigation: StackNavigationProp<RootStackParamList, 'PorCobrarFormSheet'>
  route: ScreenRouteProp<RootStackParamList, 'PorCobrarFormSheet'>
}

interface FormErrors {
  debtor?: string
  amount?: string
  expectedDateISO?: string
}
type Context = 'form' | 'calendar' | 'collect' | 'reverse' | 'delete'
type CollectionContext = 'collect' | 'reverse'

function CollectionChoice({
  title,
  detail,
  selected,
  onPress,
}: {
  title: string
  detail: string
  selected: boolean
  onPress: () => void
}) {
  const { colors, radii, spacing, typography } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress })
  useAccessibility(
    viewRef,
    `${title}, ${detail}${selected ? ', seleccionado' : ''}`,
    'button',
    true,
    selected,
    onPress,
  )
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 64,
        gap: spacing.md,
        padding: spacing.md,
      }}
      style={{
        background: selected ? colors.primaryContainer : colors.surfaceContainerLow,
        cornerRadius: radii.md,
      }}
    >
      <View
        layout={{
          width: 20,
          height: 20,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1,
        }}
        style={{
          cornerRadius: radii.full,
          borderColor: selected ? colors.primary : colors.outline,
          background: selected ? colors.primary : colors.background,
        }}
      >
        {selected ? (
          <View
            layout={{ width: 8, height: 8 }}
            style={{ cornerRadius: radii.full, background: colors.onPrimary }}
          />
        ) : null}
      </View>
      <View layout={{ flex: 1, gap: spacing.xs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.labelLg.fontSize}
          lineHeight={typography.labelLg.lineHeight}
          fontWeight="semibold"
        >
          {title}
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          fontWeight={typography.bodySm.fontWeight}
          lineHeight={typography.bodySm.lineHeight}
        >
          {detail}
        </Text>
      </View>
    </View>
  )
}

export function PorCobrarFormSheet({ navigation, route }: PorCobrarFormSheetProps) {
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const {
    upsertReceivable,
    deleteReceivable,
    markReceivableCollected,
    reverseReceivableCollection,
  } = useFinancialActions()
  const { colors, fonts, spacing, typography } = useTheme()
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
  const [deductFromBalance, setDeductFromBalance] = useState(true)
  const [reverseOnDelete, setReverseOnDelete] = useState(true)
  const [errors, setErrors] = useState<FormErrors>({})
  const debtorRef = useRef<TextInputRef>(null)
  const amountRef = useRef<MoneyInputHandle>(null)
  const [context, setContext] = useState<Context>('form')
  const [pendingAction, setPendingAction] = useState<CollectionContext | null>(null)
  const [addToBalance, setAddToBalance] = useState(true)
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

  const dirty =
    debtor !== (existing?.debtor ?? prefill?.debtor ?? '') ||
    contactPhone.trim() !== (existing?.contactPhone ?? '') ||
    title !== (existing?.title ?? prefill?.title ?? '') ||
    amount !== (existing?.amount ?? prefill?.amount ?? 0) ||
    date !== (existing?.expectedDateISO ?? prefill?.expectedDateISO ?? addDaysISO(todayISO, 15)) ||
    (!existing && !deductFromBalance)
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
      setPendingAction(null)
    },
  )
  const save = (next?: CollectionContext) => {
    const nextErrors: FormErrors = {}
    const name = debtor.trim()
    if (!name) nextErrors.debtor = 'Ingresa el nombre de quien te debe.'
    if (!Number.isFinite(amount) || amount <= 0)
      nextErrors.amount = 'El monto por cobrar debe ser mayor a $0.'
    if (!isValidISODateInput(date)) nextErrors.expectedDateISO = 'Selecciona una fecha válida.'
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors)
      returnToForm()
      if (nextErrors.debtor) debtorRef.current?.focus()
      else if (nextErrors.amount) amountRef.current?.focus()
      return
    }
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
    setErrors({})
    setPendingAction(null)
    clearDraft()
    if (next) setContext(next)
    else navigation.goBack()
  }
  const openCollection = () => {
    if (!existing) return
    const next = existing.collected ? 'reverse' : 'collect'
    setAddToBalance(true)
    if (dirty) setPendingAction(next)
    else setContext(next)
  }
  const existingCollections = existing ? activeReceivableCollections(existing) : []
  const existingRemaining = existing ? receivableRemainingAmount(existing) : 0
  const existingCollected = existing ? receivableCollectedAmount(existing) : 0
  const existingPartial = existing ? isReceivablePartiallyCollected(existing) : false
  const status = existing?.collected
    ? 'Cobrado'
    : existingPartial
      ? `Parcial · faltan ${formatCOP(existingRemaining)}`
      : existing && existing.expectedDateISO < todayISO
        ? 'Vencida'
        : 'Pendiente'
  const contextTitle =
    context === 'calendar'
      ? 'Elegir fecha'
      : context === 'collect'
        ? 'Registrar cobro'
        : context === 'reverse'
          ? 'Revertir cobro'
          : context === 'delete'
            ? 'Eliminar por cobrar'
            : existing
              ? 'Editar por cobrar'
              : 'Nuevo por cobrar'

  return (
    <SheetFormLayout
      wide
      footerPlacement="adaptive"
      title={contextTitle}
      onClose={close}
      recovery={context === 'form' && recovery}
      footer={
        context === 'form' && !(pendingAction && dirty) ? (
          <Button
            title={existing ? 'Guardar cambios' : 'Guardar por cobrar'}
            fullWidth
            onPress={() => save()}
          />
        ) : null
      }
      leftAction={
        context === 'form' ? undefined : (
          <SheetBackButton label="Volver a la cuenta por cobrar" onPress={returnToForm} />
        )
      }
    >
      {context === 'calendar' ? (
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
      ) : context === 'collect' && existing ? (
        <>
          <Text
            color={colors.onSurface}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
            fontWeight={typography.bodyMd.fontWeight}
          >
            {existing.debtor} · {existing.title} · {formatCOP(existingRemaining)}
          </Text>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
          >
            {existingPartial
              ? `Ya abonaste ${formatCOP(existingCollected)} de ${formatCOP(existing.amount)}. ¿El saldo restante ya está incluido en tu saldo real?`
              : '¿Este dinero ya está incluido en tu saldo real?'}
          </Text>
          <CollectionChoice
            title="Aún no"
            detail={`Sumar ${formatCOP(existingRemaining)} a la cuenta operativa.`}
            selected={addToBalance}
            onPress={() => setAddToBalance(true)}
          />
          <CollectionChoice
            title="Sí, ya está incluido"
            detail="Marcar cobrado sin volver a sumarlo."
            selected={!addToBalance}
            onPress={() => setAddToBalance(false)}
          />
          <Button
            title="Registrar cobro"
            fullWidth
            onPress={() => {
              markReceivableCollected(existing.id, true, addToBalance)
              clearDraft()
              hapticNotification('success')
              navigation.goBack()
            }}
          />
        </>
      ) : context === 'reverse' && existing ? (
        <>
          <Text
            color={colors.onSurface}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
            fontWeight={typography.bodyMd.fontWeight}
          >
            {existing.debtor} · {existing.title} · {formatCOP(existing.amount)}
          </Text>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodyMd.fontSize}
            fontWeight={typography.bodyMd.fontWeight}
            lineHeight={typography.bodyMd.lineHeight}
          >
            {existing.collectionCredit
              ? `Volverá a estar pendiente. Se restarán ${formatCOP(existing.collectionCredit)} de la cuenta operativa, según el crédito registrado.`
              : 'Volverá a estar pendiente. No se descontará dinero del saldo porque no hay un crédito pendiente de reversión.'}
          </Text>
          <Button
            title="Volver a pendiente"
            fullWidth
            onPress={() => {
              markReceivableCollected(existing.id, false, true)
              clearDraft()
              hapticSelection()
              navigation.goBack()
            }}
          />
          <Button title="Conservar cobrado" variant="ghost" fullWidth onPress={returnToForm} />
        </>
      ) : context === 'delete' && existing ? (
        <>
          {hasPendingDisbursement ? (
            <>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodyMd.fontSize}
                fontWeight={typography.bodyMd.fontWeight}
                lineHeight={typography.bodyMd.lineHeight}
              >
                Al crear «{existing.title}» se descontaron{' '}
                {formatCOP(existing.disbursementDebit ?? 0)} de tu Cuenta operativa. ¿Qué quieres
                hacer con ese monto?
              </Text>
              <CollectionChoice
                title="Devolver al saldo"
                detail={`Sumar ${formatCOP(existing.disbursementDebit ?? 0)} a la cuenta operativa.`}
                selected={reverseOnDelete}
                onPress={() => setReverseOnDelete(true)}
              />
              <CollectionChoice
                title="Mantener descontado"
                detail="Eliminar sin devolver dinero a la cuenta operativa."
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
              ¿Eliminar «{existing.title}»? Se quitará de tus cuentas por cobrar. Los movimientos ya
              registrados se conservan.
            </Text>
          )}
          <Button
            title="Eliminar por cobrar"
            fullWidth
            style={{ background: colors.error }}
            onPress={() => {
              deleteReceivable(existing.id, {
                reverseDisbursement: hasPendingDisbursement && reverseOnDelete,
              })
              clearDraft()
              navigation.goBack()
            }}
          />
          <Button title="Conservar cuenta" variant="ghost" fullWidth onPress={returnToForm} />
        </>
      ) : (
        <>
          <FormChapter title="¿A quién?" />
          <FormRow
            first={
              <>
                <TextField
                  label="¿Quién te debe? *"
                  accessibilityLabel="¿Quién te debe?"
                  inputRef={debtorRef}
                  value={debtor}
                  placeholder="Ej. Carlos Pérez"
                  onChangeText={(value) => {
                    setDebtor(value)
                    setErrors((previous) => ({ ...previous, debtor: undefined }))
                  }}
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
                label="Concepto (opcional)"
                accessibilityLabel="Concepto del cobro, opcional"
                value={title}
                placeholder="Ej. Cena compartida"
                hint={`Si lo dejas vacío, usaremos «Préstamo a ${debtor.trim() || 'nombre'}».`}
                onChangeText={setTitle}
              />
            }
          />
          <FormChapter title="Monto y fecha" />
          <FormRow
            minimum={288}
            first={
              <MoneyInput
                label="Monto *"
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
                label="Fecha estimada *"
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
            <>
              <FormChapter title="Estado" />
              <MovementContextRow
                label={status}
                labelColor={status === 'Vencida' ? colors.error : undefined}
                value={existing.collected ? 'Revertir cobro' : 'Registrar cobro'}
                icon="check"
                onPress={openCollection}
              />
              {existingCollections.length > 0 ? (
                <Card variant="low" padding={spacing.md} layout={{ gap: spacing.sm }}>
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.titleMd.fontSize}
                    lineHeight={typography.titleMd.lineHeight}
                    fontWeight={typography.titleMd.fontWeight}
                  >
                    {`Abonos registrados (${existingCollections.length})`}
                  </Text>
                  {existingCollections.map((entry) => {
                    const pocketName = getPocket(state, entry.pocketId)?.name ?? 'Cuenta operativa'
                    return (
                      <View
                        key={entry.id}
                        layout={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: spacing.sm,
                        }}
                      >
                        <View layout={{ flex: 1, gap: spacing.xxs }}>
                          <Text
                            color={colors.onSurface}
                            font={fonts.tabularBold}
                            fontSize={typography.bodyMd.fontSize}
                            lineHeight={typography.bodyMd.lineHeight}
                          >
                            {formatCOP(entry.amount)}
                          </Text>
                          <Text
                            color={colors.onSurfaceVariant}
                            fontSize={typography.bodySm.fontSize}
                            lineHeight={typography.bodySm.lineHeight}
                          >
                            {formatSpanishDate(entry.dateISO, 'medium')} ·{' '}
                            {entry.cashAffected ? pocketName : 'Solo historial'}
                          </Text>
                        </View>
                        <Button
                          title="Revertir"
                          variant="ghost"
                          size="sm"
                          accessibilityLabel={`Revertir abono de ${formatCOP(entry.amount)}`}
                          onPress={() => {
                            reverseReceivableCollection(existing.id, entry.id)
                            hapticSelection()
                          }}
                        />
                      </View>
                    )
                  })}
                </Card>
              ) : null}
              {pendingAction && dirty ? (
                <Card variant="low" padding={spacing.md} layout={{ gap: spacing.sm }}>
                  <Text {...typography.titleMd} color={colors.onSurface}>
                    Cambios sin guardar
                  </Text>
                  <Text {...typography.bodySm} color={colors.onSurface}>
                    Guarda primero los cambios para{' '}
                    {pendingAction === 'collect' ? 'registrar' : 'revertir'} el cobro.
                  </Text>
                  <Button title="Guardar cambios" fullWidth onPress={() => save(pendingAction)} />
                  <Button
                    title="Seguir editando"
                    variant="ghost"
                    fullWidth
                    onPress={() => setPendingAction(null)}
                  />
                </Card>
              ) : null}
              <Button
                title="Eliminar por cobrar"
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
                  setReverseOnDelete(true)
                  setContext('delete')
                }}
              />
            </>
          ) : (
            <Card variant="low" padding={spacing.md} layout={{ gap: spacing.xs }}>
              <ToggleSwitch
                label="Descontar de Cuenta operativa"
                value={deductFromBalance}
                onValueChange={setDeductFromBalance}
              />
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
              >
                {deductFromBalance
                  ? `Hoy salen ${formatCOP(amount)} de tu saldo y volverán al cobrar.`
                  : 'No mueve tu saldo actual; entra a la proyección en la fecha estimada.'}
              </Text>
            </Card>
          )}
        </>
      )}
    </SheetFormLayout>
  )
}
