import { useNavigation } from 'nitro-ui-navigation'
import type { TextInputRef } from 'nitro-ui-renderer'
import {
  ScrollView,
  ScrollViewContent,
  Text,
  useKeyboardInset,
  useSafeAreaInsets,
  View,
} from 'nitro-ui-renderer'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import {
  Button,
  Card,
  FormChapter,
  ProgressBar,
  SegmentedControl,
  type SegmentedOption,
  SheetBackButton,
  StepPage,
  TextField,
  ToggleSwitch,
  useDiscardGuard,
} from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import { ConnectedSurface, IconTile, movementIcon } from '../../components/ui/TabSurface'
import { formatCOP } from '../../domain/format'
import { describePaymentDays, paymentDaysFromInput } from '../../domain/frequency'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { useFinancialActions } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'

type PayFrequency = 'monthly' | 'semimonthly'
type PaydayChoice = '15/30' | '1/15' | '30' | '15' | 'custom'

const PAY_FREQUENCY_OPTIONS: ReadonlyArray<SegmentedOption<PayFrequency>> = [
  { value: 'semimonthly', label: 'Quincenal' },
  { value: 'monthly', label: 'Mensual' },
]

const MONTHLY_PAYDAY_OPTIONS: ReadonlyArray<SegmentedOption<PaydayChoice>> = [
  { value: '30', label: 'Día 30' },
  { value: '15', label: 'Día 15' },
  { value: 'custom', label: 'Otro' },
]

const SEMIMONTHLY_PAYDAY_OPTIONS: ReadonlyArray<SegmentedOption<PaydayChoice>> = [
  { value: '15/30', label: '15 y 30' },
  { value: '1/15', label: '1 y 15' },
  { value: 'custom', label: 'Otros' },
]

const FIXED_OPTIONS = [
  { id: 'rent', label: 'Arriendo', category: 'Vivienda', day: 1 },
  { id: 'utilities', label: 'Servicios', category: 'Servicios', day: 15 },
  { id: 'phone', label: 'Celular', category: 'Servicios', day: 10 },
  { id: 'internet', label: 'Internet', category: 'Servicios', day: 12 },
  { id: 'groceries', label: 'Mercado', category: 'Alimentación', day: 5 },
] as const

type FixedState = Record<string, { enabled: boolean; amount: number }>

function initialFixed(): FixedState {
  const result: FixedState = {}
  for (const item of FIXED_OPTIONS) result[item.id] = { enabled: false, amount: 0 }
  return result
}

