import { useNavigation } from 'nitro-ui-navigation'
import {
  ScrollView,
  ScrollViewContent,
  Text,
  type TextInputRef,
  useKeyboardInset,
  useSafeAreaInsets,
  View,
} from 'nitro-ui-renderer'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import {
  Button,
  FormChapter,
  ProgressBar,
  SegmentedControl,
  type SegmentedOption,
  SettingsRow,
  StepPage,
  sanitizeDayInput,
  TextField,
  useDiscardGuard,
} from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import { ConnectedSurface } from '../../components/ui/TabSurface'
import { formatCOP } from '../../domain/format'
import { parsePaymentDayInput } from '../../domain/frequency'
import { hapticNotification } from '../../native/haptics'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { type OnboardingFixedItem, useFinancialActions } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import {
  type Frequency,
  type Income,
  type Payday,
  type PaymentDraft,
  paymentFromDraft,
  setupInput,
  suggestions,
} from './setup'

const frequencies: ReadonlyArray<SegmentedOption<Frequency>> = [
  { value: 'semimonthly', label: 'Quincenal' },
  { value: 'monthly', label: 'Mensual' },
  { value: 'variable', label: 'Variable' },
]
const monthlyDays: ReadonlyArray<SegmentedOption<Payday>> = [
  { value: '30', label: 'Día 30' },
  { value: '15', label: 'Día 15' },
  { value: 'custom', label: 'Otro' },
]
const twiceMonthlyDays: ReadonlyArray<SegmentedOption<Payday>> = [
  { value: '15/30', label: '15 y 30' },
  { value: '1/15', label: '1 y 15' },
  { value: 'custom', label: 'Otros' },
]
const initialIncome: Income = {
  frequency: 'semimonthly',
  payday: '15/30',
  first: '',
  second: '',
  salary: 0,
}
type Editor = { index: number; initial: PaymentDraft; draft: PaymentDraft }

