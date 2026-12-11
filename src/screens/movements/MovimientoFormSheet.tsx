import { Text, View } from 'nitro-ui-renderer'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { MoneyInput } from '../../components/MoneyInput'
import {
  AdvancedOptions,
  Button,
  Card,
  EnteringView,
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
import { frequencyDetail, frequencyLabel } from '../../domain/frequency'
import {
  getMovementTemplate,
  MOVEMENT_TEMPLATES,
  type MovementTemplate,
  type MovementTemplateId,
} from '../../domain/movementTemplates'
import {
  activePockets,
  maskedPocketAccountRef,
  OPERATING_POCKET_ID,
  pocketName,
} from '../../domain/pockets'
import { recurrenceCadenceLabel } from '../../domain/recurrence/cadence'
import { hasActiveRecurringRuleMatch } from '../../domain/recurrence/suggest'
import type { RecurrencePattern } from '../../domain/recurrence/types'
import type { MovementFrequency, MovementKind, PocketId } from '../../domain/types'
import { hapticNotification } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialActions, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useRecurrence } from '../../state/RecurrenceStore'
import { useTheme } from '../../theme/tokens'
import {
  BackToMovement,
  FrequencyPicker,
  MovementCalendar,
  MovementContextRow,
  MovementDateField,
  TemplatePicker,
} from './MovementPickers'
import { MovementTemplateForm } from './MovementTemplateForm'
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
  semimonthlyDays?: string
  end?: string
  installments?: string
}

const INSTALLMENT_PRESETS = [1, 3, 6, 12] as const

const FREQUENCY_ORDER: ReadonlyArray<MovementFrequency> = [
  'once',
  'weekly',
  'semimonthly',
  'biweekly',
  'monthly',
  'semiannual',
  'annual',
  'monthly_buffer',
]

const FREQUENCY_OPTIONS: ReadonlyArray<SelectOption<MovementFrequency>> = FREQUENCY_ORDER.map(
  (frequency) => ({
    value: frequency,
    label: frequencyLabel(frequency),
    detail: frequencyDetail(frequency),
  }),
)

function isValidPaymentDay(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 31
}