export function OnboardingScreen() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList, 'Onboarding'>>()
  const { completeOnboarding, dismissOnboarding } = useFinancialActions()
  const insets = useSafeAreaInsets()
  const keyboardInset = useKeyboardInset()
  const layout = useAdaptiveLayout()
  const short = layout.headerMode === 'compact'
  const compact = keyboardInset > 0 || short
  const gutter = layout.adaptive ? Math.max(0, (layout.contentWidth - 620) / 2) : 0
  const { colors, spacing, typography } = useTheme()

  const [step, setStep] = useState(0)
  const [payFrequency, setPayFrequency] = useState<PayFrequency>('semimonthly')
  const [paydayChoice, setPaydayChoice] = useState<PaydayChoice>('15/30')
  const [customDayOne, setCustomDayOne] = useState('15')
  const [customDayTwo, setCustomDayTwo] = useState('')
  const [openingBalance, setOpeningBalance] = useState(0)
  const [salaryAmount, setSalaryAmount] = useState(0)
  const [fixed, setFixed] = useState<FixedState>(() => initialFixed())
  const [hasDebt, setHasDebt] = useState(false)
  const [debtName, setDebtName] = useState('')
  const [debtBalance, setDebtBalance] = useState(0)
  const [debtPayment, setDebtPayment] = useState(0)
  const [hasGoal, setHasGoal] = useState(false)
  const [goalTitle, setGoalTitle] = useState('')
  const [goalAmount, setGoalAmount] = useState(0)
  const [error, setError] = useState<{ field: string; message: string } | null>(null)
  const dayOne = useRef<TextInputRef | null>(null)
  const dayTwo = useRef<TextInputRef | null>(null)
  const inputs = useRef<Record<string, MoneyInputHandle | null>>({})
  function field(name: string, update: (amount: number) => void) {
    return {
      ref: (input: MoneyInputHandle | null) => {
        inputs.current[name] = input
      },
      error: error?.field === name ? error.message : undefined,
      onChangeValue: (amount: number) => {
        if (error?.field === name || error?.field === 'income') setError(null)
        update(amount)
      },
    }
  }
  const snapshot = JSON.stringify([
    payFrequency,
    paydayChoice,
    customDayOne,
    customDayTwo,
    openingBalance,
    salaryAmount,
    fixed,
    hasDebt,
    debtName,
    debtBalance,
    debtPayment,
    hasGoal,
    goalTitle,
    goalAmount,
  ])
  const initial = useRef(snapshot)
  const submitted = useRef(false)

  const paydayDays = (): number[] => {
    if (payFrequency === 'monthly') {
      if (paydayChoice === '30') return [30]
      if (paydayChoice === '15') return [15]
      return paymentDaysFromInput(customDayOne, '').slice(0, 1)
    }
    if (paydayChoice === '15/30') return [15, 30]
    if (paydayChoice === '1/15') return [1, 15]
    return paymentDaysFromInput(customDayOne, customDayTwo)
  }

  const changeFrequency = (frequency: PayFrequency) => {
    setPayFrequency(frequency)
    setPaydayChoice(frequency === 'monthly' ? '30' : '15/30')
    setError(null)
  }

  const selectedFixed = FIXED_OPTIONS.filter((item) => fixed[item.id]?.enabled === true)
  const selectedPaydays = paydayDays()
  const salaryHint =
    payFrequency === 'semimonthly'
      ? 'Si te pagan dos veces, escribe el valor de una quincena.'
      : 'Escribe el valor que recibes al mes.'

  function invalid(index: number, field: string, message: string) {
    setStep(index)
    setError({ field, message })
    requestAnimationFrame(() => {
      if (field === 'days') {
        const input =
          paymentDaysFromInput(customDayOne, '').length && payFrequency === 'semimonthly'
            ? dayTwo
            : dayOne
        input.current?.focus()
      } else inputs.current[field]?.focus()
    })
  }
  const next = () => {
    if (submitted.current) return
    setError(null)
    const final = step === 3
    if (step === 0 || final) {
      if (!selectedPaydays.length) return invalid(0, 'days', 'Elige un día entre 1 y 31.')
      if (payFrequency === 'semimonthly' && selectedPaydays.length < 2)
        return invalid(0, 'days', 'Elige dos días de pago distintos.')
      if (salaryAmount <= 0 && openingBalance <= 0)
        return invalid(0, 'income', 'Ingresa tu saldo actual o el valor de cada pago.')
    }
    if (step === 1 || final) {
      const empty = selectedFixed.find((item) => !fixed[item.id]?.amount)
      if (empty) return invalid(1, empty.id, 'Ingresa el valor del pago o desactívalo.')
    }
    if ((step === 2 || final) && hasDebt) {
      if (!debtBalance) return invalid(2, 'balance', 'Ingresa cuánto debes.')
      if (!debtPayment) return invalid(2, 'payment', 'Ingresa la cuota mensual de la deuda.')
    }
    if (final && hasGoal && !goalAmount) return invalid(3, 'goal', 'Ingresa el monto de tu meta.')
    if (!final) {
      setStep(step + 1)
      return
    }
    submitted.current = true
    finish()
  }

  const finish = () => {
    setError(null)
    const days = paydayDays()
    const result = completeOnboarding({
      payCycleDays: days,
      openingBalance,
      ...(salaryAmount > 0 ? { salary: { amount: salaryAmount, days } } : {}),
      fixed: selectedFixed.map((item) => ({
        title: item.label,
        amount: fixed[item.id]?.amount ?? 0,
        category: item.category,
        dayOfMonth: item.day,
      })),
      ...(hasDebt && debtBalance > 0
        ? {
            debts: [
              {
                name: debtName.trim() || 'Deuda',
                balance: debtBalance,
                monthlyPayment: debtPayment,
                annualRateEA: 0,
                paymentDay: 1,
              },
            ],
          }
        : {}),
      ...(hasGoal && goalAmount > 0
        ? { goal: { title: goalTitle.trim() || 'Mi meta', targetAmount: goalAmount } }
        : {}),
    })
    if (!result.ok) {
      submitted.current = false
      if (result.error.includes('meta')) invalid(3, 'goal', result.error)
      else invalid(0, result.error.includes('salario') ? 'salary' : 'income', result.error)
      return
    }
    navigation.replace('MainTabs')
  }

  const skip = useCallback(() => {
    dismissOnboarding()
    navigation.replace('MainTabs')
  }, [dismissOnboarding, navigation])

  const titles = ['¿Cuándo te pagan?', 'Tus pagos fijos', 'Tus deudas', 'Tu primera meta'] as const
  const subtitles = [
    'Con esto calculamos cuánto puedes gastar cada día.',
    'Marca solo lo que pagas todos los meses. Puedes ajustarlo después.',
    'Si tienes una deuda, la tendremos en cuenta. Si no, sigue.',
    'Una meta le da un destino a tu ahorro. También puedes saltarla.',
  ] as const

  const { prompt, close } = useDiscardGuard(initial.current !== snapshot, skip)
  const back = useCallback(() => {
    if (step === 0 || prompt) return close()
    setError(null)
    setStep(step - 1)
  }, [step, prompt, close])
  useLayoutEffect(() => {
    // Con el teclado abierto, el primer Back lo esconde; el handler de
    // pasos solo recibe el gesto/back con el teclado ya cerrado.
    navigation.setOptions({ onAndroidBackPress: keyboardInset > 0 ? undefined : back })
    return () => navigation.setOptions({ onAndroidBackPress: undefined })
  }, [navigation, back, keyboardInset])
  const preview = (value: string) => (
    <Text {...typography.bodyMd} color={colors.primary}>
      {value}
    </Text>
  )
  const footer = (
    <View
      layout={{
        padding: spacing.pageMargin,
        paddingBottom: Math.max(insets.bottom, spacing.md) + keyboardInset,
      }}
    >
      {prompt ?? (
        <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
          {step > 0 ? (
            <Button title="Atrás" variant="secondary" layout={{ flex: 1 }} onPress={back} />
          ) : null}
          <Button
            title={step === 3 ? 'Empezar' : 'Siguiente'}
            variant="primary"
            leftIcon={
              <Icon
                name={step === 3 ? 'check' : 'arrowRight'}
                layout={{ width: 20, height: 20 }}
                style={{ tintColor: colors.onPrimary }}
              />
            }
            layout={{ flex: 1 }}
            onPress={next}
          />
        </View>
      )}
    </View>
  )
  const inlineFooter = short && !prompt
  return (
    <View
      layout={{
        flex: 1,
        marginLeft: layout.adaptive ? gutter + insets.left : 0,
        marginRight: layout.adaptive ? gutter + insets.right : 0,
      }}
      style={{ background: colors.surface }}
    >
      <View
        style={{ background: colors.primaryContainer }}
        layout={{
          paddingTop: insets.top + spacing.sm,
          paddingHorizontal: spacing.pageMargin,
          paddingBottom: compact ? spacing.sm : spacing.lg,
          gap: spacing.sm,
        }}
      >
        {!compact ? (
          <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
            <SheetBackButton label="Atrás" onPress={back} />
            <Text
              {...typography.titleLg}
              textAlign="center"
              color={colors.onSurface}
              layout={{ flex: 1 }}
            >
              Primeros pasos
            </Text>
            <View layout={{ width: 44 }} />
          </View>
        ) : null}
        <ProgressBar value={(step + 1) / 4} height={6} />
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.sm,
          }}
        >
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
          >
            {`Paso ${step + 1} de 4`}
          </Text>
          <Button title="Saltar por ahora" variant="ghost" size="sm" onPress={close} />
        </View>
        {!short ? (
          <Text {...typography.headlineLg} color={colors.onSurface}>
            {titles[step]}
          </Text>
        ) : null}
        {!compact && step > 0 ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
          >
            {subtitles[step]}
          </Text>
        ) : null}
      </View>
      <ScrollView
        layout={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
      >
        <ScrollViewContent layout={{ paddingBottom: spacing.pageMargin }}>
          <ConnectedSurface backdropColor={colors.primaryContainer}>
            {short ? (
              <Text
                {...typography.titleLg}
                color={colors.onSurface}
                layout={{ marginBottom: spacing.md }}
              >
                {titles[step]}
              </Text>
            ) : null}
            <StepPage active={step === 0}>
              <View layout={{ gap: compact ? spacing.sm : spacing.lg }}>
                <View layout={{ gap: compact ? spacing.xs : spacing.sm }}>
                  <FormChapter title="Frecuencia" />
                  <SegmentedControl<PayFrequency>
                    variant="tonal"
                    options={PAY_FREQUENCY_OPTIONS}
                    value={payFrequency}
                    onChange={changeFrequency}
                    fullWidth
                  />
                </View>
                <View layout={{ gap: spacing.sm }}>
                  <FormChapter
                    title={payFrequency === 'monthly' ? 'Día de pago' : 'Días de pago'}
                  />
                  <SegmentedControl<PaydayChoice>
                    variant="tonal"
                    options={
                      payFrequency === 'monthly'
                        ? MONTHLY_PAYDAY_OPTIONS
                        : SEMIMONTHLY_PAYDAY_OPTIONS
                    }
                    value={paydayChoice}
                    onChange={(value) => {
                      setPaydayChoice(value)
                      setError(null)
                    }}
                    fullWidth
                  />
                  {paydayChoice === 'custom' ? (
                    <View layout={{ flexDirection: 'row', gap: spacing.md }}>
                      <TextField
                        label={payFrequency === 'monthly' ? 'Día del mes' : 'Día 1'}
                        value={customDayOne}
                        keyboardType="numeric"
                        inputRef={dayOne}
                        onChangeText={(v) => {
                          setCustomDayOne(v)
                          if (error?.field === 'days') setError(null)
                        }}
                        onBeforeTextChange={(edit) =>
                          edit.proposedText.replace(/[^0-9]/g, '').slice(0, 2)
                        }
                        layout={{ flex: 1 }}
                      />
                      {payFrequency === 'semimonthly' ? (
                        <TextField
                          label="Día 2"
                          value={customDayTwo}
                          keyboardType="numeric"
                          inputRef={dayTwo}
                          onChangeText={(v) => {
                            setCustomDayTwo(v)
                            if (error?.field === 'days') setError(null)
                          }}
                          onBeforeTextChange={(edit) =>
                            edit.proposedText.replace(/[^0-9]/g, '').slice(0, 2)
                          }
                          layout={{ flex: 1 }}
                        />
                      ) : null}
                    </View>
                  ) : null}
                  {error?.field === 'days' ? (
                    <Text {...typography.bodySm} color={colors.error}>
                      {error.message}
                    </Text>
                  ) : null}
                </View>

                <MoneyInput
                  label="¿Cuánto tienes hoy?"
                  value={openingBalance}
                  {...field('income', setOpeningBalance)}
                />

                <MoneyInput
                  label={
                    payFrequency === 'monthly'
                      ? '¿Cuánto te llega al mes?'
                      : '¿Cuánto te llega en cada pago?'
                  }
                  value={salaryAmount}
                  {...field('salary', setSalaryAmount)}
                  hint={salaryHint}
                />
              </View>
              {selectedPaydays.length === (payFrequency === 'monthly' ? 1 : 2) &&
              error?.field !== 'days'
                ? preview(
                    salaryAmount > 0
                      ? `${describePaymentDays(selectedPaydays)} · ${formatCOP(salaryAmount * selectedPaydays.length)} al mes`
                      : describePaymentDays(selectedPaydays),
                  )
                : null}
            </StepPage>
            <StepPage active={step === 1}>
              <View layout={{ gap: spacing.md }}>
                {FIXED_OPTIONS.map((item) => {
                  const state = fixed[item.id] ?? { enabled: false, amount: 0 }
                  return (
                    <View key={item.id} layout={{ gap: spacing.sm, paddingVertical: spacing.xs }}>
                      <View
                        layout={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: spacing.md,
                        }}
                      >
                        <IconTile icon={movementIcon(item.label, item.category, 'out')} />
                        <View layout={{ flex: 1, gap: spacing.xxs }}>
                          <Text
                            color={colors.onSurface}
                            fontSize={typography.titleMd.fontSize}
                            lineHeight={typography.titleMd.lineHeight}
                            fontWeight={typography.titleMd.fontWeight}
                          >
                            {item.label}
                          </Text>
                          <Text
                            color={colors.onSurfaceVariant}
                            fontSize={typography.bodySm.fontSize}
                            lineHeight={typography.bodySm.lineHeight}
                          >
                            {`Día ${item.day}`}
                          </Text>
                        </View>
                        <ToggleSwitch
                          value={state.enabled}
                          onValueChange={(enabled) => {
                            if (error?.field === item.id) setError(null)
                            setFixed((prev) => ({ ...prev, [item.id]: { ...state, enabled } }))
                          }}
                          accessibilityLabel={`Incluir ${item.label}`}
                        />
                      </View>
                      {state.enabled ? (
                        <MoneyInput
                          label={`¿Cuánto pagas de ${item.label.toLowerCase()}?`}
                          value={state.amount}
                          {...field(item.id, (amount) =>
                            setFixed((prev) => ({ ...prev, [item.id]: { ...state, amount } })),
                          )}
                        />
                      ) : null}
                    </View>
                  )
                })}
              </View>
              {preview(
                `Pagos fijos al mes · ${formatCOP(selectedFixed.reduce((sum, item) => sum + (fixed[item.id]?.amount ?? 0), 0))}`,
              )}
            </StepPage>
            <StepPage active={step === 2}>
              <View layout={{ gap: spacing.md }}>
                <View
                  layout={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: spacing.md,
                  }}
                >
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.titleMd.fontSize}
                    lineHeight={typography.titleMd.lineHeight}
                    fontWeight={typography.titleMd.fontWeight}
                    layout={{ flex: 1 }}
                  >
                    ¿Tienes una deuda?
                  </Text>
                  <ToggleSwitch
                    value={hasDebt}
                    onValueChange={(v) => {
                      setHasDebt(v)
                      setError(null)
                    }}
                    accessibilityLabel="Incluir una deuda"
                  />
                </View>
                {hasDebt ? (
                  <View layout={{ gap: spacing.md }}>
                    <TextField
                      label="¿Con quién o cuál?"
                      value={debtName}
                      onChangeText={setDebtName}
                      placeholder="Ej. Tarjeta, moto, un amigo"
                    />
                    <MoneyInput
                      label="¿Cuánto debes?"
                      value={debtBalance}
                      {...field('balance', setDebtBalance)}
                    />
                    <MoneyInput
                      label="¿Cuánto pagas al mes?"
                      value={debtPayment}
                      {...field('payment', setDebtPayment)}
                      hint="La cuota mínima o lo que abonas normalmente."
                    />
                  </View>
                ) : (
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                  >
                    Si no tienes deudas, sigue. Puedes agregarlas después en Plan.
                  </Text>
                )}
              </View>
              {hasDebt && debtBalance > 0
                ? preview(
                    `Debes ${formatCOP(debtBalance)} y pagarás ${formatCOP(debtPayment)} al mes.`,
                  )
                : null}
            </StepPage>
            <StepPage active={step === 3}>
              <View layout={{ gap: spacing.md }}>
                <View layout={{ gap: spacing.md }}>
                  <View
                    layout={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: spacing.md,
                    }}
                  >
                    <Text
                      color={colors.onSurface}
                      fontSize={typography.titleMd.fontSize}
                      lineHeight={typography.titleMd.lineHeight}
                      fontWeight={typography.titleMd.fontWeight}
                      layout={{ flex: 1 }}
                    >
                      ¿Quieres crear una meta?
                    </Text>
                    <ToggleSwitch
                      value={hasGoal}
                      onValueChange={(v) => {
                        setHasGoal(v)
                        setError(null)
                      }}
                      accessibilityLabel="Incluir una meta"
                    />
                  </View>
                  {hasGoal ? (
                    <View layout={{ gap: spacing.md }}>
                      <TextField
                        label="¿Para qué estás ahorrando?"
                        value={goalTitle}
                        onChangeText={setGoalTitle}
                        placeholder="Ej. Moto, viaje, fondo de emergencia"
                      />
                      <MoneyInput
                        label="¿Cuánto necesitas?"
                        value={goalAmount}
                        {...field('goal', setGoalAmount)}
                      />
                    </View>
                  ) : (
                    <Text
                      color={colors.onSurfaceVariant}
                      fontSize={typography.bodySm.fontSize}
                      lineHeight={typography.bodySm.lineHeight}
                    >
                      Sin meta también funciona. Puedes crearla cuando quieras.
                    </Text>
                  )}
                </View>

                <Card variant="low" padding={spacing.lg} layout={{ gap: spacing.xs }}>
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.titleMd.fontSize}
                    lineHeight={typography.titleMd.lineHeight}
                    fontWeight={typography.titleMd.fontWeight}
                  >
                    Vas a crear
                  </Text>
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                  >
                    {[
                      salaryAmount > 0 ? 'tu salario' : null,
                      selectedFixed.length > 0
                        ? `${selectedFixed.length} pago${selectedFixed.length === 1 ? '' : 's'} fijo${selectedFixed.length === 1 ? '' : 's'}`
                        : null,
                      hasDebt && debtBalance > 0 ? 'tu deuda' : null,
                      hasGoal && goalAmount > 0 ? 'tu meta' : null,
                    ]
                      .filter((part) => part !== null)
                      .join(' · ') || 'solo tu saldo inicial'}
                  </Text>
                </Card>
              </View>
            </StepPage>
          </ConnectedSurface>
          {inlineFooter ? footer : null}
        </ScrollViewContent>
      </ScrollView>
      {!inlineFooter ? footer : null}
    </View>
  )
}