export function OnboardingScreen() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList, 'Onboarding'>>()
  const { completeOnboarding, dismissOnboarding } = useFinancialActions()
  const { colors, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
  const keyboardInset = useKeyboardInset()
  const layout = useAdaptiveLayout()
  const short = layout.headerMode === 'compact'
  const compact = short || keyboardInset > 0
  const gutter = layout.adaptive ? Math.max(0, (layout.contentWidth - 620) / 2) : 0
  const [step, setStep] = useState(0)
  const [balance, setBalance] = useState(0)
  const [emptyBalance, setEmptyBalance] = useState(true)
  const [income, setIncome] = useState(initialIncome)
  const incomeDrafts = useRef<Partial<Record<Frequency, Income>>>({})
  const [payments, setPayments] = useState<{ id: number; payment: OnboardingFixedItem }[]>([])
  const nextId = useRef(0)
  const [editor, setEditor] = useState<Editor>()
  const [error, setError] = useState<{ field: string; message: string }>()
  const balanceRef = useRef<MoneyInputHandle | null>(null)
  const firstDay = useRef<TextInputRef | null>(null)
  const secondDay = useRef<TextInputRef | null>(null)
  const submitted = useRef(false)
  const monthly = income.frequency === 'monthly'
  const editingExisting = editor !== undefined && editor.index < payments.length

  const finish = useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack()
    } else {
      navigation.replace('MainTabs')
    }
  }, [navigation])

  const skip = useCallback(() => {
    if (submitted.current) return
    submitted.current = true
    dismissOnboarding()
    finish()
  }, [dismissOnboarding, finish])
  const cancelEdit = useCallback(() => {
    setError(undefined)
    setEditor(undefined)
  }, [])
  const dirty =
    !emptyBalance || payments.length > 0 || JSON.stringify(income) !== JSON.stringify(initialIncome)
  const { prompt, close } = useDiscardGuard(
    editor ? JSON.stringify(editor.initial) !== JSON.stringify(editor.draft) : dirty,
    editor ? cancelEdit : skip,
  )
  const back = useCallback(() => {
    if (editor || prompt || step === 0) return close()
    setError(undefined)
    setStep(0)
  }, [editor, prompt, step, close])
  useLayoutEffect(() => {
    navigation.setOptions({ onAndroidBackPress: keyboardInset > 0 ? undefined : back })
    return () => navigation.setOptions({ onAndroidBackPress: undefined })
  }, [navigation, back, keyboardInset])

  function updateIncome(changes: Partial<Income>) {
    setIncome((prev) => ({ ...prev, ...changes }))
    if (error?.field !== 'balance') setError(undefined)
  }
  function edit(index: number, title = '') {
    const item = payments[index]?.payment
    const initial = item
      ? { title: item.title, amount: item.amount, day: String(item.dayOfMonth) }
      : { title, amount: 0, day: '' }
    setEditor({ index, initial, draft: initial })
    setError(undefined)
  }
  function updateDraft(changes: Partial<PaymentDraft>) {
    setEditor((prev) => (prev ? { ...prev, draft: { ...prev.draft, ...changes } } : prev))
    setError(undefined)
  }
  function next() {
    if (submitted.current) return
    if (editor) {
      const payment = paymentFromDraft(editor.draft)
      if (!payment) {
        if (!editor.draft.title.trim())
          return setError({ field: 'title', message: 'Escribe el nombre del pago.' })
        if (!editor.draft.amount)
          return setError({ field: 'amount', message: 'Ingresa un monto mayor a $0.' })
        return setError({ field: 'day', message: 'Elige un día entre 1 y 31.' })
      }
      const updated = [...payments]
      updated[editor.index] = { id: updated[editor.index]?.id ?? nextId.current++, payment }
      setPayments(updated)
      cancelEdit()
      return
    }
    const input = setupInput(
      emptyBalance ? undefined : balance,
      income,
      payments.map((row) => row.payment),
    )
    if ('field' in input) {
      setError(input)
      if (input.field === 'balance') balanceRef.current?.focus()
      else if (!parsePaymentDayInput(income.first) || monthly) firstDay.current?.focus()
      else secondDay.current?.focus()
      return
    }
    setError(undefined)
    if (step === 0) return setStep(1)
    submitted.current = true
    const result = completeOnboarding(input.value)
    if (!result.ok) {
      submitted.current = false
      setError({ field: 'save', message: result.error })
      return
    }
    hapticNotification('success')
    finish()
  }
  const title = editor
    ? editingExisting
      ? 'Editar pago'
      : 'Nuevo pago mensual'
    : step === 0
      ? '¿Cuánto tienes hoy?'
      : '¿Qué pagas cada mes?'
  const leftEdge = layout.adaptive ? gutter + insets.left : 0
  const rightEdge = layout.adaptive ? gutter + insets.right : 0
  const footer = (
    <View
      layout={{
        padding: spacing.pageMargin,
        paddingLeft: spacing.pageMargin + leftEdge,
        paddingRight: spacing.pageMargin + rightEdge,
        paddingBottom: Math.max(insets.bottom, spacing.md) + keyboardInset,
      }}
    >
      {prompt ?? (
        <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
          {step === 1 ? (
            <Button
              title={editor ? 'Cancelar' : 'Atrás'}
              variant="secondary"
              layout={{ flex: 1 }}
              onPress={back}
            />
          ) : null}
          <Button
            title={
              editor
                ? editingExisting
                  ? 'Guardar'
                  : 'Agregar'
                : step === 0
                  ? 'Siguiente'
                  : 'Ver Hoy'
            }
            layout={{ flex: 1 }}
            onPress={next}
          />
        </View>
      )}
    </View>
  )
  const inlineFooter = short && !prompt
  const heading = (
    <Text {...(short ? typography.titleLg : typography.headlineLg)} color={colors.onSurface}>
      {title}
    </Text>
  )
  return (
    <View
      layout={{
        flex: 1,
      }}
      style={{ background: colors.canvas }}
    >
      <View
        style={{ background: colors.primaryContainer }}
        layout={{
          paddingTop: insets.top + spacing.sm,
          paddingLeft: spacing.pageMargin + (layout.adaptive ? gutter + insets.left : 0),
          paddingRight: spacing.pageMargin + (layout.adaptive ? gutter + insets.right : 0),
          paddingBottom: compact ? spacing.sm : spacing.lg,
          gap: spacing.sm,
        }}
      >
        <View
          layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
        >
          <Text
            {...typography.labelMd}
            color={colors.onSurfaceVariant}
          >{`Paso ${step + 1} de 2`}</Text>
          {step === 0 ? (
            <Button title="Saltar por ahora" variant="ghost" size="sm" onPress={close} />
          ) : null}
        </View>
        <ProgressBar value={(step + 1) / 2} height={6} />
        {!short ? heading : null}
      </View>
      <ScrollView
        key={editor ? 'editor' : step}
        layout={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
      >
        <ScrollViewContent layout={{ paddingBottom: spacing.pageMargin }}>
          <ConnectedSurface backdropColor={colors.primaryContainer}>
            <View layout={{ paddingLeft: leftEdge, paddingRight: rightEdge }}>
              <StepPage active>
                {short ? heading : null}
                {step === 0 ? (
                  <>
                    <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
                      Calcula cuánto puedes gastar hasta tu próximo pago. Tus datos se guardan en tu
                      teléfono, sin conectar tu banco.
                    </Text>
                    <MoneyInput
                      ref={balanceRef}
                      label="Saldo en cuentas y efectivo"
                      value={balance}
                      placeholder="Escribe el saldo"
                      initialEmptyIfZero={emptyBalance || balance !== 0}
                      onEmptyChange={(empty) => {
                        setEmptyBalance(empty)
                        setError(undefined)
                      }}
                      onChangeValue={setBalance}
                      error={error?.field === 'balance' ? error.message : undefined}
                    />
                    <View layout={{ gap: spacing.sm }}>
                      <FormChapter title="¿Cómo te pagan?" />
                      <SegmentedControl<Frequency>
                        variant="tonal"
                        options={frequencies}
                        value={income.frequency}
                        onChange={(frequency) => {
                          if (frequency === income.frequency) return
                          incomeDrafts.current[income.frequency] = income
                          updateIncome(
                            incomeDrafts.current[frequency] ?? {
                              ...initialIncome,
                              frequency,
                              payday: frequency === 'monthly' ? '30' : '15/30',
                            },
                          )
                        }}
                        fullWidth
                      />
                    </View>
                    {income.frequency !== 'variable' ? (
                      <>
                        <View layout={{ gap: spacing.sm }}>
                          <Text {...typography.titleMd} color={colors.onSurface}>
                            {monthly ? 'Día de pago' : 'Días de pago'}
                          </Text>
                          <SegmentedControl<Payday>
                            variant="tonal"
                            options={monthly ? monthlyDays : twiceMonthlyDays}
                            value={income.payday}
                            onChange={(payday) => updateIncome({ payday })}
                            fullWidth
                          />
                          {income.payday === 'custom' ? (
                            <View layout={{ flexDirection: 'row', gap: spacing.md }}>
                              <TextField
                                label={monthly ? 'Día del mes' : 'Primer día'}
                                value={income.first}
                                inputRef={firstDay}
                                keyboardType="numeric"
                                onChangeText={(first) => updateIncome({ first })}
                                onBeforeTextChange={(e) => sanitizeDayInput(e.proposedText)}
                                layout={{ flex: 1 }}
                              />
                              {!monthly ? (
                                <TextField
                                  label="Segundo día"
                                  value={income.second}
                                  inputRef={secondDay}
                                  keyboardType="numeric"
                                  onChangeText={(second) => updateIncome({ second })}
                                  onBeforeTextChange={(e) => sanitizeDayInput(e.proposedText)}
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
                          key={income.frequency}
                          label={
                            monthly
                              ? 'Salario mensual (opcional)'
                              : 'Salario por quincena (opcional)'
                          }
                          value={income.salary}
                          onChangeValue={(salary) => updateIncome({ salary })}
                        />
                      </>
                    ) : null}
                  </>
                ) : editor ? (
                  <>
                    <TextField
                      label="Nombre"
                      placeholder="Ej. Colegio"
                      value={editor.draft.title}
                      onChangeText={(title) => updateDraft({ title })}
                      error={error?.field === 'title' ? error.message : undefined}
                    />
                    <MoneyInput
                      label="Monto mensual"
                      value={editor.draft.amount}
                      onChangeValue={(amount) => updateDraft({ amount })}
                      error={error?.field === 'amount' ? error.message : undefined}
                    />
                    <TextField
                      label="Día del mes"
                      placeholder="1 a 31"
                      value={editor.draft.day}
                      keyboardType="numeric"
                      onChangeText={(day) => updateDraft({ day })}
                      onBeforeTextChange={(e) => sanitizeDayInput(e.proposedText)}
                      error={error?.field === 'day' ? error.message : undefined}
                    />
                    {editingExisting ? (
                      <Button
                        title="Quitar pago"
                        variant="ghost"
                        onPress={() => {
                          setPayments(payments.filter((_, index) => index !== editor.index))
                          cancelEdit()
                        }}
                      />
                    ) : null}
                  </>
                ) : (
                  <>
                    {payments.length > 0 ? (
                      <View>
                        {payments.map(({ id, payment }, index) => (
                          <SettingsRow
                            key={id}
                            title={payment.title}
                            subtitle={`Día ${payment.dayOfMonth} · ${formatCOP(payment.amount)}`}
                            onPress={() => edit(index)}
                            isLast={index === payments.length - 1}
                          />
                        ))}
                      </View>
                    ) : (
                      <>
                        <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
                          Elige un pago o continúa sin agregar ninguno.
                        </Text>
                        <View>
                          {suggestions.map((name, index) => (
                            <SettingsRow
                              key={name}
                              title={name}
                              isLast={index === suggestions.length - 1}
                              onPress={() => edit(payments.length, name)}
                            />
                          ))}
                        </View>
                      </>
                    )}
                    <Button
                      title={payments.length ? 'Agregar otro pago' : 'Agregar un pago diferente'}
                      variant="secondary"
                      onPress={() => edit(payments.length)}
                    />
                    {error?.field === 'save' ? (
                      <Text {...typography.bodySm} color={colors.error}>
                        {error.message}
                      </Text>
                    ) : null}
                  </>
                )}
              </StepPage>
            </View>
          </ConnectedSurface>
          {inlineFooter ? footer : null}
        </ScrollViewContent>
      </ScrollView>
      {!inlineFooter ? footer : null}
    </View>
  )
}
