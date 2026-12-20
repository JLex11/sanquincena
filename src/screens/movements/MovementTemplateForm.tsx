import { Text, type TextInputRef, View } from 'nitro-ui-renderer'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import { Button, SegmentedControl, sanitizeDayInput, TextField } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { findLastRecordedAmount } from '../../domain/movementMemory'
import { type MovementTemplate, movementTemplateDefaults } from '../../domain/movementTemplates'
import { nextRuleOccurrence } from '../../domain/ruleSchedule'
import type { MovementFrequency, MovementRule } from '../../domain/types'
import { hapticNotification } from '../../native/haptics'
import { useFinancialActions, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { useSheetDraft } from '../useSheetDraft'
import { MovementCalendar, MovementContextRow } from './MovementPickers'

const DAY_PRESETS: ReadonlyArray<number> = [1, 5, 10, 15, 20, 25, 31]

interface FormErrors {
  amount?: string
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
  const amountInput = useRef<MoneyInputHandle | null>(null)
  const titleInput = useRef<TextInputRef | null>(null)
  const dayInput = useRef<TextInputRef | null>(null)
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
    { amount, title, providerId, day, payday, frequency, monthlyBuffer, note, date },
    (saved) => {
      setAmount(saved.amount)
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

  const isProviderLayout = template.layout === 'provider' || template.layout === 'subscription'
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
    if (!Number.isFinite(amount) || amount <= 0) {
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
      else if (nextErrors.amount) amountInput.current?.focus()
      else dayInput.current?.focus()
      return
    }

    saving.current = true
    upsertRule({
      ...(template.layout === 'subscription' ? { subscription: true } : {}),
      title: ruleTitle,
      amount,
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
            if (errors.amount) setErrors((prev) => ({ ...prev, amount: undefined }))
          }}
          error={errors.amount}
        />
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
