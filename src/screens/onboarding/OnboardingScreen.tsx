import { useNavigation } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Button,
  Card,
  ProgressBar,
  SegmentedControl,
  type SegmentedOption,
  TextField,
  ToggleSwitch,
} from '../../components/ui'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { useFinancialActions } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'

type PaydayChoice = '15/30' | '30' | '15' | 'custom'

const PAYDAY_OPTIONS: ReadonlyArray<SegmentedOption<PaydayChoice>> = [
  { value: '15/30', label: '15 y 30' },
  { value: '30', label: 'Día 30' },
  { value: '15', label: 'Día 15' },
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

function parseDay(text: string, fallback: number): number {
  const value = Number.parseInt(text.replace(/[^0-9]/g, ''), 10)
  if (!Number.isFinite(value) || value < 1 || value > 31) return fallback
  return value
}

export function OnboardingScreen() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList, 'Onboarding'>>()
  const { completeOnboarding, dismissOnboarding } = useFinancialActions()
  const insets = useSafeAreaInsets()
  const { colors, spacing, typography } = useTheme()

  const [step, setStep] = useState(0)
  const [paydayChoice, setPaydayChoice] = useState<PaydayChoice>('15/30')
  const [customDayOne, setCustomDayOne] = useState('15')
  const [customDayTwo, setCustomDayTwo] = useState('30')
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
  const [error, setError] = useState<string | null>(null)

  const paydayDays = (): number[] => {
    if (paydayChoice === '15/30') return [15, 30]
    if (paydayChoice === '30') return [30]
    if (paydayChoice === '15') return [15]
    const one = parseDay(customDayOne, 15)
    const two = parseDay(customDayTwo, 30)
    return one === two ? [one] : [Math.min(one, two), Math.max(one, two)]
  }

  const selectedFixed = FIXED_OPTIONS.filter((item) => fixed[item.id]?.enabled === true)

  const next = () => {
    setError(null)
    if (step === 0) {
      if (salaryAmount <= 0 && openingBalance <= 0) {
        setError('Ingresa cuánto tienes hoy o cuánto te llega en cada pago.')
        return
      }
    }
    if (step === 2 && hasDebt && debtBalance > 0 && debtPayment <= 0) {
      setError('Ingresa la cuota mensual de la deuda.')
      return
    }
    if (step < 3) {
      setStep((value) => value + 1)
      return
    }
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
      setError(result.error)
      return
    }
    navigation.replace('MainTabs')
  }

  const skip = () => {
    dismissOnboarding()
    navigation.replace('MainTabs')
  }

  const titles = ['Tu quincena', 'Tus pagos fijos', 'Tus deudas', 'Tu primera meta'] as const
  const subtitles = [
    'Con esto calculamos cuánto puedes gastar cada día.',
    'Marca solo lo que pagas todos los meses. Puedes ajustarlo después.',
    'Si tienes una deuda, la tendremos en cuenta. Si no, sigue.',
    'Una meta le da un destino a tu ahorro. También puedes saltarla.',
  ] as const

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      <ScrollView showsVerticalScrollIndicator={false}>
        <ScrollViewContent
          layout={{
            paddingTop: insets.top + spacing.lg,
            paddingBottom: insets.bottom + spacing.xl,
            paddingHorizontal: spacing.pageMargin,
            gap: spacing.lg,
          }}
        >
          <View layout={{ gap: spacing.sm }}>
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
                {`${step + 1} de 4`}
              </Text>
              <Button title="Saltar por ahora" variant="ghost" size="sm" onPress={skip} />
            </View>
            <ProgressBar value={(step + 1) / 4} height={4} />
            <Text
              color={colors.onSurface}
              fontSize={typography.headlineLg.fontSize}
              lineHeight={typography.headlineLg.lineHeight}
              fontWeight={typography.headlineLg.fontWeight}
            >
              {titles[step]}
            </Text>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodyMd.fontSize}
              lineHeight={typography.bodyMd.lineHeight}
            >
              {subtitles[step]}
            </Text>
          </View>

          {step === 0 ? (
            <View layout={{ gap: spacing.lg }}>
              <View layout={{ gap: spacing.sm }}>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.labelMd.fontSize}
                  lineHeight={typography.labelMd.lineHeight}
                  fontWeight={typography.labelMd.fontWeight}
                >
                  ¿Cuándo te pagan?
                </Text>
                <SegmentedControl<PaydayChoice>
                  options={PAYDAY_OPTIONS}
                  value={paydayChoice}
                  onChange={setPaydayChoice}
                  fullWidth
                />
                {paydayChoice === 'custom' ? (
                  <View layout={{ flexDirection: 'row', gap: spacing.md }}>
                    <TextField
                      label="Día 1"
                      value={customDayOne}
                      onChangeText={setCustomDayOne}
                      onBeforeTextChange={(edit) =>
                        edit.proposedText.replace(/[^0-9]/g, '').slice(0, 2)
                      }
                      layout={{ flex: 1 }}
                    />
                    <TextField
                      label="Día 2 (opcional)"
                      value={customDayTwo}
                      onChangeText={setCustomDayTwo}
                      onBeforeTextChange={(edit) =>
                        edit.proposedText.replace(/[^0-9]/g, '').slice(0, 2)
                      }
                      layout={{ flex: 1 }}
                    />
                  </View>
                ) : null}
              </View>

              <MoneyInput
                label="¿Cuánto tienes hoy?"
                value={openingBalance}
                onChangeValue={setOpeningBalance}
                hint="El saldo real de tus cuentas en este momento."
              />

              <MoneyInput
                label="¿Cuánto te llega en cada pago?"
                value={salaryAmount}
                onChangeValue={setSalaryAmount}
                hint="Si te pagan dos veces, escribe el valor de una quincena."
              />
            </View>
          ) : null}

          {step === 1 ? (
            <View layout={{ gap: spacing.md }}>
              {FIXED_OPTIONS.map((item) => {
                const state = fixed[item.id] ?? { enabled: false, amount: 0 }
                return (
                  <Card
                    key={item.id}
                    variant="surface"
                    padding={spacing.lg}
                    layout={{ gap: spacing.sm }}
                  >
                    <View
                      layout={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: spacing.md,
                      }}
                    >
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
                        onValueChange={(enabled) =>
                          setFixed((prev) => ({ ...prev, [item.id]: { ...state, enabled } }))
                        }
                        accessibilityLabel={`Incluir ${item.label}`}
                      />
                    </View>
                    {state.enabled ? (
                      <MoneyInput
                        label={`¿Cuánto pagas de ${item.label.toLowerCase()}?`}
                        value={state.amount}
                        onChangeValue={(amount) =>
                          setFixed((prev) => ({ ...prev, [item.id]: { ...state, amount } }))
                        }
                      />
                    ) : null}
                  </Card>
                )
              })}
            </View>
          ) : null}

          {step === 2 ? (
            <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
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
                  onValueChange={setHasDebt}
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
                    onChangeValue={setDebtBalance}
                  />
                  <MoneyInput
                    label="¿Cuánto pagas al mes?"
                    value={debtPayment}
                    onChangeValue={setDebtPayment}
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
            </Card>
          ) : null}

          {step === 3 ? (
            <View layout={{ gap: spacing.md }}>
              <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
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
                    onValueChange={setHasGoal}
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
                      onChangeValue={setGoalAmount}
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
              </Card>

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
          ) : null}

          {error !== null ? (
            <Text
              color={colors.error}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
            >
              {error}
            </Text>
          ) : null}

          <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
            {step > 0 ? (
              <Button
                title="Atrás"
                variant="secondary"
                layout={{ flex: 1 }}
                onPress={() => {
                  setError(null)
                  setStep((value) => Math.max(0, value - 1))
                }}
              />
            ) : null}
            <Button
              title={step === 3 ? 'Crear mi quincena' : 'Siguiente'}
              variant="primary"
              layout={{ flex: 1 }}
              onPress={next}
            />
          </View>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
