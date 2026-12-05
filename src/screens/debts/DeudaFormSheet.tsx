import { Text, useKeyboardInset, View } from 'nitro-ui-renderer'
import { useCallback, useMemo, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  AdvancedOptions,
  Badge,
  Button,
  Card,
  SegmentedControl,
  SheetFormLayout,
  sanitizeDayInput,
  sanitizeDecimalInput,
  TextField,
} from '../../components/ui'
import { generateDebtSchedule } from '../../domain/amortization'
import { formatCOP } from '../../domain/format'
import type { Debt, DebtKind } from '../../domain/types'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialStore } from '../../state/FinancialStore'
import { useTheme } from '../../theme/tokens'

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

export function DeudaFormSheet({ navigation, route }: DeudaFormSheetProps) {
  const debtId = route.params?.debtId
  const prefill = route.params?.prefill
  const { state, todayISO, upsertDebt, deleteDebt } = useFinancialStore()
  const { colors, fonts, spacing, typography } = useTheme()
  const keyboardInset = useKeyboardInset()

  const existing = useMemo(
    () => (debtId ? state.debts.find((d) => d.id === debtId) : undefined),
    [state.debts, debtId],
  )

  const [name, setName] = useState<string>(() => existing?.name ?? prefill?.name ?? '')
  const [kind, setKind] = useState<DebtKind>(() => existing?.kind ?? 'credit_card')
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
  const [confirmDelete, setConfirmDelete] = useState(false)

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

  const schedulePreview = useMemo(() => {
    if (balance <= 0 || monthlyPayment <= 0 || parsedRateValue === null) {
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
    }
    return generateDebtSchedule(draft, todayISO, 240)
  }, [
    balance,
    monthlyPayment,
    parsedRateValue,
    cutoffDayText,
    paymentDayText,
    existing,
    name,
    kind,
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
    if (!Number.isFinite(monthlyPayment) || monthlyPayment <= 0) {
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
      return
    }

    upsertDebt({
      ...(existing ? { id: existing.id } : {}),
      name: trimmedName,
      kind,
      balance,
      monthlyPayment,
      annualRateEA: parsedRate / 100,
      cutoffDay,
      paymentDay,
    })
    navigation.goBack()
  }

  const firstMonthRow = schedulePreview?.rows[0]
  const compact = keyboardInset > 0

  return (
    <SheetFormLayout
      title={existing ? 'Editar deuda' : 'Nueva deuda'}
      subtitle="Tarjeta de crédito o préstamo con tasa E.A."
      onClose={() => navigation.goBack()}
      footer={
        <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button
            title="Cancelar"
            variant="secondary"
            layout={{ flex: 1 }}
            onPress={() => navigation.goBack()}
          />
          <Button
            title={existing ? 'Guardar cambios' : 'Guardar deuda'}
            variant="primary"
            layout={{ flex: 1 }}
            onPress={handleSave}
          />
        </View>
      }
    >
      <TextField
        label="Nombre de la deuda"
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

      <View layout={{ gap: spacing.xs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.labelMd.fontSize}
          lineHeight={typography.labelMd.lineHeight}
          fontWeight={typography.labelMd.fontWeight}
        >
          Tipo de obligación
        </Text>
        <SegmentedControl
          fullWidth
          options={[
            { value: 'credit_card' as const, label: 'Tarjeta' },
            { value: 'loan' as const, label: 'Préstamo' },
          ]}
          value={kind}
          onChange={setKind}
        />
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

      <MoneyInput
        label="Cuota mensual"
        value={monthlyPayment}
        onChangeValue={(value) => {
          setMonthlyPayment(value)
          if (errors.monthlyPayment) {
            setErrors((prev) => ({ ...prev, monthlyPayment: undefined }))
          }
        }}
        error={errors.monthlyPayment}
      />

      <TextField
        label="Tasa efectiva anual"
        value={annualRateText}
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
        <Card
          variant={schedulePreview.negativeAmortization ? 'warning' : 'low'}
          padding={compact ? spacing.sm : spacing.md}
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
                    : colors.onSurface
                }
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight={typography.labelMd.fontWeight}
              >
                {schedulePreview.negativeAmortization
                  ? 'Cuota menor al interés mensual'
                  : 'Estimación de amortización'}
              </Text>
              <Badge
                label={
                  schedulePreview.negativeAmortization
                    ? 'Saldo creciente'
                    : schedulePreview.payoffMonths !== null
                      ? `${schedulePreview.payoffMonths} ${schedulePreview.payoffMonths === 1 ? 'mes' : 'meses'}`
                      : '+240 meses'
                }
                tone={schedulePreview.negativeAmortization ? 'warning' : 'primary'}
                size="sm"
                tabular
              />
            </View>
            <Text
              color={
                schedulePreview.negativeAmortization
                  ? colors.onWarningContainer
                  : colors.onSurfaceVariant
              }
              font={fonts.tabularRegular}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
            >
              {schedulePreview.negativeAmortization
                ? `Interés del primer mes: ${formatCOP(firstMonthRow.interest)}. Sube la cuota para empezar a abonar a capital.`
                : `Primer mes: ${formatCOP(firstMonthRow.principal)} a capital · ${formatCOP(firstMonthRow.interest)} de interés`}
            </Text>
          </View>
        </Card>
      ) : null}

      <AdvancedOptions
        defaultOpen={Boolean(existing && (existing.cutoffDay !== 15 || existing.paymentDay !== 28))}
        summary={`Corte día ${cutoffDayText || '15'} · Pago día ${paymentDayText || '28'}`}
        openWhen={Boolean(errors.cutoffDay || errors.paymentDay)}
      >
        <View layout={{ flexDirection: 'row', gap: spacing.md }}>
          <TextField
            label="Día de corte"
            value={cutoffDayText}
            placeholder="15"
            accessibilityLabel="Día de corte, entre 1 y 31"
            onBeforeTextChange={handleBeforeDayChange}
            onChangeText={(nextText) => {
              setCutoffDayText(nextText)
              if (errors.cutoffDay) {
                setErrors((prev) => ({ ...prev, cutoffDay: undefined }))
              }
            }}
            error={errors.cutoffDay}
            layout={{ flex: 1 }}
          />

          <TextField
            label="Día de pago"
            value={paymentDayText}
            placeholder="28"
            accessibilityLabel="Día de pago, entre 1 y 31"
            onBeforeTextChange={handleBeforeDayChange}
            onChangeText={(nextText) => {
              setPaymentDayText(nextText)
              if (errors.paymentDay) {
                setErrors((prev) => ({ ...prev, paymentDay: undefined }))
              }
            }}
            error={errors.paymentDay}
            layout={{ flex: 1 }}
          />
        </View>
      </AdvancedOptions>

      {existing ? (
        <View layout={{ gap: spacing.xs }}>
          {confirmDelete ? (
            <Card variant="warning" padding={spacing.md} layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onWarningContainer}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                ¿Eliminar "{existing.name}"? Esta acción borrará su cronograma e historial de
                abonos.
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
                    deleteDebt(existing.id)
                    navigation.goBack()
                  }}
                />
              </View>
            </Card>
          ) : (
            <Button
              title="Eliminar deuda"
              variant="destructive"
              fullWidth
              onPress={() => setConfirmDelete(true)}
            />
          )}
        </View>
      ) : null}
    </SheetFormLayout>
  )
}
