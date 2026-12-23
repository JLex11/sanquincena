import { Text, type TextInputRef, View } from 'nitro-ui-renderer'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import {
  Button,
  SegmentedControl,
  sanitizeDayInput,
  sanitizeDecimalInput,
  TextField,
  ToggleSwitch,
} from '../../components/ui'
import { FormRow } from '../../components/ui/FormRow'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { findLastRecordedAmount } from '../../domain/movementMemory'
import { type MovementTemplate, movementTemplateDefaults } from '../../domain/movementTemplates'
import { nextRuleOccurrence } from '../../domain/ruleSchedule'
import type { TrmSnapshot } from '../../domain/trm'
import type { MovementFrequency, MovementRule } from '../../domain/types'
import { hapticNotification } from '../../native/haptics'
import { useFinancialActions, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { fetchLatestTrm, getCachedTrm } from '../../state/trmService'
import { useTheme } from '../../theme/tokens'
import { useSheetDraft } from '../useSheetDraft'
import { MovementCalendar, MovementContextRow } from './MovementPickers'

const DAY_PRESETS: ReadonlyArray<number> = [1, 5, 10, 15, 20, 25, 31]

function formatTrmRate(rate: number): string {
  const rounded = Math.round(rate * 100) / 100
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, '')
}

interface FormErrors {
  amount?: string
  foreignAmount?: string
  exchangeRate?: string
  title?: string
  day?: string
}

function QuestionLabel({ children }: { children: string }) {
  const { colors, typography } = useTheme()
  return (
    <Text
      color={colors.onSurface}
      fontSize={typography.labelMd.fontSize}
      lineHeight={typography.labelMd.lineHeight}
      fontWeight={typography.labelMd.fontWeight}
    >
      {children}
    </Text>
  )
}

function ChoiceChip({
  label,
  selected,
  onPress,
}: {
  label: string
  selected: boolean
  onPress: () => void
}) {
  return (
    <Button
      title={label}
      size="sm"
      layout={{ minHeight: 44, minWidth: 44 }}
      variant={selected ? 'tonal' : 'subtle'}
      accessibilityLabel={`${label}${selected ? ', seleccionado' : ''}`}
      onPress={onPress}
    />
  )
}

function HelperText({ children }: { children: string }) {
  const { colors, typography } = useTheme()
  return (
    <Text
      color={colors.onSurfaceVariant}
      fontSize={typography.bodySm.fontSize}
      fontWeight={typography.bodySm.fontWeight}
      lineHeight={typography.bodySm.lineHeight}
    >
      {children}
    </Text>
  )
}

/**
 * Contextual form for a movement template. It renders only the decisions the
 * template still needs: the amount plus one contextual question (payday,
 * billing day, provider, service or budget mode). Everything else is fixed by
 * the template, so the user can register in a couple of taps.
 */
