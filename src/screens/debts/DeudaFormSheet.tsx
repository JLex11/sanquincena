import { Text, type TextInputRef, View } from 'nitro-ui-renderer'
import { useCallback, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import {
  Button,
  DangerAction,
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
import {
  DEBT_CARD_PRESETS,
  type DebtCardPreset,
  debtCardPresetForIndex,
  resolveDebtCardPreset,
  resolveDebtCardPresetId,
} from '../../domain/debtCardPresets'
import { formatCOP } from '../../domain/format'
import type { CardPaymentStrategy, Debt, DebtColorPreset, DebtKind } from '../../domain/types'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialActions, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../theme/tokens'
import { useSheetDraft } from '../useSheetDraft'
import { DebtCard } from './DebtCard'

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
          style={{ tintColor: '#FFFFFF' }}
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
  const [kind, setKind] = useState<DebtKind>(() => existing?.kind ?? 'credit_card')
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
  const [annualRateText, setAnnualRateText] = useState<string>(() =>
    existing ? Number((existing.annualRateEA * 100).toFixed(2)).toString() : '',
  )
  const [cutoffDayText, setCutoffDayText] = useState<string>(() =>
    existing ? String(existing.cutoffDay) : '15',
  )
  const [paymentDayText, setPaymentDayText] = useState<string>(() =>
    existing ? String(existing.paymentDay) : '28',
  )
  const [errors, setErrors] = useState<FormErrors>({})
  const { recovery, clearDraft } = useSheetDraft(
    debtId ? `deuda:editar:${debtId}` : `deuda:nueva:${JSON.stringify(prefill ?? {})}`,
    {
      name,
      kind,
      colorPresetId,
      paymentStrategy,
      cardLast4Text,
      balance,
      monthlyPayment,
      annualRateText,
      cutoffDayText,
      paymentDayText,
    },
    (saved) => {
      setName(saved.name)
      setKind(saved.kind)
      setColorPresetId(saved.colorPresetId)
      setPaymentStrategy(saved.paymentStrategy)
      setCardLast4Text(saved.cardLast4Text)
      setBalance(saved.balance)
      setMonthlyPayment(saved.monthlyPayment)
      setAnnualRateText(saved.annualRateText)
      setCutoffDayText(saved.cutoffDayText)
      setPaymentDayText(saved.paymentDayText)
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

  const parsedRateValue = useMemo(() => {
    const val = Number.parseFloat(annualRateText.replace(',', '.'))
    return annualRateText.trim() !== '' && Number.isFinite(val) && val >= 0 && val <= 1000
      ? val
      : null
  }, [annualRateText])

  const requiresFixedPayment = kind === 'loan' || paymentStrategy === 'fixed'

  const schedulePreview = useMemo(() => {
    if (balance <= 0 || parsedRateValue === null || (requiresFixedPayment && monthlyPayment <= 0)) {
      return null
    }
    const cutoff = Number.parseInt(cutoffDayText, 10)
    const payment = Number.parseInt(paymentDayText, 10)
    const draft: Debt = {
      id: existing?.id ?? 'preview',
      name: name.trim() || 'Deuda',
      kind,
      balance,
      monthlyPayment,
      annualRateEA: parsedRateValue / 100,
      cutoffDay: Number.isInteger(cutoff) && cutoff >= 1 && cutoff <= 31 ? cutoff : 15,
      paymentDay: Number.isInteger(payment) && payment >= 1 && payment <= 31 ? payment : 28,
      active: true,
      extraPayments: existing?.extraPayments ?? [],
      ...(kind === 'credit_card' ? { paymentStrategy } : {}),
      ...(kind === 'credit_card' && existing?.installmentPlans
        ? { installmentPlans: existing.installmentPlans }
        : {}),
    }
    return generateDebtSchedule(draft, todayISO, 240)
  }, [
    balance,
    monthlyPayment,
    parsedRateValue,
    requiresFixedPayment,
    cutoffDayText,
    paymentDayText,
    existing,
    name,
    kind,
    paymentStrategy,
    todayISO,
  ])

  const cutoffDay = Number(cutoffDayText)
  const paymentDay = Number(paymentDayText)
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
    if (parsedRateValue === null) nextErrors.annualRate = 'Ingresa una tasa entre 0 y 1000% E.A.'
    if (!Number.isInteger(cutoffDay) || cutoffDay < 1 || cutoffDay > 31) {
      nextErrors.cutoffDay = 'Día entre 1 y 31.'
    }
    if (!Number.isInteger(paymentDay) || paymentDay < 1 || paymentDay > 31) {
      nextErrors.paymentDay = 'Día entre 1 y 31.'
    }
    const first = Object.keys(nextErrors)[0] as keyof FormErrors | undefined
    if (!first) return true
    setErrors(nextErrors)
    requestAnimationFrame(() => refs[first].current?.focus())
    return false
  }
  const handleSave = () => {
    if (!validate() || parsedRateValue === null) return
    const parsedRate = parsedRateValue
    const trimmedName = name.trim()
    const trimmedLast4 = cardLast4Text.trim()
    upsertDebt({
      ...(existing ? { id: existing.id } : {}),
      name: trimmedName,
      kind,
      balance,
      monthlyPayment: requiresFixedPayment ? monthlyPayment : 0,
      annualRateEA: parsedRate / 100,
      cutoffDay,
      paymentDay,
      colorPreset: colorPresetId,
      ...(kind === 'credit_card' ? { paymentStrategy } : {}),
      ...(kind === 'credit_card' && /^\d{4}$/.test(trimmedLast4)
        ? { cardLast4: trimmedLast4 }
        : {}),
    })
    clearDraft()
    navigation.goBack()
  }

  const parsedPreviewCutoff = Number.parseInt(cutoffDayText, 10)
  const previewCutoffDay =
    Number.isInteger(parsedPreviewCutoff) && parsedPreviewCutoff >= 1 && parsedPreviewCutoff <= 31
      ? parsedPreviewCutoff
      : 15
  const parsedPreviewPayment = Number.parseInt(paymentDayText, 10)
  const previewPaymentDay =
    Number.isInteger(parsedPreviewPayment) &&
    parsedPreviewPayment >= 1 &&
    parsedPreviewPayment <= 31
      ? parsedPreviewPayment
      : 28

  const firstMonthRow = schedulePreview?.rows[0]
  const preview = (
    <DebtCard
      compact
      name={name.trim() || 'Deuda'}
      kind={kind}
      balance={balance}
      cutoffDay={previewCutoffDay}
      paymentDay={previewPaymentDay}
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
  const [editDays, setEditDays] = useState(!paymentDayText || !cutoffDayText)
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
      <PlanAmount
        label={requiresFixedPayment ? 'Cuota mensual' : 'Próxima cuota estimada'}
        value={formatCOP(firstMonthRow?.payment ?? (requiresFixedPayment ? monthlyPayment : 0))}
      />
      <View layout={{ gap: spacing.md }}>
        <SegmentedControl<DebtKind>
          fullWidth
          variant="inset"
          options={[
            { value: 'loan', label: 'Préstamo' },
            { value: 'credit_card', label: 'Tarjeta' },
          ]}
          value={kind}
          onChange={setKind}
        />
        <FormRow
          gap={spacing.md}
          first={
            <>
              {!editName && !errors.name && name ? (
                <PlanLine
                  title={name}
                  subtitle="Nombre de la deuda"
                  icon={kind === 'credit_card' ? 'debts' : /moto/i.test(name) ? 'moto' : 'bank'}
                  onPress={() => setEditName(true)}
                />
              ) : (
                <TextField
                  label="Nombre *"
                  inputRef={refs.name}
                  value={name}
                  placeholder="Ej. Tarjeta Nu o Crédito libre"
                  onChangeText={(nextText) => {
                    setName(nextText)
                    if (errors.name) {
                      setErrors((prev) => ({ ...prev, name: undefined }))
                    }
                  }}
                  error={errors.name}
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
            </>
          }
          second={
            <MoneyInput
              label="Saldo actual *"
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

        {kind === 'credit_card' ? (
          <View layout={{ gap: spacing.xs }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
            >
              Cálculo de cuota del saldo base
            </Text>
            <SegmentedControl<CardPaymentStrategy>
              fullWidth
              variant="inset"
              options={[
                { value: 'fixed', label: 'Cuota fija' },
                { value: 'minimum_estimated', label: 'Mínimo est.' },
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
                  label={kind === 'credit_card' ? 'Cuota base mensual' : 'Cuota mensual'}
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
                  ? 'Se proyectará liquidar el saldo facturado completo en la próxima fecha de pago.'
                  : 'Se proyectará un mínimo decreciente (~1/24 del saldo base + intereses) más las compras en cuotas.'}
              </Text>
            )
          }
          second={
            !editRate && !errors.annualRate && annualRateText ? (
              <PlanLine
                title="Tasa efectiva anual"
                value={`${annualRateText} %`}
                icon="percent"
                onPress={() => setEditRate(true)}
              />
            ) : (
              <TextField
                label="Tasa efectiva anual *"
                inputRef={refs.annualRate}
                value={annualRateText}
                keyboardType="decimal"
                placeholder="Ej. 26.8"
                suffix="% E.A."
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
            )
          }
        />
        {schedulePreview && firstMonthRow ? (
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
                  ? `El interés inicial es ${formatCOP(firstMonthRow.interest)}. Aumenta la cuota para abonar a capital.`
                  : `Primer mes: ${formatCOP(firstMonthRow.principal)} a capital · ${formatCOP(firstMonthRow.interest)} de interés`}
              </Text>
            </View>
          </View>
        ) : null}
        {!editDays && !errors.paymentDay && !errors.cutoffDay ? (
          <PlanLine
            icon="calendar"
            title="Día de pago"
            subtitle={`Corte el día ${cutoffDayText}`}
            value={`Día ${paymentDayText}`}
            onPress={() => setEditDays(true)}
          />
        ) : (
          <>
            <View layout={{ flexDirection: 'row', gap: spacing.md }}>
              <TextField
                label="Día de corte *"
                inputRef={refs.cutoffDay}
                value={cutoffDayText}
                keyboardType="numeric"
                placeholder="15"
                accessibilityLabel="Día de corte, entre 1 y 31"
                onBeforeTextChange={handleBeforeDayChange}
                onChangeText={(value) => {
                  setCutoffDayText(value)
                  setErrors((prev) => ({ ...prev, cutoffDay: undefined }))
                }}
                error={errors.cutoffDay}
                layout={{ flex: 1 }}
              />
              <TextField
                label="Día de pago *"
                inputRef={refs.paymentDay}
                value={paymentDayText}
                keyboardType="numeric"
                placeholder="28"
                accessibilityLabel="Día de pago, entre 1 y 31"
                onBeforeTextChange={handleBeforeDayChange}
                onChangeText={(value) => {
                  setPaymentDayText(value)
                  setErrors((prev) => ({ ...prev, paymentDay: undefined }))
                }}
                error={errors.paymentDay}
                layout={{ flex: 1 }}
              />
            </View>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              fontWeight={typography.bodySm.fontWeight}
              lineHeight={typography.bodySm.lineHeight}
            >
              Elige días del 1 al 31. Si el mes es más corto, se usa su último día.
            </Text>
          </>
        )}
        <PlanLine
          icon="debts"
          title="Personalizar tarjeta"
          expanded={showCard}
          onPress={() => setShowCard(!showCard)}
        />
        {showCard ? (
          <>
            {preview}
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
          </>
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