export function MovimientoFormSheet({ navigation, route }: MovimientoFormSheetProps) {
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const { upsertRule, deleteRule, recordCardPurchase } = useFinancialActions()
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const existing = state.rules.find((item) => item.id === route.params?.ruleId)
  const draft: MovementDraft | undefined = route.params?.draft
  // Editing an existing rule can still receive scenario values to prefill the
  // edit; the rule id keeps the update in place.
  const initial =
    existing !== undefined && draft !== undefined ? { ...existing, ...draft } : (existing ?? draft)
  const routeTemplate = getMovementTemplate(route.params?.templateId)
  const creditCards = useMemo(
    () => state.debts.filter((d) => d.active && d.kind === 'credit_card'),
    [state.debts],
  )

  const pickerEnabled =
    existing === undefined &&
    draft === undefined &&
    routeTemplate === undefined &&
    route.params?.recurrencePatternKey === undefined
  const [templateId, setTemplateId] = useState<MovementTemplateId | undefined>(routeTemplate?.id)
  const activeTemplate = getMovementTemplate(templateId)
  const [showTemplatePicker, setShowTemplatePicker] = useState(pickerEnabled)

  const [title, setTitle] = useState(initial?.title ?? '')
  const [amount, setAmount] = useState(initial?.amount ?? 0)
  const [kind, setKind] = useState<MovementKind>(initial?.kind ?? 'expense')
  const [frequency, setFrequency] = useState<MovementFrequency>(initial?.frequency ?? 'once')
  const [pocketId, setPocketId] = useState<PocketId>(initial?.pocketId ?? OPERATING_POCKET_ID)
  // Active pockets stay selectable; a rule saved with a pocket that was later
  // archived keeps that pocket in the list so editing never loses it.
  const pocketOptions = useMemo(() => {
    const active = activePockets(state)
    const current = state.pockets.find((pocket) => pocket.id === pocketId)
    if (current?.archived === true && !active.some((pocket) => pocket.id === current.id)) {
      return [...active, current]
    }
    return active
  }, [pocketId, state])
  const effectivePocketId = pocketOptions.some((pocket) => pocket.id === pocketId)
    ? pocketId
    : OPERATING_POCKET_ID
  const [selectedCardId, setSelectedCardId] = useState<string | undefined>(undefined)
  const [installmentsText, setInstallmentsText] = useState('1')
  const [interestFree, setInterestFree] = useState(false)
  const [start, setStart] = useState(initial?.startDateISO ?? todayISO)
  const [end, setEnd] = useState(draft?.endDateISO ?? existing?.endDateISO ?? '')
  const [day, setDay] = useState(
    String(initial?.dayOfMonth ?? Number((initial?.startDateISO ?? todayISO).slice(8, 10))),
  )
  const [semimonthlyDayA, setSemimonthlyDayA] = useState(
    String(existing?.semimonthlyDays?.[0] ?? 15),
  )
  const [semimonthlyDayB, setSemimonthlyDayB] = useState(
    String(existing?.semimonthlyDays?.[1] ?? 30),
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
    'form' | 'frequency' | 'paymentMethod' | 'pocket' | 'startCalendar' | 'endCalendar'
  >('form')
  const [openDateActions, setOpenDateActions] = useState<'start' | 'end' | null>(null)
  const [, setCalendarRevision] = useState(0)
  const savingRef = useRef(false)
  const acceptedPatternKeyRef = useRef<string | undefined>(route.params?.recurrencePatternKey)
  const isTemplate = activeTemplate !== undefined

  const selectTemplate = (template: MovementTemplate) => {
    setTemplateId(template.id)
    setShowTemplatePicker(false)
  }

  const openGenericForm = () => {
    setTemplateId(undefined)
    setShowTemplatePicker(false)
  }

  useLayoutEffect(() => {
    navigation.setOptions({
      onAndroidBackPress: showTemplatePicker
        ? undefined
        : context === 'form'
          ? pickerEnabled
            ? () => setShowTemplatePicker(true)
            : undefined
          : () => setContext('form'),
    })
    return () => navigation.setOptions({ onAndroidBackPress: undefined })
  }, [context, navigation, pickerEnabled, showTemplatePicker])

  const { draftFor, accept } = useRecurrence({ enabled: false })
  const hasMatchingRecurringRule = useMemo(
    () =>
      existing === undefined &&
      draft === undefined &&
      hasActiveRecurringRuleMatch(state.rules, { title, kind }),
    [draft, existing, kind, state.rules, title],
  )
  const recurrenceHint = useRecurrenceHint({
    enabled:
      existing === undefined && draft === undefined && !isTemplate && !hasMatchingRecurringRule,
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
    (frequency === 'monthly' ||
      frequency === 'semiannual' ||
      frequency === 'annual' ||
      frequency === 'monthly_buffer')
  const usesSemimonthly = !isCardPurchase && frequency === 'semimonthly'
  const advancedCount = [
    !isCardPurchase && effectivePocketId !== OPERATING_POCKET_ID,
    category.trim() !== '',
  ].filter(Boolean).length
  const pocketSummary = pocketName(state, effectivePocketId)
  const advancedSummary = isCardPurchase
    ? category.trim() || 'Categoría opcional'
    : `${pocketSummary}${category.trim() ? ` · ${category.trim()}` : ''}`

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
      hapticNotification('success')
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
    const firstPaymentDay = Number(semimonthlyDayA)
    const secondPaymentDay = Number(semimonthlyDayB)
    if (
      usesSemimonthly &&
      (!isValidPaymentDay(firstPaymentDay) ||
        !isValidPaymentDay(secondPaymentDay) ||
        firstPaymentDay === secondPaymentDay)
    ) {
      nextErrors.semimonthlyDays = 'Elige dos días distintos entre 1 y 31.'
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
      pocketId: effectivePocketId,
      startDateISO: start,
      ...(frequency !== 'once' && end ? { endDateISO: end } : {}),
      ...(usesDayOfMonth ? { dayOfMonth: dayNumber } : {}),
      ...(usesSemimonthly
        ? { semimonthlyDays: [firstPaymentDay, secondPaymentDay] as [number, number] }
        : {}),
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
    hapticNotification('success')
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
    if (effectivePocketId === OPERATING_POCKET_ID && suggestion.pocketId) {
      setPocketId(suggestion.pocketId)
    }

    recurrenceHint.markUsed(suggestion.frequency)
  }

  return (
    <SheetFormLayout
      title={
        showTemplatePicker
          ? '¿Qué vas a registrar?'
          : activeTemplate
            ? activeTemplate.formTitle
            : context === 'form'
              ? existing
                ? 'Editar movimiento'
                : 'Nuevo movimiento'
              : context === 'frequency'
                ? 'Repetición'
                : context === 'paymentMethod'
                  ? 'Medio de pago'
                  : context === 'pocket'
                    ? 'Bolsillo'
                    : 'Elegir fecha'
      }
      onClose={() => {
        if (showTemplatePicker || context === 'form') navigation.goBack()
        else setContext('form')
      }}
      rightAction={
        showTemplatePicker ? undefined : context === 'form' ? (
          pickerEnabled ? (
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
              <BackToMovement
                label="Volver a las plantillas"
                onPress={() => setShowTemplatePicker(true)}
              />
              <Button
                variant="icon"
                accessibilityLabel="Cerrar"
                layout={{ width: 38, height: 38 }}
                onPress={() => navigation.goBack()}
                leftIcon={
                  <Icon
                    name="close"
                    resizeMode="contain"
                    layout={{ width: 16, height: 16 }}
                    style={{ tintColor: colors.onSurface }}
                  />
                }
              />
            </View>
          ) : undefined
        ) : (
          <BackToMovement onPress={() => setContext('form')} />
        )
      }
      footer={
        context === 'form' && !showTemplatePicker && !isTemplate ? (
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
      {showTemplatePicker ? (
        <EnteringView>
          <TemplatePicker
            templates={MOVEMENT_TEMPLATES}
            onSelect={selectTemplate}
            onOther={openGenericForm}
          />
        </EnteringView>
      ) : activeTemplate ? (
        <EnteringView key={activeTemplate.id}>
          <MovementTemplateForm
            key={activeTemplate.id}
            template={activeTemplate}
            onSaved={() => {
              hapticNotification('success')
              navigation.goBack()
            }}
          />
        </EnteringView>
      ) : context === 'frequency' ? (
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
            ...pocketOptions.map((pocket) => {
              const masked = maskedPocketAccountRef(pocket)
              const baseDetail =
                pocket.id === OPERATING_POCKET_ID ? 'Descuenta saldo hoy' : 'Descuenta del bolsillo'
              return {
                value: `pocket:${pocket.id}`,
                label: pocket.name,
                detail: masked ? `${masked} · ${baseDetail}` : baseDetail,
              }
            }),
            ...creditCards.map((card) => ({
              value: `card:${card.id}`,
              label: `Tarjeta · ${card.name}`,
              detail: `Corte día ${card.cutoffDay} · Pago día ${card.paymentDay}`,
            })),
          ]}
          value={selectedCardId ? `card:${selectedCardId}` : `pocket:${effectivePocketId}`}
          onSelect={(choice) => {
            if (choice.startsWith('card:')) {
              setSelectedCardId(choice.slice(5))
            } else {
              setSelectedCardId(undefined)
              setPocketId(choice.slice('pocket:'.length))
            }
            setContext('form')
          }}
        />
      ) : context === 'pocket' ? (
        <FrequencyPicker<PocketId>
          key="pocket"
          options={pocketOptions.map((pocket) => {
            const masked = maskedPocketAccountRef(pocket)
            const baseDetail =
              pocket.id === OPERATING_POCKET_ID ? 'Descuenta saldo hoy' : 'Descuenta del bolsillo'
            return {
              value: pocket.id,
              label: pocket.name,
              detail: masked ? `${masked} · ${baseDetail}` : baseDetail,
            }
          })}
          value={effectivePocketId}
          onSelect={(nextPocketId) => {
            setPocketId(nextPocketId)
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
            accessibilityIdentifier="movement-amount"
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
                  : pocketName(state, effectivePocketId)
              }
              icon="debts"
              onPress={() => setContext('paymentMethod')}
            />
          ) : null}

          {isCardPurchase ? (
            <View layout={{ gap: spacing.sm }}>
              <TextField
                label="Cuotas"
                value={installmentsText}
                keyboardType="numeric"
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
              icon="repeat"
              onPress={() => setContext('frequency')}
            />
          )}

          {usesSemimonthly ? (
            <View layout={{ gap: spacing.sm }}>
              <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
                <View layout={{ flex: 1 }}>
                  <TextField
                    label="Primer pago"
                    value={semimonthlyDayA}
                    keyboardType="numeric"
                    placeholder="15"
                    accessibilityLabel="Día del primer pago, entre 1 y 31"
                    onBeforeTextChange={handleBeforeDayChange}
                    onChangeText={(nextText) => {
                      setSemimonthlyDayA(nextText)
                      if (errors.semimonthlyDays) {
                        setErrors((prev) => ({ ...prev, semimonthlyDays: undefined }))
                      }
                    }}
                    quickActions={[15, 30].map((value) => ({
                      label: String(value),
                      active: semimonthlyDayA === String(value),
                      onPress: () => {
                        setSemimonthlyDayA(String(value))
                        setErrors((prev) => ({ ...prev, semimonthlyDays: undefined }))
                      },
                    }))}
                  />
                </View>
                <View layout={{ flex: 1 }}>
                  <TextField
                    label="Segundo pago"
                    value={semimonthlyDayB}
                    keyboardType="numeric"
                    placeholder="30"
                    accessibilityLabel="Día del segundo pago, entre 1 y 31"
                    onBeforeTextChange={handleBeforeDayChange}
                    onChangeText={(nextText) => {
                      setSemimonthlyDayB(nextText)
                      if (errors.semimonthlyDays) {
                        setErrors((prev) => ({ ...prev, semimonthlyDays: undefined }))
                      }
                    }}
                    quickActions={[15, 30].map((value) => ({
                      label: String(value),
                      active: semimonthlyDayB === String(value),
                      onPress: () => {
                        setSemimonthlyDayB(String(value))
                        setErrors((prev) => ({ ...prev, semimonthlyDays: undefined }))
                      },
                    }))}
                  />
                </View>
              </View>
              {errors.semimonthlyDays ? (
                <Text
                  color={colors.error}
                  fontSize={typography.bodySm.fontSize}
                  fontWeight={typography.bodySm.fontWeight}
                  lineHeight={typography.bodySm.lineHeight}
                >
                  {errors.semimonthlyDays}
                </Text>
              ) : null}
            </View>
          ) : null}

          {!isCardPurchase && frequency !== 'once' ? (
            <>
              {usesDayOfMonth ? (
                <TextField
                  label="Día del mes"
                  value={day}
                  keyboardType="numeric"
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
              <MovementContextRow
                label="Bolsillo"
                value={pocketName(state, effectivePocketId)}
                icon="wallet"
                onPress={() => setContext('pocket')}
              />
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
