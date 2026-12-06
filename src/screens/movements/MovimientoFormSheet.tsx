import { Text, View } from 'nitro-ui-renderer'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { icons } from '../../assets/icons'
import { MoneyInput } from '../../components/MoneyInput'
import {
  AdvancedOptions,
  Button,
  Card,
  type FieldQuickAction,
  isValidISODateInput,
  RecurrenceSuggestionRow,
  SegmentedControl,
  type SelectOption,
  SheetFormLayout,
  sanitizeDayInput,
  TextField,
  ToggleSwitch,
} from '../../components/ui'
import { previewCardPurchaseImpact } from '../../domain/cardPurchase'
import type { MovementDraft } from '../../domain/chat/types'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { recurrenceCadenceLabel } from '../../domain/recurrence/cadence'
import { hasActiveRecurringRuleMatch } from '../../domain/recurrence/suggest'
import type { RecurrencePattern } from '../../domain/recurrence/types'
import type { MovementFrequency, MovementKind, PocketId } from '../../domain/types'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialStore } from '../../state/FinancialStore'
import { useRecurrence } from '../../state/RecurrenceStore'
import { useTheme } from '../../theme/tokens'
import {
  BackToMovement,
  FrequencyPicker,
  MovementCalendar,
  MovementContextRow,
  MovementDateField,
} from './MovementPickers'
import { useRecurrenceHint } from './useRecurrenceHint'

export interface MovimientoFormSheetProps {
  navigation: StackNavigationProp<RootStackParamList, 'MovimientoFormSheet'>
  route: ScreenRouteProp<RootStackParamList, 'MovimientoFormSheet'>
}

interface FormErrors {
  title?: string
  amount?: string
  start?: string
  day?: string
  end?: string
  installments?: string
}

const INSTALLMENT_PRESETS = [1, 3, 6, 12] as const

const FREQUENCY_OPTIONS: ReadonlyArray<SelectOption<MovementFrequency>> = [
  { value: 'once', label: 'Una sola vez', detail: 'No se repite' },
  { value: 'weekly', label: 'Semanal', detail: 'Cada 7 días' },
  { value: 'biweekly', label: 'Quincenal', detail: 'Cada 14 días' },
  { value: 'monthly', label: 'Mensual', detail: 'Cada mes' },
  { value: 'semiannual', label: 'Semestral', detail: 'Cada 6 meses' },
  { value: 'monthly_buffer', label: 'Colchón mensual', detail: 'Gasto variable' },
]