export function MovementTemplateForm({
  template,
  onSaved,
}: {
  template: MovementTemplate
  onSaved: () => void
}) {
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const { upsertRule } = useFinancialActions()
  const { colors, spacing, typography } = useTheme()
  const defaults = useMemo(() => movementTemplateDefaults(template), [template])
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [amount, setAmount] = useState(0)
  const [useUsd, setUseUsd] = useState(false)
  const [usdAmountText, setUsdAmountText] = useState('')
  const [exchangeRateText, setExchangeRateText] = useState('')
  const [trmSnapshot, setTrmSnapshot] = useState<TrmSnapshot | null>(() => getCachedTrm())
  const [trmLoading, setTrmLoading] = useState(false)
  const [trmStale, setTrmStale] = useState(false)
  const [trmOffline, setTrmOffline] = useState(false)
  const amountInput = useRef<MoneyInputHandle | null>(null)
  const usdAmountInput = useRef<TextInputRef | null>(null)
  const exchangeRateInput = useRef<TextInputRef | null>(null)
  const titleInput = useRef<TextInputRef | null>(null)
  const dayInput = useRef<TextInputRef | null>(null)
  const exchangeRateEditedManuallyRef = useRef(false)
  const usdAmountTextRef = useRef(usdAmountText)
  usdAmountTextRef.current = usdAmountText
  const exchangeRateTextRef = useRef(exchangeRateText)
  exchangeRateTextRef.current = exchangeRateText
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])
  const saving = useRef(false)
  const [title, setTitle] = useState(defaults.title)
  const [providerId, setProviderId] = useState<string | undefined>(undefined)
  const [day, setDay] = useState(defaults.dayOfMonth ?? (template.layout === 'salary' ? 15 : 1))
  const [customDayOpen, setCustomDayOpen] = useState(false)
  const [payday, setPayday] = useState<[number, number]>(defaults.semimonthlyDays ?? [15, 30])
  const [frequency, setFrequency] = useState<MovementFrequency>(defaults.frequency)
  const [monthlyBuffer, setMonthlyBuffer] = useState(false)
  const [note, setNote] = useState('')
  const [date, setDate] = useState(todayISO)
  const [errors, setErrors] = useState<FormErrors>({})
  const { recovery, clearDraft } = useSheetDraft(
    `movement-template:${template.id}`,
    {
      amount,
      useUsd,
      usdAmountText,
      exchangeRateText,
      title,
      providerId,
      day,
      payday,
      frequency,
      monthlyBuffer,
      note,
      date,
    },
    (saved) => {
      setAmount(saved.amount)
      setUseUsd(saved.useUsd ?? false)
      setUsdAmountText(saved.usdAmountText ?? '')
      setExchangeRateText(saved.exchangeRateText ?? '')
      if (saved.exchangeRateText) {
        exchangeRateEditedManuallyRef.current = true
      }
      setTitle(saved.title)
      setProviderId(saved.providerId)
      setDay(saved.day)
      setPayday(saved.payday)
      setFrequency(saved.frequency)
      setMonthlyBuffer(saved.monthlyBuffer)
      setNote(saved.note)
      setDate(saved.date)
      setErrors({})
    },
  )

  const suggestion = useMemo(
    () =>
      findLastRecordedAmount(state, {
        kind: template.kind,
        category: template.category,
        title: title.trim(),
      }),
    [state, template.kind, template.category, title],
  )

  const isSubscription = template.layout === 'subscription'
  const isProviderLayout = template.layout === 'provider' || isSubscription
  const parsedUsdAmount = useMemo(() => {
    const value = Number(usdAmountText.replace(',', '.'))
    return Number.isFinite(value) && value > 0 ? value : undefined
  }, [usdAmountText])
  const parsedExchangeRate = useMemo(() => {
    const value = Number(exchangeRateText.replace(',', '.'))
    return Number.isFinite(value) && value > 0 ? value : undefined
  }, [exchangeRateText])
  const computedForeignCop =
    parsedUsdAmount !== undefined && parsedExchangeRate !== undefined
      ? Math.round(parsedUsdAmount * parsedExchangeRate)
      : undefined
  const syncForeignAmount = useCallback((nextUsdText: string, nextRateText: string) => {
    const nextUsd = Number(nextUsdText.replace(',', '.'))
    const nextRate = Number(nextRateText.replace(',', '.'))
    if (Number.isFinite(nextUsd) && nextUsd > 0 && Number.isFinite(nextRate) && nextRate > 0) {
      setAmount(Math.round(nextUsd * nextRate))
      setErrors((prev) => ({ ...prev, amount: undefined }))
    }
  }, [])
  useEffect(() => {
    if (!isSubscription || !useUsd) return
    let cancelled = false
    const cached = getCachedTrm()
    if (cached) {
      setTrmSnapshot(cached)
      if (!exchangeRateEditedManuallyRef.current && exchangeRateTextRef.current === '') {
        const formatted = formatTrmRate(cached.rate)
        setExchangeRateText(formatted)
        syncForeignAmount(usdAmountTextRef.current, formatted)
      }
    }
    setTrmLoading(true)
    void fetchLatestTrm(todayISO).then((result) => {
      if (cancelled || !mountedRef.current) return
      setTrmLoading(false)
      setTrmSnapshot(result.snapshot)
      setTrmStale(result.stale)
      setTrmOffline(Boolean(result.error))
      if (result.snapshot && !exchangeRateEditedManuallyRef.current) {
        const formatted = formatTrmRate(result.snapshot.rate)
        setExchangeRateText(formatted)
        setErrors((prev) => ({ ...prev, exchangeRate: undefined }))
        syncForeignAmount(usdAmountTextRef.current, formatted)
      }
    })
    return () => {
      cancelled = true
    }
  }, [isSubscription, useUsd, todayISO, syncForeignAmount])
  const refreshOfficialTrm = useCallback(async () => {
    exchangeRateEditedManuallyRef.current = false
    setTrmLoading(true)
    const result = await fetchLatestTrm(todayISO, { force: true })
    if (!mountedRef.current) return
    setTrmLoading(false)
    setTrmSnapshot(result.snapshot)
    setTrmStale(result.stale)
    setTrmOffline(Boolean(result.error))
    if (result.snapshot) {
      const formatted = formatTrmRate(result.snapshot.rate)
      setExchangeRateText(formatted)
      setErrors((prev) => ({ ...prev, exchangeRate: undefined }))
      syncForeignAmount(usdAmountTextRef.current, formatted)
    }
  }, [todayISO, syncForeignAmount])
  const isOneOff =
    template.layout === 'extra_income' || (template.layout === 'groceries' && !monthlyBuffer)
  const isSalary = template.layout === 'salary'
  const usesDay = isSalary
    ? frequency === 'monthly'
    : !['groceries', 'extra_income'].includes(template.layout)
  const usesPayday = isSalary && frequency === 'semimonthly'
  const showsCustomDayField = usesDay && (customDayOpen || !DAY_PRESETS.includes(day))
  useLayoutEffect(() => {
    if (customDayOpen && usesDay) dayInput.current?.focus()
  }, [customDayOpen, usesDay])
  const finalFrequency: MovementFrequency =
    template.layout === 'groceries' ? (monthlyBuffer ? 'monthly_buffer' : 'once') : frequency
  const amountLabel = isOneOff
    ? 'Monto'
    : template.layout === 'salary'
      ? frequency === 'monthly'
        ? '¿Cuánto recibes al mes?'
        : '¿Cuánto recibes por quincena?'
      : template.layout === 'groceries' && monthlyBuffer
        ? '¿Cuánto presupuestas?'
        : template.amountLabel
  const ctaLabel =
    template.layout === 'groceries' && monthlyBuffer
      ? 'Crear presupuesto'
      : template.kind === 'income'
        ? 'Programar ingreso'
        : 'Programar gasto'

  const startMonth = Number(todayISO.slice(5, 7))
  const semiannualMonths: [number, number] | undefined =
    finalFrequency === 'semiannual' ? [startMonth, ((startMonth + 5) % 12) + 1] : undefined

  const nextDate = useMemo(() => {
    if (usesDay && (day < 1 || day > 31)) return undefined
    const preview: MovementRule = {
      id: 'preview',
      title: 'Movimiento',
      kind: template.kind,
      amount: 1,
      frequency: finalFrequency,
      startDateISO: todayISO,
      pocketId: 'operating',
      category: template.category,
      active: true,
      ...(usesDay ? { dayOfMonth: day } : {}),
      ...(finalFrequency === 'semimonthly' ? { semimonthlyDays: payday } : {}),
      ...(semiannualMonths !== undefined ? { semiannualMonths } : {}),
    }
    return nextRuleOccurrence(preview, todayISO)
  }, [
    day,
    finalFrequency,
    payday,
    semiannualMonths,
    template.category,
    template.kind,
    todayISO,
    usesDay,
  ])

  const cadence = usesPayday
    ? 'Quincenal'
    : finalFrequency === 'semiannual'
      ? 'Semestral'
      : 'Mensual'
  const helper =
    template.layout === 'groceries'
      ? 'Gasto mensual estimado'
      : nextDate
        ? `${cadence} · Próxima fecha: ${formatSpanishDate(nextDate, 'short')}`
        : 'Elige un día para ver la próxima fecha.'

  const save = () => {
    if (saving.current) return
    const nextErrors: FormErrors = {}
    if (isSubscription && useUsd) {
      if (parsedUsdAmount === undefined) {
        nextErrors.foreignAmount = 'Ingresa un monto en USD mayor a 0.'
      }
      if (parsedExchangeRate === undefined) {
        nextErrors.exchangeRate = 'Ingresa una TRM válida mayor a 0.'
      }
    }
    const effectiveAmount =
      isSubscription && useUsd && computedForeignCop !== undefined ? computedForeignCop : amount
    if (!Number.isFinite(effectiveAmount) || effectiveAmount <= 0) {
      nextErrors.amount = 'Ingresa un monto mayor a $0.'
    }
    const ruleTitle =
      template.layout === 'extra_income'
        ? note.trim() || 'Ingreso extra'
        : title.trim() || template.title || ''
    if (ruleTitle.length === 0) {
      nextErrors.title = isProviderLayout ? 'Elige o escribe un nombre.' : 'Escribe un nombre.'
    }
    if (usesDay && (!Number.isInteger(day) || day < 1 || day > 31)) {
      nextErrors.day = 'Elige un día entre 1 y 31.'
    }
    if (Object.keys(nextErrors).length > 0) {
      hapticNotification('warning')
      setErrors(nextErrors)
      if (nextErrors.title) titleInput.current?.focus()
      else if (nextErrors.foreignAmount) usdAmountInput.current?.focus()
      else if (nextErrors.exchangeRate) exchangeRateInput.current?.focus()
      else if (nextErrors.amount) amountInput.current?.focus()
      else dayInput.current?.focus()
      return
    }

    saving.current = true
    const foreignFields =
      isSubscription && useUsd && parsedUsdAmount !== undefined && parsedExchangeRate !== undefined
        ? {
            foreignAmount: parsedUsdAmount,
            foreignCurrency: 'USD' as const,
            exchangeRate: parsedExchangeRate,
          }
        : {}
    upsertRule({
      ...(isSubscription ? { subscription: true } : {}),
      title: ruleTitle,
      amount: effectiveAmount,
      ...foreignFields,
      kind: template.kind,
      frequency: finalFrequency,
      startDateISO: isOneOff ? date : todayISO,
      pocketId: 'operating',
      category: template.category,
      ...(usesDay ? { dayOfMonth: day } : {}),
      ...(finalFrequency === 'semimonthly' ? { semimonthlyDays: payday } : {}),
      ...(semiannualMonths !== undefined ? { semiannualMonths } : {}),
    })
    clearDraft()
    onSaved()
  }

  const selectProvider = (nextId: string) => {
    const provider = template.providers?.find((item) => item.id === nextId)
    const nextTitle = provider?.title ?? ''
    setProviderId(nextId)
    setTitle(nextTitle)
    if (errors.title) setErrors((prev) => ({ ...prev, title: undefined }))
  }

  return (
    <View layout={{ gap: spacing.lg }}>
      {recovery}
      {template.layout === 'extra_income' ? (
        <TextField
          label="Descripción (opcional)"
          value={note}
          placeholder={template.notePlaceholder ?? 'Ej. Venta, bono o reembolso'}
          onChangeText={setNote}
          error={errors.title}
        />
      ) : null}
      {isProviderLayout ? (
        <View layout={{ gap: spacing.sm }}>
          <QuestionLabel>
            {template.layout === 'subscription'
              ? '¿Qué suscripción pagas?'
              : (template.providersLabel ?? '¿Qué servicio pagas?')}
          </QuestionLabel>
          <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {template.providers?.map((provider) => (
              <ChoiceChip
                key={provider.id}
                label={provider.label}
                selected={providerId === provider.id}
                onPress={() => selectProvider(provider.id)}
              />
            ))}
          </View>
          {providerId === 'other' ? (
            <TextField
              label={
                template.layout === 'subscription'
                  ? 'Nombre de la suscripción'
                  : 'Nombre del servicio'
              }
              value={title}
              inputRef={titleInput}
              placeholder={template.titlePlaceholder ?? 'Escribe el nombre'}
              onChangeText={(nextText) => {
                setTitle(nextText)
                if (errors.title) setErrors((prev) => ({ ...prev, title: undefined }))
              }}
              error={errors.title}
            />
          ) : providerId === undefined && errors.title ? (
            <Text
              color={colors.error}
              fontSize={typography.bodySm.fontSize}
              fontWeight={typography.bodySm.fontWeight}
              lineHeight={typography.bodySm.lineHeight}
            >
              {errors.title}
            </Text>
          ) : null}
        </View>
      ) : null}

      {template.layout === 'groceries' ? (
        <View layout={{ gap: spacing.sm }}>
          <QuestionLabel>¿Qué registras?</QuestionLabel>
          <SegmentedControl<'once' | 'monthly_buffer'>
            options={[
              { value: 'once', label: 'Compra' },
              { value: 'monthly_buffer', label: 'Presupuesto' },
            ]}
            value={monthlyBuffer ? 'monthly_buffer' : 'once'}
            onChange={(next) => setMonthlyBuffer(next === 'monthly_buffer')}
            fullWidth
          />
        </View>
      ) : null}

      {template.layout === 'education' && template.frequencyChoices ? (
        <View layout={{ gap: spacing.sm }}>
          <QuestionLabel>¿Cada cuánto pagas?</QuestionLabel>
          <SegmentedControl<MovementFrequency>
            options={template.frequencyChoices.map((option) => ({
              value: option,
              label: option === 'monthly' ? 'Cada mes' : 'Cada semestre',
            }))}
            value={frequency}
            onChange={setFrequency}
            fullWidth
          />
        </View>
      ) : null}

      {isSalary ? (
        <View layout={{ gap: spacing.sm }}>
          <QuestionLabel>¿Cada cuánto te pagan?</QuestionLabel>
          <SegmentedControl<MovementFrequency>
            options={[
              { value: 'monthly', label: 'Mensual' },
              { value: 'semimonthly', label: 'Quincenal' },
            ]}
            value={frequency}
            onChange={setFrequency}
            fullWidth
          />
        </View>
      ) : null}

      <View layout={{ gap: spacing.sm }}>
        <MoneyInput
          ref={amountInput}
          label={amountLabel}
          initialEmptyIfZero
          value={amount}
          onChangeValue={(value) => {
            setAmount(value)
            if (useUsd) setUseUsd(false)
            if (errors.amount) setErrors((prev) => ({ ...prev, amount: undefined }))
          }}
          error={errors.amount}
        />
        {isSubscription ? (
          <View layout={{ gap: spacing.sm }}>
            <ToggleSwitch
              label="Monto en USD (TRM automática)"
              value={useUsd}
              onValueChange={(next) => {
                setUseUsd(next)
                setErrors((prev) => ({
                  ...prev,
                  foreignAmount: undefined,
                  exchangeRate: undefined,
                }))
                if (next) {
                  let rateToUse = exchangeRateText
                  if (rateToUse === '') {
                    const cached = getCachedTrm()
                    if (cached) {
                      rateToUse = formatTrmRate(cached.rate)
                      setExchangeRateText(rateToUse)
                      setTrmSnapshot(cached)
                    }
                  }
                  syncForeignAmount(usdAmountText, rateToUse)
                }
              }}
            />
            {useUsd ? (
              <>
                <FormRow
                  first={
                    <TextField
                      label="Monto en USD"
                      inputRef={usdAmountInput}
                      value={usdAmountText}
                      keyboardType="decimal"
                      placeholder="Ej. 10.99"
                      accessibilityLabel="Monto en dólares estadounidenses"
                      onBeforeTextChange={(edit) =>
                        sanitizeDecimalInput(usdAmountText, edit.proposedText, 2, 10)
                      }
                      onChangeText={(nextText) => {
                        setUsdAmountText(nextText)
                        if (errors.foreignAmount) {
                          setErrors((prev) => ({ ...prev, foreignAmount: undefined }))
                        }
                        syncForeignAmount(nextText, exchangeRateText)
                      }}
                      error={errors.foreignAmount}
                    />
                  }
                  second={
                    <TextField
                      label="TRM (COP por USD)"
                      inputRef={exchangeRateInput}
                      value={exchangeRateText}
                      keyboardType="decimal"
                      placeholder="Ej. 4100"
                      accessibilityLabel="Tasa representativa del mercado, pesos por dólar"
                      onBeforeTextChange={(edit) =>
                        sanitizeDecimalInput(exchangeRateText, edit.proposedText, 2, 10)
                      }
                      onChangeText={(nextText) => {
                        exchangeRateEditedManuallyRef.current = true
                        setExchangeRateText(nextText)
                        if (errors.exchangeRate) {
                          setErrors((prev) => ({ ...prev, exchangeRate: undefined }))
                        }
                        syncForeignAmount(usdAmountText, nextText)
                      }}
                      error={errors.exchangeRate}
                    />
                  }
                />
                <View
                  layout={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: spacing.xs,
                  }}
                >
                  <Text {...typography.bodySm} color={colors.onSurfaceVariant} layout={{ flex: 1 }}>
                    {trmLoading
                      ? 'Consultando TRM oficial SFC…'
                      : trmSnapshot && !trmStale && !trmOffline
                        ? `TRM oficial SFC · vigente hasta ${formatSpanishDate(trmSnapshot.validToISO, 'short').toLowerCase()}`
                        : trmSnapshot
                          ? 'Última TRM guardada (sin conexión) — puedes editarla'
                          : 'Sin conexión — ingresa la TRM manualmente'}
                  </Text>
                  <Button
                    title="Actualizar"
                    accessibilityLabel="Actualizar TRM oficial SFC"
                    variant="ghost"
                    size="sm"
                    disabled={trmLoading}
                    layout={{ minHeight: 44, paddingHorizontal: spacing.xs }}
                    onPress={() => {
                      void refreshOfficialTrm()
                    }}
                  />
                </View>
                {computedForeignCop !== undefined ? (
                  <HelperText>{`Equivalente calculado: ${formatCOP(computedForeignCop)}`}</HelperText>
                ) : null}
              </>
            ) : null}
          </View>
        ) : null}
        {suggestion ? (
          suggestion.amount === amount ? (
            <HelperText>
              {`Último registro: ${formatCOP(suggestion.amount)} · ${formatSpanishDate(suggestion.dateISO, 'short')}`}
            </HelperText>
          ) : (
            <Button
              title={`Usar último: ${formatCOP(suggestion.amount)}`}
              variant="subtle"
              accessibilityLabel={`Usar el último monto registrado: ${formatCOP(suggestion.amount)}`}
              layout={{ alignSelf: 'flex-start' }}
              onPress={() => {
                setAmount(suggestion.amount)
                if (useUsd) setUseUsd(false)
                if (usesDay) {
                  if (customDayOpen) dayInput.current?.focus()
                  else setCustomDayOpen(true)
                } else amountInput.current?.blur()
                if (errors.amount) setErrors((prev) => ({ ...prev, amount: undefined }))
              }}
            />
          )
        ) : null}
      </View>

      <View layout={{ gap: spacing.sm }}>
        {usesPayday ? (
          <View layout={{ gap: spacing.sm }}>
            <QuestionLabel>¿Cuándo te pagan?</QuestionLabel>
            <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              <ChoiceChip
                label="15 y 30"
                selected={payday[0] === 15 && payday[1] === 30}
                onPress={() => setPayday([15, 30])}
              />
              <ChoiceChip
                label="15 y último día"
                selected={payday[0] === 15 && payday[1] === 31}
                onPress={() => setPayday([15, 31])}
              />
            </View>
          </View>
        ) : null}

        {usesDay ? (
          <View layout={{ gap: spacing.sm }}>
            <QuestionLabel>
              {isSalary ? '¿Qué día te pagan?' : (template.dayLabel ?? '¿Qué día pagas?')}
            </QuestionLabel>
            <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {DAY_PRESETS.map((preset) => (
                <ChoiceChip
                  key={preset}
                  label={preset === 31 ? 'Último' : String(preset)}
                  selected={!customDayOpen && day === preset}
                  onPress={() => {
                    setDay(preset)
                    setCustomDayOpen(false)
                    if (errors.day) setErrors((prev) => ({ ...prev, day: undefined }))
                  }}
                />
              ))}
              <ChoiceChip
                label="Otro"
                selected={customDayOpen}
                onPress={() => setCustomDayOpen(true)}
              />
            </View>
            {showsCustomDayField ? (
              <TextField
                label="Día exacto (1-31)"
                inputRef={dayInput}
                value={day === 0 ? '' : String(day)}
                keyboardType="numeric"
                placeholder="12"
                accessibilityLabel="Día exacto, entre 1 y 31"
                onBeforeTextChange={(edit) => sanitizeDayInput(edit.proposedText)}
                onChangeText={(nextText) => {
                  setDay(Number.parseInt(nextText, 10) || 0)
                  if (errors.day) setErrors((prev) => ({ ...prev, day: undefined }))
                }}
                error={errors.day}
              />
            ) : errors.day ? (
              <Text
                color={colors.error}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
              >
                {errors.day}
              </Text>
            ) : null}
          </View>
        ) : null}

        {isOneOff ? (
          <View layout={{ gap: spacing.sm }}>
            <MovementContextRow
              label="Fecha"
              icon="calendar"
              value={date === todayISO ? 'Hoy' : formatSpanishDate(date)}
              onPress={() => setCalendarOpen(!calendarOpen)}
            />
            {calendarOpen ? (
              <MovementCalendar
                today={todayISO}
                value={date}
                onMonthChange={() => {}}
                onSelect={(next) => {
                  setDate(next)
                  setCalendarOpen(false)
                }}
              />
            ) : null}
          </View>
        ) : (
          <View layout={{ minHeight: typography.bodySm.lineHeight }}>
            <HelperText>{helper}</HelperText>
          </View>
        )}
      </View>

      <Button title={ctaLabel} variant="primary" fullWidth onPress={save} />
    </View>
  )
}
