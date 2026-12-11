import { Text, View } from 'nitro-ui-renderer'
import { useCallback, useLayoutEffect, useMemo, useState } from 'react'
import { Icon } from '../../assets/icons'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Button,
  SegmentedControl,
  SheetFormLayout,
  sanitizeDayInput,
  sanitizeDecimalInput,
  TextField,
} from '../../components/ui'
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
import { MovementContextRow } from '../movements/MovementPickers'
import { DebtCard } from './DebtCard'

export interface DeudaFormSheetProps {
  navigation: StackNavigationProp<RootStackParamList, 'DeudaFormSheet'>
  route: ScreenRouteProp<RootStackParamList, 'DeudaFormSheet'>
}

interface FormErrors {
  name?: string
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
        height: 40,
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
  const [context, setContext] = useState<'form' | 'days' | 'delete'>('form')
  const [draftCutoff, setDraftCutoff] = useState(cutoffDayText)
  const [draftPayment, setDraftPayment] = useState(paymentDayText)
  const [dayErrors, setDayErrors] = useState<{ cutoff?: string; payment?: string }>({})

  const returnToForm = useCallback(() => {
    setContext('form')
  }, [])

  useLayoutEffect(() => {
    navigation.setOptions({
      onAndroidBackPress: context === 'form' ? undefined : returnToForm,
    })
    return () => navigation.setOptions({ onAndroidBackPress: undefined })
  }, [context, navigation, returnToForm])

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

  const handleSave = () => {
    const nextErrors: FormErrors = {}
    const trimmedName = name.trim()
    if (trimmedName.length === 0) {
      nextErrors.name = 'Ingresa un nombre para identificar esta deuda.'
    }
    if (!Number.isFinite(balance) || balance < 0) {
      nextErrors.balance = 'El saldo no puede ser negativo.'
    }
    if (requiresFixedPayment && (!Number.isFinite(monthlyPayment) || monthlyPayment <= 0)) {
      nextErrors.monthlyPayment = 'La cuota mensual debe ser mayor a $0.'
    }

    const parsedRate = Number.parseFloat(annualRateText.replace(',', '.'))
    if (
      annualRateText.trim() === '' ||
      !Number.isFinite(parsedRate) ||
      parsedRate < 0 ||
      parsedRate > 1000
    ) {
      nextErrors.annualRate = 'Ingresa una tasa E.A. válida (0% o mayor).'
    }

    const cutoffDay = Number.parseInt(cutoffDayText, 10)
    if (!Number.isInteger(cutoffDay) || cutoffDay < 1 || cutoffDay > 31) {
      nextErrors.cutoffDay = 'Día entre 1 y 31.'
    }

    const paymentDay = Number.parseInt(paymentDayText, 10)
    if (!Number.isInteger(paymentDay) || paymentDay < 1 || paymentDay > 31) {
      nextErrors.paymentDay = 'Día entre 1 y 31.'
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors)
      if (nextErrors.cutoffDay || nextErrors.paymentDay) {
        setDraftCutoff(cutoffDayText)
        setDraftPayment(paymentDayText)
        setDayErrors({ cutoff: nextErrors.cutoffDay, payment: nextErrors.paymentDay })
        setContext('days')
      }
      return
    }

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
  const openDays = () => {
    setDraftCutoff(cutoffDayText)
    setDraftPayment(paymentDayText)
    setDayErrors({})
    setContext('days')
  }
  const applyDays = () => {
    const validDay = (value: string) =>
      /^\d{1,2}$/.test(value) && Number(value) >= 1 && Number(value) <= 31
    const nextErrors = {
      ...(!validDay(draftCutoff) ? { cutoff: 'Día entre 1 y 31.' } : {}),
      ...(!validDay(draftPayment) ? { payment: 'Día entre 1 y 31.' } : {}),
    }
    if (Object.keys(nextErrors).length) {
      setDayErrors(nextErrors)
      return
    }
    setCutoffDayText(String(Number(draftCutoff)))
    setPaymentDayText(String(Number(draftPayment)))
    setErrors((previous) => ({ ...previous, cutoffDay: undefined, paymentDay: undefined }))
    returnToForm()
  }

