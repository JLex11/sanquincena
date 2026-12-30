import { Text, type TextInputRef, View } from 'nitro-ui-renderer'
import { useCallback, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import {
  Button,
  DangerAction,
  EnteringView,
  SegmentedControl,
  SheetFormLayout,
  sanitizeDayInput,
  sanitizeDecimalInput,
  TextField,
} from '../../components/ui'
import { FormRow } from '../../components/ui/FormRow'
import { PlanAmount, PlanLine } from '../../components/ui/PlanSummary'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { generateDebtSchedule } from '../../domain/amortization'
import { activeCardPlans, planMonthlyRate } from '../../domain/cardBilling'
import {
  DEBT_CARD_PRESETS,
  type DebtCardPreset,
  debtCardPresetForIndex,
  resolveDebtCardPreset,
  resolveDebtCardPresetId,
} from '../../domain/debtCardPresets'
import { formatCOP } from '../../domain/format'
import type { CardPaymentStrategy, Debt, DebtColorPreset, DebtKind } from '../../domain/types'
import { hapticNotification } from '../../native/haptics'
import type {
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
import { useSheetDraft } from '../useSheetDraft'
import { DebtCard } from './DebtCard'
import { cardStrategyForSave, debtFormDays, debtFormRate, ratePercentText } from './debtFormTerms'
import { usePartyActions } from './usePartyActions'

export interface DeudaFormSheetProps {
  navigation: StackNavigationProp<RootStackParamList, 'DeudaFormSheet'>
  route: ScreenRouteProp<RootStackParamList, 'DeudaFormSheet'>
}

interface FormErrors {
  name?: string
  cardLast4?: string
  balance?: string
  monthlyPayment?: string
  annualRate?: string
  cutoffDay?: string
  paymentDay?: string
}

function ColorSwatch({
  preset,
  selected,
  onSelect,
}: {
  preset: DebtCardPreset
  selected: boolean
  onSelect: () => void
}) {
  const { colors, radii } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress: onSelect })
  useAccessibility(viewRef, `Color ${preset.label}`, 'button', true, selected, onSelect)
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      layout={{
        width: 52,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
        ...hairlineBorderLayout(2),
      }}
      style={{
        background: preset.base,
        cornerRadius: radii.md,
        ...hairlineBorderStyle(colors, selected ? colors.primary : 'transparent'),
      }}
    >
      {selected ? (
        <Icon
          name="check"
          resizeMode="contain"
          layout={{ width: 18, height: 18 }}
          style={{ tintColor: preset.onColor }}
        />
      ) : null}
    </View>
  )
}
export function DeudaFormSheet({ navigation, route }: DeudaFormSheetProps) {
  const debtId = route.params?.debtId
  const prefill = route.params?.prefill
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const { upsertDebt, deleteDebt } = useFinancialActions()
  const { colors, fonts, spacing, typography, radii } = useTheme()

  const existing = useMemo(
    () => (debtId ? state.debts.find((d) => d.id === debtId) : undefined),
    [state.debts, debtId],
  )

  const [name, setName] = useState<string>(() => existing?.name ?? prefill?.name ?? '')
  const [creditor, setCreditor] = useState(existing?.creditor ?? '')
  const creditorActions = usePartyActions(state, creditor, setCreditor)
  const advanced = useExperience() === 'advanced'
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [kind, setKind] = useState<DebtKind>(() => existing?.kind ?? 'loan')
  const [colorPresetId, setColorPresetId] = useState<DebtColorPreset>(() => {
    if (existing) {
      const existingIndex = state.debts.findIndex((d) => d.id === existing.id)
      return resolveDebtCardPresetId(existing, existingIndex >= 0 ? existingIndex : undefined)
    }
    return debtCardPresetForIndex(state.debts.length).id
  })
  const [paymentStrategy, setPaymentStrategy] = useState<CardPaymentStrategy>(
    () => existing?.paymentStrategy ?? 'fixed',
  )
  const [cardLast4Text, setCardLast4Text] = useState<string>(() => existing?.cardLast4 ?? '')
  const [balance, setBalance] = useState<number>(() => existing?.balance ?? prefill?.balance ?? 0)
  const [monthlyPayment, setMonthlyPayment] = useState<number>(
    () => existing?.monthlyPayment ?? prefill?.monthlyPayment ?? 0,
  )
  const [monthlyManagementFee, setMonthlyManagementFee] = useState<number>(
    () => existing?.monthlyManagementFee ?? 0,
  )
  const [monthlyInsuranceFee, setMonthlyInsuranceFee] = useState<number>(
    () => existing?.monthlyInsuranceFee ?? 0,
  )
  const originalRate = existing?.annualRateEA ?? prefill?.annualRateEA
  const [annualRateText, setAnnualRateText] = useState(() => ratePercentText(originalRate))
  const [cutoffDayText, setCutoffDayText] = useState<string>(() =>
    existing?.kind === 'credit_card' ? String(existing.cutoffDay) : '',
  )
  const [paymentDayText, setPaymentDayText] = useState<string>(() =>
    existing ? String(existing.paymentDay) : '',
  )
  const [errors, setErrors] = useState<FormErrors>({})
  const { recovery, clearDraft } = useSheetDraft(
    debtId ? `deuda:editar:${debtId}` : `deuda:nueva:${JSON.stringify(prefill ?? {})}`,
    {
      name,
      creditor,
      kind,
      colorPresetId,
      paymentStrategy,
      cardLast4Text,
      balance,
      monthlyPayment,
      monthlyManagementFee,
      monthlyInsuranceFee,
      annualRateText,
      cutoffDayText,
      paymentDayText,
    },
    (saved) => {
      setName(saved.name)
      setCreditor(saved.creditor ?? existing?.creditor ?? '')
      setKind(saved.kind)
      setColorPresetId(saved.colorPresetId)
      setPaymentStrategy(saved.paymentStrategy)
      setCardLast4Text(saved.cardLast4Text)
      setBalance(saved.balance)
      setMonthlyPayment(saved.monthlyPayment)
      setMonthlyManagementFee(saved.monthlyManagementFee ?? 0)
      setMonthlyInsuranceFee(saved.monthlyInsuranceFee ?? 0)
      setAnnualRateText(saved.annualRateText)
      setCutoffDayText(saved.cutoffDayText)
      setPaymentDayText(saved.paymentDayText)
      setOptionsOpen(
        Boolean(
          saved.cardLast4Text ||
            saved.annualRateText ||
            (saved.monthlyManagementFee ?? 0) > 0 ||
            (saved.monthlyInsuranceFee ?? 0) > 0 ||
            saved.paymentStrategy !== 'fixed',
        ),
      )
      setErrors({})
    },
  )
  const refs = {
    name: useRef<TextInputRef | null>(null),
    cardLast4: useRef<TextInputRef | null>(null),
    balance: useRef<MoneyInputHandle | null>(null),
    monthlyPayment: useRef<MoneyInputHandle | null>(null),
    annualRate: useRef<TextInputRef | null>(null),
    cutoffDay: useRef<TextInputRef | null>(null),
    paymentDay: useRef<TextInputRef | null>(null),
  }

  const handleBeforeRateChange = useCallback(
    (edit: { text: string; proposedText: string }) =>
      sanitizeDecimalInput(edit.text, edit.proposedText),
    [],
  )

  const handleBeforeDayChange = useCallback(
    (edit: { proposedText: string }) => sanitizeDayInput(edit.proposedText),
    [],
  )

  const parsedRateValue = debtFormRate(annualRateText, originalRate)
  const { cutoffDay, paymentDay } = debtFormDays(
    kind,
    paymentDayText,
    cutoffDayText,
    existing?.cutoffDay,
  )
  const showOptions = advanced || optionsOpen

  const requiresFixedPayment = kind === 'loan' || paymentStrategy === 'fixed'

  const schedulePreview = useMemo(() => {
    if (
      balance <= 0 ||
      parsedRateValue === null ||
      paymentDay === null ||
      cutoffDay === null ||
      (requiresFixedPayment && monthlyPayment <= 0)
    )
      return null
    const draft: Debt = {
      id: existing?.id ?? 'preview',
      name: name.trim() || 'Deuda',
      kind,
      balance,
      monthlyPayment,
      annualRateEA: parsedRateValue,
      ...(monthlyManagementFee > 0 ? { monthlyManagementFee } : {}),
      ...(monthlyInsuranceFee > 0 ? { monthlyInsuranceFee } : {}),
      cutoffDay,
      paymentDay,
      active: true,
      extraPayments: existing?.extraPayments ?? [],
      ...(kind === 'credit_card'
        ? {
            paymentStrategy,
            minimumTermMonths: existing?.minimumTermMonths,
            currentStatementOverride: existing?.currentStatementOverride,
          }
        : {}),
      ...(kind === 'credit_card' && existing?.installmentPlans
        ? { installmentPlans: existing.installmentPlans }
        : {}),
    }
    return generateDebtSchedule(
      draft,
      existing ? (existing.scheduleStartDateISO ?? state.anchorDateISO) : todayISO,
      240,
    )
  }, [
    balance,
    monthlyPayment,
    monthlyManagementFee,
    monthlyInsuranceFee,
    parsedRateValue,
    requiresFixedPayment,
    cutoffDay,
    paymentDay,
    existing,
    name,
    kind,
    paymentStrategy,
    todayISO,
    state.anchorDateISO,
  ])

  function validate() {
    const nextErrors: FormErrors = {}
    if (!name.trim()) nextErrors.name = 'Escribe el nombre de esta deuda.'
    if (kind === 'credit_card' && cardLast4Text !== '' && !/^\d{4}$/.test(cardLast4Text)) {
      nextErrors.cardLast4 = 'Escribe los 4 dígitos o deja este campo vacío.'
    }
    if (!Number.isFinite(balance) || balance <= 0)
      nextErrors.balance = 'El saldo debe ser mayor a $0.'
    if (requiresFixedPayment && (!Number.isFinite(monthlyPayment) || monthlyPayment <= 0)) {
      nextErrors.monthlyPayment = 'La cuota mensual debe ser mayor a $0.'
    }
    if (parsedRateValue === null) nextErrors.annualRate = 'Ingresa un porcentaje entre 0 y 1.000.'
    if (kind === 'credit_card' && cutoffDay === null) {
      nextErrors.cutoffDay = 'Día entre 1 y 31.'
    }
    if (paymentDay === null) {
      nextErrors.paymentDay = 'Día entre 1 y 31.'
    }
    const first = Object.keys(nextErrors)[0] as keyof FormErrors | undefined
    if (!first) return true
    hapticNotification('warning')
    if (nextErrors.annualRate || nextErrors.cardLast4) setOptionsOpen(true)
    setErrors(nextErrors)
    requestAnimationFrame(() => refs[first].current?.focus())
    return false
  }
  const submittingRef = useRef(false)
  const handleSave = () => {
    if (submittingRef.current) return
    if (!validate() || parsedRateValue === null || paymentDay === null || cutoffDay === null) return
    submittingRef.current = true
    const trimmedName = name.trim()
    const trimmedLast4 = cardLast4Text.trim()
    try {
      upsertDebt({
        ...(existing ? { id: existing.id } : {}),
        name: trimmedName,
        creditor: creditor.trim(),
        kind,
        balance,
        monthlyPayment: requiresFixedPayment ? monthlyPayment : 0,
        annualRateEA: parsedRateValue,
        ...(monthlyManagementFee > 0 ? { monthlyManagementFee } : {}),
        ...(monthlyInsuranceFee > 0 ? { monthlyInsuranceFee } : {}),
        cutoffDay,
        paymentDay,
        colorPreset: colorPresetId,
        ...(kind === 'credit_card' ? cardStrategyForSave(paymentStrategy, existing) : {}),
        ...(kind === 'credit_card' && /^\d{4}$/.test(trimmedLast4)
          ? { cardLast4: trimmedLast4 }
          : {}),
      })
    } catch {
      submittingRef.current = false
      hapticNotification('error')
      return
    }
    hapticNotification('success')
    clearDraft()
    navigation.goBack()
  }

  const firstMonthRow = schedulePreview?.rows[0]
  const preview = (
    <DebtCard
      compact
      name={name.trim() || 'Deuda'}
      kind={kind}
      balance={balance}
      cutoffDay={cutoffDay ?? 0}
      paymentDay={paymentDay ?? 0}
      status={
        existing && balance <= 0
          ? 'saldada'
          : schedulePreview?.negativeAmortization
            ? 'no_amortiza'
            : 'activa'
      }
      preset={resolveDebtCardPreset({ colorPreset: colorPresetId })}
    />
  )
  const [showCard, setShowCard] = useState(false)
  const [editName, setEditName] = useState(!name)
  const [editRate, setEditRate] = useState(!annualRateText)
  const [editPayment, setEditPayment] = useState(!monthlyPayment)
  const interestSummary =
    parsedRateValue === null
      ? 'Revisa la tasa'
      : parsedRateValue === 0
        ? existing && activeCardPlans(existing).some((plan) => planMonthlyRate(plan, 0) > 0)
          ? 'Solo intereses de compras en cuotas'
          : 'Cálculo sin intereses'
        : `${annualRateText} % anual`
  const cardMethod =
    paymentStrategy === 'fixed'
      ? 'Cuota fija'
      : paymentStrategy === 'full_cycle'
        ? 'Pago total'
        : 'Mínimo estimado'
  return (
    <SheetFormLayout
      wide
      footerPlacement="adaptive"
      title={existing ? 'Editar deuda' : 'Nueva deuda'}
      recovery={recovery}
      onClose={() => navigation.goBack()}
      footer={
        <Button
          fullWidth
          title={existing ? 'Guardar cambios' : 'Guardar deuda'}
          onPress={handleSave}
        />
      }
    >
      {firstMonthRow &&
      (!requiresFixedPayment || advanced || firstMonthRow.payment !== monthlyPayment) ? (
        <PlanAmount label="Próxima cuota estimada" value={formatCOP(firstMonthRow.payment)} />
      ) : null}
      <View layout={{ gap: spacing.md }}>
        {!existing?.installmentPlans?.length && !existing?.currentStatementOverride ? (
          <SegmentedControl<DebtKind>
            fullWidth
            variant="inset"
            options={[
              { value: 'loan', label: 'Préstamo' },
              { value: 'credit_card', label: 'Tarjeta' },
            ]}
            value={kind}
            onChange={(value) => {
              setKind(value)
              setErrors({})
            }}
          />
        ) : null}
        <FormRow
          gap={spacing.md}
          first={
            !editName && !errors.name && name ? (
              <PlanLine
                title={name}
                subtitle="Nombre de la deuda"
                icon={kind === 'credit_card' ? 'debts' : /moto/i.test(name) ? 'moto' : 'bank'}
                onPress={() => setEditName(true)}
              />
            ) : (
              <TextField
                label={kind === 'loan' ? 'Nombre de la deuda' : 'Nombre de la tarjeta'}
                inputRef={refs.name}
                value={name}
                placeholder={kind === 'loan' ? 'Ej. Préstamo para estudios' : 'Ej. Tarjeta Nu'}
                onChangeText={(nextText) => {
                  setName(nextText)
                  if (errors.name) {
                    setErrors((prev) => ({ ...prev, name: undefined }))
                  }
                }}
                error={errors.name}
              />
            )
          }
          second={
            <MoneyInput
              label="¿Cuánto debes hoy?"
              ref={refs.balance}
              value={balance}
              initialEmptyIfZero={
                !existing && !(typeof prefill?.balance === 'number' && prefill.balance > 0)
              }
              onChangeValue={(value) => {
                setBalance(value)
                if (errors.balance) {
                  setErrors((prev) => ({ ...prev, balance: undefined }))
                }
              }}
              error={errors.balance}
            />
          }
        />

        <TextField
          label="¿A quién le debes? (opcional)"
          accessibilityLabel="¿A quién le debes?"
          placeholder="Persona o entidad"
          value={creditor}
          onChangeText={setCreditor}
          quickActions={creditorActions}
          quickActionLabel="Elegir"
        />
        <FormRow
          gap={spacing.md}
          first={
            requiresFixedPayment ? (
              !editPayment && !errors.monthlyPayment && monthlyPayment > 0 ? (
                <PlanLine
                  title="Cuota mensual"
                  value={formatCOP(monthlyPayment)}
                  icon="receivable"
                  onPress={() => setEditPayment(true)}
                />
              ) : (
                <MoneyInput
                  label={
                    kind === 'credit_card' && existing?.installmentPlans?.length
                      ? 'Cuota sin compras a plazos'
                      : 'Cuota mensual'
                  }
                  initialEmptyIfZero
                  ref={refs.monthlyPayment}
                  value={monthlyPayment}
                  onChangeValue={(value) => {
                    setMonthlyPayment(value)
                    if (errors.monthlyPayment) {
                      setErrors((prev) => ({ ...prev, monthlyPayment: undefined }))
                    }
                  }}
                  error={errors.monthlyPayment}
                />
              )
            ) : (
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
              >
                {paymentStrategy === 'full_cycle'
                  ? 'Pagarás el saldo facturado en la próxima fecha de pago.'
                  : 'El pago mínimo es una estimación. Confírmalo en tu extracto.'}
              </Text>
            )
          }
          second={
            <View layout={{ gap: spacing.sm }}>
              <TextField
                label="Día de pago"
                inputRef={refs.paymentDay}
                value={paymentDayText}
                keyboardType="numeric"
                placeholder="Ej. 28"
                accessibilityLabel="Día de pago, entre 1 y 31"
                onBeforeTextChange={handleBeforeDayChange}
                onChangeText={(value) => {
                  setPaymentDayText(value)
                  setErrors((prev) => ({ ...prev, paymentDay: undefined }))
                }}
                error={errors.paymentDay}
              />
              {kind === 'credit_card' ? (
                <TextField
                  label="Día de corte"
                  inputRef={refs.cutoffDay}
                  value={cutoffDayText}
                  keyboardType="numeric"
                  placeholder="Ej. 15"
                  hint="En tu extracto, es el día en que cierra el periodo de compras."
                  accessibilityLabel="Día de corte, entre 1 y 31"
                  onBeforeTextChange={handleBeforeDayChange}
                  onChangeText={(value) => {
                    setCutoffDayText(value)
                    setErrors((prev) => ({ ...prev, cutoffDay: undefined }))
                  }}
                  error={errors.cutoffDay}
                />
              ) : null}
            </View>
          }
        />
        {!advanced ? (
          <PlanLine
            icon="percent"
            title={kind === 'credit_card' ? 'Intereses y forma de pago' : 'Intereses y opciones'}
            subtitle={
              showOptions
                ? undefined
                : kind === 'credit_card'
                  ? `${cardMethod} · ${interestSummary}`
                  : interestSummary
            }
            expanded={optionsOpen}
            onPress={() => setOptionsOpen(!optionsOpen)}
          />
        ) : null}
        {showOptions ? (
          <EnteringView key="debt-options" layout={{ gap: spacing.md }}>
            {kind === 'credit_card' ? (
              <View layout={{ gap: spacing.xs }}>
                <Text
                  color={colors.onSurface}
                  fontSize={typography.labelMd.fontSize}
                  lineHeight={typography.labelMd.lineHeight}
                  fontWeight={typography.labelMd.fontWeight}
                >
                  ¿Cómo pagarás la tarjeta?
                </Text>
                <SegmentedControl<CardPaymentStrategy>
                  fullWidth
                  variant="inset"
                  options={[
                    { value: 'fixed', label: 'Cuota fija' },
                    { value: 'minimum_estimated', label: 'Mínimo' },
                    { value: 'full_cycle', label: 'Pago total' },
                  ]}
                  value={paymentStrategy}
                  onChange={(nextStrategy) => {
                    setPaymentStrategy(nextStrategy)
                    if (errors.monthlyPayment) {
                      setErrors((prev) => ({ ...prev, monthlyPayment: undefined }))
                    }
                  }}
                />
              </View>
            ) : null}
            {!editRate && !errors.annualRate && annualRateText ? (
              <PlanLine
                title="Tasa efectiva anual"
                value={`${annualRateText} %`}
                icon="percent"
                onPress={() => setEditRate(true)}
              />
            ) : (
              <TextField
                label="Tasa efectiva anual (opcional)"
                inputRef={refs.annualRate}
                value={annualRateText}
                keyboardType="decimal"
                placeholder="Ej. 26.8"
                suffix="%"
                hint="Usa la tasa E.A. del extracto. En blanco, el cálculo no incluye intereses."
                accessibilityLabel="Tasa efectiva anual en porcentaje"
                onBeforeTextChange={handleBeforeRateChange}
                onChangeText={(nextText) => {
                  setAnnualRateText(nextText)
                  if (errors.annualRate) {
                    setErrors((prev) => ({ ...prev, annualRate: undefined }))
                  }
                }}
                error={errors.annualRate}
              />
            )}
            {kind === 'credit_card' ? (
              <TextField
                label="Últimos 4 dígitos (opcional)"
                inputRef={refs.cardLast4}
                error={errors.cardLast4}
                value={cardLast4Text}
                keyboardType="numeric"
                placeholder="Ej. 1234"
                accessibilityLabel="Últimos 4 dígitos de la tarjeta"
                onBeforeTextChange={(edit) => edit.proposedText.replace(/[^\d]/g, '').slice(0, 4)}
                onChangeText={(value) => {
                  setCardLast4Text(value)
                  if (errors.cardLast4) setErrors((prev) => ({ ...prev, cardLast4: undefined }))
                }}
              />
            ) : null}
            <View layout={{ paddingTop: spacing.xs }}>
              <FormRow
                gap={spacing.md}
                first={
                  <MoneyInput
                    label="Cuota de manejo mensual (opcional)"
                    initialEmptyIfZero
                    value={monthlyManagementFee}
                    onChangeValue={setMonthlyManagementFee}
                  />
                }
                second={
                  <MoneyInput
                    label="Seguro mensual (opcional)"
                    initialEmptyIfZero
                    value={monthlyInsuranceFee}
                    onChangeValue={setMonthlyInsuranceFee}
                  />
                }
              />
            </View>
          </EnteringView>
        ) : null}
        {schedulePreview &&
        firstMonthRow &&
        (schedulePreview.negativeAmortization ||
          (showOptions && (parsedRateValue || firstMonthRow.interest))) ? (
          <View
            layout={{ padding: spacing.md }}
            style={{
              background: schedulePreview.negativeAmortization
                ? colors.warningContainer
                : colors.primaryContainer,
              cornerRadius: radii.md,
            }}
          >
            <View layout={{ gap: spacing.xs }}>
              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing.sm,
                }}
              >
                <Text
                  color={
                    schedulePreview.negativeAmortization
                      ? colors.onWarningContainer
                      : colors.onPrimaryContainer
                  }
                  fontSize={typography.labelMd.fontSize}
                  lineHeight={typography.labelMd.lineHeight}
                  fontWeight={typography.labelMd.fontWeight}
                >
                  {schedulePreview.negativeAmortization
                    ? 'La deuda puede aumentar'
                    : 'Estimación de pago'}
                </Text>
                {!schedulePreview.negativeAmortization ? (
                  <Text
                    color={colors.onPrimaryContainer}
                    fontSize={typography.labelSm.fontSize}
                    lineHeight={typography.labelSm.lineHeight}
                    fontWeight="semibold"
                  >
                    {schedulePreview.payoffMonths !== null
                      ? `${schedulePreview.payoffMonths} ${schedulePreview.payoffMonths === 1 ? 'mes' : 'meses'}`
                      : '+240 meses'}
                  </Text>
                ) : null}
              </View>
              <Text
                color={
                  schedulePreview.negativeAmortization
                    ? colors.onWarningContainer
                    : colors.onPrimaryContainer
                }
                font={fonts.tabularRegular}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                {schedulePreview.negativeAmortization
                  ? `Los intereses del primer mes son ${formatCOP(firstMonthRow.interest)}. Con esta cuota la deuda no baja.`
                  : `El primer mes pagarías ${formatCOP(firstMonthRow.interest)} en intereses y reducirías tu deuda en ${formatCOP(firstMonthRow.principal)}.`}
              </Text>
            </View>
          </View>
        ) : null}
        {showOptions ? (
          <EnteringView key="debt-color" layout={{ gap: spacing.md }}>
            <PlanLine
              icon="debts"
              title="Elegir color"
              expanded={showCard}
              onPress={() => setShowCard(!showCard)}
            />
            {showCard ? (
              <EnteringView key="debt-color-options" layout={{ gap: spacing.md }}>
                {cutoffDay && paymentDay ? preview : null}
                <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                  {DEBT_CARD_PRESETS.map((preset) => (
                    <ColorSwatch
                      key={preset.id}
                      preset={preset}
                      selected={preset.id === colorPresetId}
                      onSelect={() => setColorPresetId(preset.id)}
                    />
                  ))}
                </View>
              </EnteringView>
            ) : null}
          </EnteringView>
        ) : null}
        {existing ? (
          <View layout={{ gap: spacing.sm }}>
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              Al eliminar la deuda se borrarán su cronograma y el historial de abonos.
            </Text>
            <DangerAction
              title="Eliminar deuda"
              onConfirm={() => {
                deleteDebt(existing.id)
                clearDraft()
                navigation.goBack()
              }}
            />
          </View>
        ) : null}
      </View>
    </SheetFormLayout>
  )
}