export function MovimientoFormSheet({ navigation, route }: MovimientoFormSheetProps) {
  const { state, todayISO, upsertRule, deleteRule, recordCardPurchase } = useFinancialStore()
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const existing = state.rules.find((item) => item.id === route.params?.ruleId)
  const draft: MovementDraft | undefined = route.params?.draft
  const initial = existing ?? draft
  const creditCards = useMemo(
    () => state.debts.filter((d) => d.active && d.kind === 'credit_card'),
    [state.debts],
  )

  const [title, setTitle] = useState(initial?.title ?? '')
  const [amount, setAmount] = useState(initial?.amount ?? 0)
  const [kind, setKind] = useState<MovementKind>(initial?.kind ?? 'expense')
  const [frequency, setFrequency] = useState<MovementFrequency>(initial?.frequency ?? 'once')
  const [pocketId, setPocketId] = useState<PocketId>(initial?.pocketId ?? 'operating')
  const [selectedCardId, setSelectedCardId] = useState<string | undefined>(undefined)
  const [installmentsText, setInstallmentsText] = useState('1')
  const [interestFree, setInterestFree] = useState(false)
  const [start, setStart] = useState(initial?.startDateISO ?? todayISO)
  const [end, setEnd] = useState(existing?.endDateISO ?? '')
  const [day, setDay] = useState(
    String(initial?.dayOfMonth ?? Number((initial?.startDateISO ?? todayISO).slice(8, 10))),
  )
  const [dayEditedManually, setDayEditedManually] = useState(
    Boolean(existing) || draft?.dayOfMonth !== undefined,
  )
  const [startEditedManually, setStartEditedManually] = useState(
    Boolean(existing) || draft?.startDateISO !== undefined,
  )
  const [category, setCategory] = useState(initial?.category ?? '')
  const [errors, setErrors] = useState<FormErrors>({})
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [context, setContext] = useState<
    'form' | 'frequency' | 'paymentMethod' | 'startCalendar' | 'endCalendar'
  >('form')
  const [openDateActions, setOpenDateActions] = useState<'start' | 'end' | null>(null)
  const [, setCalendarRevision] = useState(0)
  const savingRef = useRef(false)
  const acceptedPatternKeyRef = useRef<string | undefined>(route.params?.recurrencePatternKey)

  useLayoutEffect(() => {
    navigation.setOptions({
      onAndroidBackPress: context === 'form' ? undefined : () => setContext('form'),
    })
    return () => navigation.setOptions({ onAndroidBackPress: undefined })
  }, [context, navigation])

  const { draftFor, accept } = useRecurrence()
  const hasMatchingRecurringRule = useMemo(
    () =>
      existing === undefined &&
      draft === undefined &&
      hasActiveRecurringRuleMatch(state.rules, { title, kind }),
    [draft, existing, kind, state.rules, title],
  )
  const recurrenceHint = useRecurrenceHint({
    enabled: existing === undefined && draft === undefined && !hasMatchingRecurringRule,
    title,
    kind,
    amount,
    category,
    pocketId,
  })
  const hintMatch = recurrenceHint.match

  const handleBeforeDayChange = useCallback(
    (edit: { proposedText: string }) => sanitizeDayInput(edit.proposedText),
    [],
  )

  const handleStartChange = useCallback(
    (nextStart: string, fromUser = true) => {
      if (fromUser) setStartEditedManually(true)
      setStart(nextStart)
      if (errors.start) setErrors((prev) => ({ ...prev, start: undefined }))
      if (!dayEditedManually && isValidISODateInput(nextStart)) {
        const parsedDay = Number(nextStart.slice(8, 10))
        if (parsedDay >= 1 && parsedDay <= 31) {
          setDay(String(parsedDay))
        }
      }
    },
    [dayEditedManually, errors.start],
  )

  const startQuickActions: ReadonlyArray<FieldQuickAction> = useMemo(() => {
    const yearMonth = todayISO.slice(0, 7)
    const day1 = `${yearMonth}-01`
    const day15 = `${yearMonth}-15`
    return [
      {
        label: 'Hoy',
        active: start === todayISO,
        onPress: () => handleStartChange(todayISO),
      },
      {
        label: 'Día 1',
        active: start === day1,
        onPress: () => handleStartChange(day1),
      },
      {
        label: 'Día 15',
        active: start === day15,
        onPress: () => handleStartChange(day15),
      },
    ]
  }, [handleStartChange, start, todayISO])

  const dayQuickActions: ReadonlyArray<FieldQuickAction> = useMemo(
    () => [
      {
        label: '1',
        active: day === '1',
        onPress: () => {
          setDay('1')
          setDayEditedManually(true)
          setErrors((prev) => ({ ...prev, day: undefined }))
        },
      },
      {
        label: '15',
        active: day === '15',
        onPress: () => {
          setDay('15')
          setDayEditedManually(true)
          setErrors((prev) => ({ ...prev, day: undefined }))
        },
      },
      {
        label: '30',
        active: day === '30',
        onPress: () => {
          setDay('30')
          setDayEditedManually(true)
          setErrors((prev) => ({ ...prev, day: undefined }))
        },
      },
    ],
    [day],
  )

  const selectedCard = useMemo(
    () =>
      !existing && kind === 'expense' && selectedCardId
        ? creditCards.find((c) => c.id === selectedCardId)
        : undefined,
    [creditCards, existing, kind, selectedCardId],
  )
  const isCardPurchase = selectedCard !== undefined
  const parsedInstallments = useMemo(() => {
    const n = Number.parseInt(installmentsText, 10)
    return Number.isInteger(n) && n >= 1 && n <= 120 ? n : null
  }, [installmentsText])

  const cardImpactPreview = useMemo(() => {
    if (
      !selectedCard ||
      amount <= 0 ||
      parsedInstallments === null ||
      !isValidISODateInput(start)
    ) {
      return null
    }
    return previewCardPurchaseImpact(
      state,
      {
        debtId: selectedCard.id,
        title: title.trim() || 'Compra',
        amount,
        category: category.trim() || 'Tarjeta',
        purchaseDateISO: start,
        installmentsTotal: parsedInstallments,
        interestFree: parsedInstallments === 1 ? true : interestFree,
      },
      todayISO,
    )
  }, [
    selectedCard,
    amount,
    parsedInstallments,
    start,
    state,
    title,
    category,
    interestFree,
    todayISO,
  ])

  const usesDayOfMonth =
    !isCardPurchase &&
    (frequency === 'monthly' || frequency === 'semiannual' || frequency === 'monthly_buffer')
  const advancedCount = [
    !isCardPurchase && pocketId !== 'operating',
    category.trim() !== '',
  ].filter(Boolean).length
  const advancedSummary = isCardPurchase
    ? category.trim() || 'Categoría opcional'
    : `${pocketId === 'operating' ? 'Operativa' : 'Remunerado'}${category.trim() ? ` · ${category.trim()}` : ''}`

  const save = () => {
    if (savingRef.current) return
    const nextErrors: FormErrors = {}
    const trimmedTitle = title.trim()
    if (trimmedTitle.length === 0) {
      nextErrors.title = 'Ingresa un nombre para el movimiento.'
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      nextErrors.amount = 'El monto debe ser mayor a $0.'
    }
    if (!isValidISODateInput(start)) {
      nextErrors.start = 'Selecciona una fecha inicial válida.'
    }
    if (isCardPurchase) {
      if (parsedInstallments === null) {
        nextErrors.installments = 'Ingresa un número de cuotas entre 1 y 120.'
      }
      if (Object.keys(nextErrors).length > 0) {
        setErrors(nextErrors)
        return
      }
      savingRef.current = true
      const result = recordCardPurchase({
        debtId: selectedCard.id,
        title: trimmedTitle,
        amount,
        category: category.trim(),
        purchaseDateISO: start,
        installmentsTotal: parsedInstallments!,
        interestFree: parsedInstallments === 1 ? true : interestFree,
      })
      if (!result.ok) {
        savingRef.current = false
        setErrors({ amount: result.error })
        return
      }
      navigation.goBack()
      return
    }
    if (
      frequency !== 'once' &&
      end !== '' &&
      (!isValidISODateInput(end) || (isValidISODateInput(start) && end < start))
    ) {
      nextErrors.end = 'La fecha final debe ser igual o posterior a la inicial.'
    }
    const dayNumber = Number(day)
    if (usesDayOfMonth && (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 31)) {
      nextErrors.day = 'El día del mes debe estar entre 1 y 31.'
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors)
      return
    }

    savingRef.current = true
    const originalMonth = Number(start.slice(5, 7))
    const preserveMonths =
      existing?.frequency === 'semiannual' &&
      existing.startDateISO.slice(5, 7) === start.slice(5, 7)
        ? existing.semiannualMonths
        : undefined

    const savedRule = upsertRule({
      ...(existing ? { id: existing.id } : {}),
      title: trimmedTitle,
      amount,
      kind,
      frequency,
      pocketId,
      startDateISO: start,
      ...(frequency !== 'once' && end ? { endDateISO: end } : {}),
      ...(usesDayOfMonth ? { dayOfMonth: dayNumber } : {}),
      ...(frequency === 'semiannual'
        ? {
            semiannualMonths: preserveMonths ?? [originalMonth, ((originalMonth + 5) % 12) + 1],
          }
        : {}),
      category: category.trim(),
    })
    if (acceptedPatternKeyRef.current !== undefined && frequency !== 'once') {
      accept(acceptedPatternKeyRef.current, savedRule.id)
    }
    navigation.goBack()
  }

  const applyRecurrenceSuggestion = (pattern: RecurrencePattern) => {
    const suggestion = draftFor(pattern)
    acceptedPatternKeyRef.current = pattern.key
    setKind(suggestion.kind)
    setFrequency(suggestion.frequency)
    if (!startEditedManually && suggestion.startDateISO) {
      handleStartChange(suggestion.startDateISO, false)
    }
    if (suggestion.frequency === 'monthly' || suggestion.frequency === 'semiannual') {
      if (suggestion.dayOfMonth !== undefined) {
        setDay(String(suggestion.dayOfMonth))
        setDayEditedManually(true)
      }
    }

    // The tap is the only confirmation we ask for: replace an empty amount or
    // one that is already close, and never overwrite a deliberate value.
    const suggestedAmount = suggestion.amount ?? 0
    const amountTolerance = Math.max(1000, suggestedAmount * 0.05)
    if (
      suggestedAmount > 0 &&
      (amount === 0 || Math.abs(amount - suggestedAmount) <= amountTolerance)
    ) {
      setAmount(suggestedAmount)
    }
    if (category.trim() === '' && suggestion.category) {
      setCategory(suggestion.category)
    }
    if (pocketId === 'operating' && suggestion.pocketId) {
      setPocketId(suggestion.pocketId)
    }

    recurrenceHint.markUsed(suggestion.frequency)
  }

  return (
    <SheetFormLayout
      title={
        context === 'form'
          ? existing
            ? 'Editar movimiento'
            : 'Nuevo movimiento'
          : context === 'frequency'
            ? 'Repetición'
            : context === 'paymentMethod'
              ? 'Medio de pago'
              : 'Elegir fecha'
      }
      onClose={() => (context === 'form' ? navigation.goBack() : setContext('form'))}
      rightAction={
        context === 'form' ? undefined : <BackToMovement onPress={() => setContext('form')} />
      }
      footer={
        context === 'form' ? (
          <View layout={{ gap: spacing.sm }}>
            <Button
              title={
                existing
                  ? 'Guardar cambios'
                  : isCardPurchase
                    ? 'Guardar compra en tarjeta'
                    : 'Guardar movimiento'
              }
              variant="primary"
              fullWidth
              onPress={save}
            />
          </View>
        ) : undefined
      }
    >
      {context === 'frequency' ? (
        <FrequencyPicker
          key="frequency"
          options={FREQUENCY_OPTIONS}
          value={frequency}
          onSelect={(nextFrequency) => {
            setFrequency(nextFrequency)
            recurrenceHint.markFrequencyChanged()
            setContext('form')
          }}
        />
      ) : context === 'paymentMethod' ? (
        <FrequencyPicker<string>
          key="paymentMethod"
          options={[
            { value: 'pocket:operating', label: 'Cuenta operativa', detail: 'Descuenta saldo hoy' },
            {
              value: 'pocket:remunerated',
              label: 'Bolsillo remunerado',
              detail: 'Descuenta del bolsillo',
            },
            ...creditCards.map((card) => ({
              value: `card:${card.id}`,
              label: `Tarjeta · ${card.name}`,
              detail: `Corte día ${card.cutoffDay} · Pago día ${card.paymentDay}`,
            })),
          ]}
          value={selectedCardId ? `card:${selectedCardId}` : `pocket:${pocketId}`}
          onSelect={(choice) => {
            if (choice.startsWith('card:')) {
              setSelectedCardId(choice.slice(5))
            } else {
              setSelectedCardId(undefined)
              setPocketId(choice === 'pocket:remunerated' ? 'remunerated' : 'operating')
            }
            setContext('form')
          }}
        />
      ) : context === 'startCalendar' || context === 'endCalendar' ? (
        <MovementCalendar
          value={
            isValidISODateInput(context === 'startCalendar' ? start : end)
              ? context === 'startCalendar'
                ? start
                : end
              : isValidISODateInput(start)
                ? start
                : todayISO
          }
          today={todayISO}
          onMonthChange={() => setCalendarRevision((revision) => revision + 1)}
          onSelect={(date) => {
            if (context === 'startCalendar') handleStartChange(date)
            else {
              setEnd(date)
              setErrors((prev) => ({ ...prev, end: undefined }))
            }
            setContext('form')
          }}
        />
      ) : (
        <>
          <SegmentedControl<MovementKind>
            options={[
              { value: 'expense', label: 'Gasto' },
              { value: 'income', label: 'Ingreso' },
            ]}
            value={kind}
            onChange={(nextKind) => {
              setKind(nextKind)
              if (nextKind === 'income') setSelectedCardId(undefined)
            }}
            fullWidth
          />

          <TextField
            label="Nombre"
            value={title}
            placeholder="Ej. Arriendo o salario"
            onChangeText={(nextText) => {
              setTitle(nextText)
              if (errors.title) setErrors((prev) => ({ ...prev, title: undefined }))
            }}
            error={errors.title}
          />

          <MoneyInput
            label="Monto"
            value={amount}
            onChangeValue={(value) => {
              setAmount(value)
              if (errors.amount) setErrors((prev) => ({ ...prev, amount: undefined }))
            }}
            error={errors.amount}
          />

          {hintMatch ? (
            <RecurrenceSuggestionRow
              compact
              title={hintMatch.pattern.title}
              detail={`${formatCOP(hintMatch.pattern.amount)} · ${recurrenceCadenceLabel(hintMatch.pattern.cadence)} · ${hintMatch.pattern.evidence.count} pagos`}
              onAction={() => applyRecurrenceSuggestion(hintMatch.pattern)}
              onDismiss={recurrenceHint.dismiss}
              dismissLabel="Descartar sugerencia de recurrencia"
            />
          ) : null}

          <MovementDateField
            label={frequency === 'once' ? 'Fecha' : 'Primera fecha'}
            value={start}
            actions={startQuickActions}
            open={openDateActions === 'start'}
            onToggle={() => setOpenDateActions((current) => (current === 'start' ? null : 'start'))}
            onCalendar={() => {
              setOpenDateActions(null)
              setContext('startCalendar')
            }}
            error={errors.start}
          />

          {!existing && kind === 'expense' && creditCards.length > 0 ? (
            <MovementContextRow
              label="Medio de pago"
              value={
                selectedCard
                  ? `Tarjeta · ${selectedCard.name}`
                  : pocketId === 'remunerated'
                    ? 'Bolsillo remunerado'
                    : 'Cuenta operativa'
              }
              icon={icons.debts}
              onPress={() => setContext('paymentMethod')}
            />
          ) : null}

          {isCardPurchase ? (
            <View layout={{ gap: spacing.sm }}>
              <TextField
                label="Cuotas"
                value={installmentsText}
                placeholder="1"
                accessibilityLabel="Número de cuotas, entre 1 y 120"
                onBeforeTextChange={(edit) => edit.proposedText.replace(/[^\d]/g, '').slice(0, 3)}
                onChangeText={(nextText) => {
                  setInstallmentsText(nextText)
                  if (errors.installments) {
                    setErrors((prev) => ({ ...prev, installments: undefined }))
                  }
                }}
                quickActions={INSTALLMENT_PRESETS.map((n) => ({
                  label: n === 1 ? '1 cuota' : `${n}`,
                  active: installmentsText === String(n),
                  onPress: () => {
                    setInstallmentsText(String(n))
                    if (n === 1) setInterestFree(true)
                    setErrors((prev) => ({ ...prev, installments: undefined }))
                  },
                }))}
                error={errors.installments}
              />

              {parsedInstallments !== null && parsedInstallments > 1 ? (
                <ToggleSwitch
                  label="Cuotas sin interés (0% E.A.)"
                  value={interestFree}
                  onValueChange={setInterestFree}
                />
              ) : null}

              {cardImpactPreview ? (
                <View
                  layout={{ padding: spacing.md, gap: spacing.xs }}
                  style={{
                    background: cardImpactPreview.breachesFloor
                      ? colors.warningContainer
                      : colors.primaryContainer,
                    cornerRadius: radii.md,
                  }}
                >
                  <Text
                    color={
                      cardImpactPreview.breachesFloor
                        ? colors.onWarningContainer
                        : colors.onPrimaryContainer
                    }
                    fontSize={typography.labelMd.fontSize}
                    lineHeight={typography.labelMd.lineHeight}
                    fontWeight={typography.labelMd.fontWeight}
                  >
                    {cardImpactPreview.breachesFloor
                      ? 'Impacto en liquidez · Rompe tu piso'
                      : 'Impacto proyectado'}
                  </Text>
                  <Text
                    color={
                      cardImpactPreview.breachesFloor
                        ? colors.onWarningContainer
                        : colors.onPrimaryContainer
                    }
                    font={fonts.tabularRegular}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                  >
                    {`Pago ${formatSpanishDate(cardImpactPreview.firstDueDateISO, 'short')}: ${formatCOP(cardImpactPreview.previousPayment)} → ${formatCOP(cardImpactPreview.newPayment)} (+${formatCOP(cardImpactPreview.paymentDelta)})`}
                  </Text>
                  <Text
                    color={
                      cardImpactPreview.breachesFloor
                        ? colors.onWarningContainer
                        : colors.onPrimaryContainer
                    }
                    font={fonts.tabularRegular}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                  >
                    {`Saldo total proyectado ese día: ${formatCOP(cardImpactPreview.projectedTotalOnDueDate)}`}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : (
            <MovementContextRow
              label="Repetición"
              value={FREQUENCY_OPTIONS.find((option) => option.value === frequency)?.label ?? ''}
              icon={icons.repeat}
              onPress={() => setContext('frequency')}
            />
          )}

          {!isCardPurchase && frequency !== 'once' ? (
            <>
              {usesDayOfMonth ? (
                <TextField
                  label="Día del mes"
                  value={day}
                  placeholder="15"
                  accessibilityLabel="Día del mes, entre 1 y 31"
                  onBeforeTextChange={handleBeforeDayChange}
                  onChangeText={(nextText) => {
                    setDay(nextText)
                    setDayEditedManually(true)
                    if (errors.day) setErrors((prev) => ({ ...prev, day: undefined }))
                  }}
                  quickActions={dayQuickActions}
                  onQuickActionsOpenChange={() => setCalendarRevision((revision) => revision + 1)}
                  error={errors.day}
                />
              ) : null}
              <MovementDateField
                label="Fecha final"
                value={end}
                placeholder="Sin fecha límite"
                actions={[
                  ...(end
                    ? [
                        {
                          label: 'Sin fecha límite',
                          onPress: () => {
                            setEnd('')
                            setErrors((prev) => ({ ...prev, end: undefined }))
                          },
                        },
                      ]
                    : []),
                ]}
                open={openDateActions === 'end'}
                onToggle={() => setOpenDateActions((current) => (current === 'end' ? null : 'end'))}
                onCalendar={() => {
                  setOpenDateActions(null)
                  setContext('endCalendar')
                }}
                error={errors.end}
              />
            </>
          ) : null}

          <AdvancedOptions
            title="Más detalles"
            defaultOpen={Boolean(existing && advancedCount > 0)}
            summary={advancedSummary}
            onExpandedChange={() => setCalendarRevision((revision) => revision + 1)}
          >
            {!isCardPurchase ? (
              <View layout={{ gap: spacing.xs }}>
                <Text
                  color={colors.onSurface}
                  fontSize={typography.labelMd.fontSize}
                  lineHeight={typography.labelMd.lineHeight}
                  fontWeight={typography.labelMd.fontWeight}
                >
                  Bolsillo
                </Text>
                <SegmentedControl<PocketId>
                  options={[
                    { value: 'operating', label: 'Operativa' },
                    { value: 'remunerated', label: 'Remunerado' },
                  ]}
                  value={pocketId}
                  onChange={setPocketId}
                  fullWidth
                />
              </View>
            ) : null}

            <TextField
              label="Categoría"
              value={category}
              placeholder="Ej. Hogar, Nómina, Servicios"
              onChangeText={setCategory}
            />
          </AdvancedOptions>

          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
          >
            {isCardPurchase
              ? 'No descuenta tu cuenta hoy: se suma a la tarjeta y entra en el pago según tu fecha de corte.'
              : 'Se agrega a tu proyección como pendiente.'}
          </Text>

          {existing ? (
            <View layout={{ gap: spacing.xs }}>
              {confirmDelete ? (
                <Card variant="warning" padding={spacing.md} layout={{ gap: spacing.sm }}>
                  <Text
                    color={colors.onWarningContainer}
                    fontSize={typography.bodySm.fontSize}
                    fontWeight={typography.bodySm.fontWeight}
                    lineHeight={typography.bodySm.lineHeight}
                  >
                    Se eliminarán también las excepciones y marcas de este movimiento.
                  </Text>
                  <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
                    <Button
                      title="Cancelar"
                      variant="secondary"
                      size="sm"
                      layout={{ flex: 1 }}
                      onPress={() => setConfirmDelete(false)}
                    />
                    <Button
                      title="Confirmar eliminación"
                      variant="destructive"
                      size="sm"
                      layout={{ flex: 1 }}
                      onPress={() => {
                        deleteRule(existing.id)
                        navigation.goBack()
                      }}
                    />
                  </View>
                </Card>
              ) : (
                <Button
                  title="Eliminar movimiento"
                  variant="destructive"
                  fullWidth
                  onPress={() => setConfirmDelete(true)}
                />
              )}
            </View>
          ) : null}
        </>
      )}
    </SheetFormLayout>
  )
}