  return (
    <SheetFormLayout
      title={
        context === 'days'
          ? 'Días de pago'
          : context === 'delete'
            ? 'Eliminar deuda'
            : existing
              ? 'Editar deuda'
              : 'Nueva deuda'
      }
      onClose={() => (context === 'form' ? navigation.goBack() : returnToForm())}
      rightAction={
        context === 'form' ? undefined : (
          <Button
            variant="icon"
            accessibilityLabel="Volver a la deuda"
            onPress={returnToForm}
            leftIcon={
              <Icon
                name="arrow"
                resizeMode="contain"
                layout={{ width: 16, height: 16 }}
                style={{ tintColor: colors.onSurface, rotate: 180 }}
              />
            }
          />
        )
      }
    >
      {context === 'days' ? (
        <>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
          >
            Define los días del mes para {kind === 'credit_card' ? 'tu tarjeta' : 'tu préstamo'}.
          </Text>
          <View layout={{ flexDirection: 'row', gap: spacing.md }}>
            <TextField
              label="Día de corte"
              value={draftCutoff}
              keyboardType="numeric"
              placeholder="15"
              accessibilityLabel="Día de corte, entre 1 y 31"
              onBeforeTextChange={handleBeforeDayChange}
              onChangeText={(value) => {
                setDraftCutoff(value)
                setDayErrors((prev) => ({ ...prev, cutoff: undefined }))
              }}
              error={dayErrors.cutoff}
              layout={{ flex: 1 }}
            />
            <TextField
              label="Día de pago"
              value={draftPayment}
              keyboardType="numeric"
              placeholder="28"
              accessibilityLabel="Día de pago, entre 1 y 31"
              onBeforeTextChange={handleBeforeDayChange}
              onChangeText={(value) => {
                setDraftPayment(value)
                setDayErrors((prev) => ({ ...prev, payment: undefined }))
              }}
              error={dayErrors.payment}
              layout={{ flex: 1 }}
            />
          </View>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
          >
            Si el mes tiene menos días, se usa el último día disponible.
          </Text>
          <Button title="Aplicar" variant="primary" fullWidth onPress={applyDays} />
        </>
      ) : context === 'delete' && existing ? (
        <>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodyMd.fontSize}
            fontWeight={typography.bodyMd.fontWeight}
            lineHeight={typography.bodyMd.lineHeight}
          >
            ¿Eliminar {existing.name}? Se borrarán su cronograma y el historial de abonos.
          </Text>
          <Button
            title="Eliminar deuda"
            variant="primary"
            fullWidth
            style={{ background: colors.error }}
            onPress={() => {
              deleteDebt(existing.id)
              navigation.goBack()
            }}
          />
          <Button title="Conservar deuda" variant="ghost" fullWidth onPress={returnToForm} />
        </>
      ) : (
        <>
          <SegmentedControl<DebtKind>
            fullWidth
            options={[
              { value: 'credit_card', label: 'Tarjeta', icon: 'debts' },
              { value: 'loan', label: 'Préstamo', icon: 'loan' },
            ]}
            value={kind}
            onChange={setKind}
          />
          <TextField
            label="Nombre"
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
          <View layout={{ gap: spacing.sm }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight="semibold"
            >
              Color de la tarjeta
            </Text>
            <DebtCard
              compact
              name={name.trim() || 'Deuda'}
              kind={kind}
              balance={balance}
              cutoffDay={previewCutoffDay}
              paymentDay={previewPaymentDay}
              status={existing && existing.balance <= 0 ? 'saldada' : 'activa'}
              preset={resolveDebtCardPreset({ colorPreset: colorPresetId })}
            />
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
          </View>

          <MoneyInput
            label="Saldo actual"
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

          {requiresFixedPayment ? (
            <MoneyInput
              label={kind === 'credit_card' ? 'Cuota base mensual' : 'Cuota mensual'}
              value={monthlyPayment}
              onChangeValue={(value) => {
                setMonthlyPayment(value)
                if (errors.monthlyPayment) {
                  setErrors((prev) => ({ ...prev, monthlyPayment: undefined }))
                }
              }}
              error={errors.monthlyPayment}
            />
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
          )}

          {kind === 'credit_card' ? (
            <TextField
              label="Últimos 4 dígitos (opcional)"
              value={cardLast4Text}
              keyboardType="numeric"
              placeholder="Ej. 1234"
              accessibilityLabel="Últimos 4 dígitos de la tarjeta"
              onBeforeTextChange={(edit) => edit.proposedText.replace(/[^\d]/g, '').slice(0, 4)}
              onChangeText={setCardLast4Text}
            />
          ) : null}

          <TextField
            label="Tasa efectiva anual"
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

          <MovementContextRow
            label="Días de pago"
            value={`Corte ${cutoffDayText} · Pago ${paymentDayText}`}
            icon="calendar"
            onPress={openDays}
          />

          {existing ? (
            <Button
              title="Eliminar deuda"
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
              onPress={() => setContext('delete')}
            />
          ) : null}
          <Button
            title={existing ? 'Guardar cambios' : 'Guardar deuda'}
            variant="primary"
            fullWidth
            onPress={handleSave}
          />
        </>
      )}
    </SheetFormLayout>
  )
}
