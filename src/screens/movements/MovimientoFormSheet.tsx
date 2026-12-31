import { Text, type TextInputRef, View } from 'nitro-ui-renderer'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import {
  AdvancedOptions,
  Button,
  Card,
  EnteringView,
  type FieldQuickAction,
  FormChapter,
  isValidISODateInput,
  RecurrenceSuggestionRow,
  SegmentedControl,
  type SelectOption,
  SheetBackButton,
  SheetFormLayout,
  sanitizeDayInput,
  sanitizeDecimalInput,
  TextField,
  ToggleSwitch,
  useAdaptiveLayout,
} from '../../components/ui'
import { FormRow } from '../../components/ui/FormRow'
import { useMovementLight } from '../../components/ui/MovementLight'
import { captureHistory } from '../../domain/captureHistory'
import { previewCardPurchaseImpact } from '../../domain/cardPurchase'
import type { MovementDraft } from '../../domain/chat/types'
import {
  BUSINESS_INCOME_CATEGORIES,
  expenseCategory,
  expenseCategoryChoicesForProfile,
  suggestedExpenseCategory,
  UNCATEGORIZED,
} from '../../domain/expenseCategory'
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
  OPERATING_POCKET_ID,
  pocketDisplayLabel,
  pocketImpact,
  pocketName,
} from '../../domain/pockets'
import { editablePayment, paymentChanges } from '../../domain/recordedEdit'
import { recurrenceCadenceLabel } from '../../domain/recurrence/cadence'
import { hasActiveRecurringRuleMatch } from '../../domain/recurrence/suggest'
import type { RecurrencePattern } from '../../domain/recurrence/types'
import type { TrmSnapshot } from '../../domain/trm'
import type { MovementFrequency, MovementKind, PocketId } from '../../domain/types'
import { vehiclePaymentSource } from '../../domain/vehicleGoalActions'
import { hapticNotification } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import {
  useBudgets,
  useFinancialActions,
  useFinancialState,
  usePayCycle,
  usePocketAvailability,
  useTodayISO,
} from '../../state/financialSelectors'
import { useActiveProfileId } from '../../state/ProfileStore'
import { useRecurrence } from '../../state/RecurrenceStore'
import { fetchLatestTrm, getCachedTrm } from '../../state/trmService'
import { useTheme } from '../../theme/tokens'
import { pocketFunding } from '../timeline/pocketFunding'
import { useSheetBack, useSheetDraft } from '../useSheetDraft'
import {
  FrequencyPicker,
  MovementCalendar,
  MovementContextCard,
  MovementContextRow,
  MovementDateField,
  TemplatePicker,
} from './MovementPickers'
import { MovementTemplateForm } from './MovementTemplateForm'
import {
  alreadyRecorded,
  captureDefaults,
  recordedMovement,
  scheduledMatch,
} from './recordedMovement'
import { isValidPaymentDay, reviewMovementSchedule } from './reviewMovementSchedule'
import { useRecurrenceHint } from './useRecurrenceHint'

export interface MovimientoFormSheetProps {
  navigation: StackNavigationProp<RootStackParamList, 'MovimientoFormSheet'>
  route: ScreenRouteProp<RootStackParamList, 'MovimientoFormSheet'>
}

interface FormErrors {
  title?: string
  amount?: string
  foreignAmount?: string
  exchangeRate?: string
  start?: string
  day?: string
  semimonthlyDays?: string
  end?: string
  installments?: string
}

type PaymentStatus = 'pending' | 'paid'

const INSTALLMENT_PRESETS = [1, 3, 6, 12] as const

function formatTrmRate(rate: number): string {
  const rounded = Math.round(rate * 100) / 100
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, '')
}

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

export function MovimientoFormSheet({ navigation, route }: MovimientoFormSheetProps) {
  const [revision, reset] = useState(0)
  const resetEditor = useCallback(() => reset((prev) => prev + 1), [])
  return (
    <MovementEditor key={revision} route={route} navigation={navigation} onReset={resetEditor} />
  )
}

function MovementEditor({
  navigation,
  route,
  onReset,
}: MovimientoFormSheetProps & { onReset: () => void }) {
  const state = useFinancialState()
  const availability = usePocketAvailability()
  const illuminate = useMovementLight()
  const todayISO = useTodayISO()
  const {
    upsertRule,
    deleteRule,
    recordCardPurchase,
    registerPaidRule,
    toggleOccurrencePaid,
    editRecording,
    offerRecordingUndo,
  } = useFinancialActions()
  const { colors, fonts, radii, spacing, typography, fontScale } = useTheme()
  const { adaptive, usableHeight } = useAdaptiveLayout()
  const existing = state.rules.find((item) => item.id === route.params?.ruleId)
  const onceKey =
    existing?.frequency === 'once' ? `${existing.id}:${existing.startDateISO}` : undefined
  const paymentKey = route.params?.paymentKey
  const recordedKey =
    paymentKey ??
    (onceKey &&
    (state.paidOccurrenceKeys[onceKey] || state.paidOccurrencePartials?.[onceKey]?.length)
      ? onceKey
      : undefined)
  const [editingKey] = useState(recordedKey)
  const recording = useMemo(
    () =>
      editingKey && editingKey === recordedKey ? editablePayment(state, editingKey) : undefined,
    [editingKey, recordedKey, state],
  )
  const invalidEdit = Boolean(
    (paymentKey !== undefined && (!recording || recording.id !== existing?.id)) ||
      (route.params?.ruleId &&
        (!existing || editingKey !== recordedKey || (editingKey && !recording))),
  )
  const paidAt = editingKey ? state.paidOccurrenceSnapshots?.[editingKey]?.paidAtISO : undefined
  const draft: MovementDraft | undefined = route.params?.draft
  const cycle = usePayCycle()
  const editingSalary =
    existing && existing.id === cycle.ruleId && /^(salario|sueldo)$/i.test(existing.title.trim())
  const recordedKind =
    existing || route.params?.templateId || route.params?.recurrencePatternKey
      ? undefined
      : route.params?.recordedKind
  // Editing an existing rule can still receive scenario values to prefill the
  // edit; the rule id keeps the update in place.
  const initial =
    recording ??
    (existing !== undefined && draft !== undefined
      ? { ...existing, ...draft }
      : (existing ?? draft))
  const routeTemplate = getMovementTemplate(route.params?.templateId)
  const creditCards = useMemo(
    () => state.debts.filter((d) => d.active && d.kind === 'credit_card'),
    [state.debts],
  )

  const pickerEnabled =
    !recordedKind &&
    existing === undefined &&
    draft === undefined &&
    routeTemplate === undefined &&
    route.params?.recurrencePatternKey === undefined
  const [templateId, setTemplateId] = useState<MovementTemplateId | undefined>(routeTemplate?.id)
  const activeTemplate = getMovementTemplate(templateId)
  const [showTemplatePicker, setShowTemplatePicker] = useState(pickerEnabled)

  const [title, setTitle] = useState(initial?.title ?? '')
  const [amount, setAmount] = useState(initial?.amount ?? 0)
  const [useUsd, setUseUsd] = useState(
    Boolean(
      existing?.foreignCurrency === 'USD' &&
        existing?.foreignAmount !== undefined &&
        existing.foreignAmount > 0 &&
        existing?.exchangeRate !== undefined &&
        existing.exchangeRate > 0,
    ),
  )
  const [usdAmountText, setUsdAmountText] = useState(
    existing?.foreignAmount !== undefined && existing.foreignAmount > 0
      ? String(existing.foreignAmount)
      : '',
  )
  const [exchangeRateText, setExchangeRateText] = useState(
    existing?.exchangeRate !== undefined && existing.exchangeRate > 0
      ? String(existing.exchangeRate)
      : '',
  )
  const [trmSnapshot, setTrmSnapshot] = useState<TrmSnapshot | null>(() => getCachedTrm())
  const [trmLoading, setTrmLoading] = useState(false)
  const [trmStale, setTrmStale] = useState(false)
  const [trmOffline, setTrmOffline] = useState(false)
  const exchangeRateEditedManuallyRef = useRef(
    Boolean(existing?.exchangeRate !== undefined && existing.exchangeRate > 0),
  )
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
  const [kind, setKind] = useState<MovementKind>(initial?.kind ?? recordedKind ?? 'expense')
  const [frequency, setFrequency] = useState<MovementFrequency>(
    recordedKind ? 'once' : (initial?.frequency ?? 'once'),
  )
  const [pocketId, setPocketId] = useState<PocketId>(initial?.pocketId ?? OPERATING_POCKET_ID)
  const [chosenStatus, setPaymentStatus] = useState<PaymentStatus>('pending')
  // Active pockets stay selectable; a rule saved with a pocket that was later
  // archived keeps that pocket in the list so editing never loses it.
  const pocketOptions = useMemo(() => {
    const active = activePockets(state)
    const current = state.pockets.find((pocket) => pocket.id === pocketId)
    if (
      !recordedKind &&
      current?.archived === true &&
      !active.some((pocket) => pocket.id === current.id)
    ) {
      return [...active, current]
    }
    return active
  }, [pocketId, state, recordedKind])
  const [selectedCardId, setSelectedCardId] = useState<string | undefined>(undefined)
  const [installmentsText, setInstallmentsText] = useState('1')
  const [interestFree, setInterestFree] = useState(false)
  const [start, setStart] = useState(recordedKind ? todayISO : (initial?.startDateISO ?? todayISO))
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
  const budgets = useBudgets()
  const activeProfile = useActiveProfileId()
  const [category, setCategory] = useState(
    kind === 'expense' && initial?.category
      ? expenseCategory(initial.category)
      : (initial?.category ?? ''),
  )
  const [categoryEdited, setCategoryEdited] = useState(false)
  const [pocketEdited, setPocketEdited] = useState(false)
  const quickExpense =
    recordedKind === 'expense' &&
    kind === 'expense' &&
    !initial &&
    frequency === 'once' &&
    isValidISODateInput(start) &&
    start <= todayISO &&
    !selectedCardId
  const history = quickExpense ? captureHistory(state, todayISO) : undefined
  const hint = history?.match(title)
  const frequent = useMemo(() => history?.suggestions(title), [history, title])
  const { pocketId: candidatePocket, category: displayCategory } = useMemo(
    () =>
      captureDefaults(
        state,
        { kind, title, amount, category, categoryEdited, pocketId, pocketEdited },
        start,
        hint,
      ),
    [state, kind, title, amount, category, categoryEdited, pocketId, pocketEdited, start, hint],
  )
  const effectivePocketId =
    editingKey || pocketOptions.some((option) => option.id === candidatePocket)
      ? candidatePocket
      : OPERATING_POCKET_ID
  const inferredCategory =
    kind === 'expense' && recordedKind === 'expense' && !displayCategory.trim() && !categoryEdited
      ? suggestedExpenseCategory(title)
      : undefined
  const savedCategory =
    kind === 'expense'
      ? expenseCategory(displayCategory.trim() || inferredCategory)
      : category.trim()
  const chooseCategory = (value: string) => {
    setCategoryEdited(true)
    setCategory(value)
  }
  const [errors, setErrors] = useState<FormErrors>({})
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [context, setContext] = useState<
    'form' | 'frequency' | 'paymentMethod' | 'pocket' | 'startCalendar' | 'endCalendar'
  >('form')
  const [openDateActions, setOpenDateActions] = useState<'start' | 'end' | null>(null)
  const [, setCalendarRevision] = useState(0)
  const savingRef = useRef(false)
  const titleInput = useRef<TextInputRef | null>(null)
  const amountInput = useRef<MoneyInputHandle | null>(null)
  const usdAmountInput = useRef<TextInputRef | null>(null)
  const exchangeRateInput = useRef<TextInputRef | null>(null)
  const installmentsInput = useRef<TextInputRef | null>(null)
  const dayInput = useRef<TextInputRef | null>(null)
  const firstDayInput = useRef<TextInputRef | null>(null)
  const secondDayInput = useRef<TextInputRef | null>(null)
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

  const { recovery, clearDraft } = useSheetDraft(
    editingKey
      ? `movement:correction:${editingKey}`
      : recordedKind && !draft
        ? `movement:recorded:${recordedKind}`
        : `movement:${JSON.stringify([route.params?.ruleId, route.params?.recurrencePatternKey, draft])}`,
    {
      title,
      amount,
      useUsd,
      usdAmountText,
      exchangeRateText,
      kind,
      frequency,
      pocketId,
      paymentStatus: chosenStatus,
      selectedCardId,
      installmentsText,
      interestFree,
      start,
      end,
      day,
      semimonthlyDayA,
      semimonthlyDayB,
      dayEditedManually,
      startEditedManually,
      category,
      categoryEdited,
      pocketEdited,
      patternKey: acceptedPatternKeyRef.current,
    },
    (saved) => {
      setTitle(saved.title)
      setAmount(saved.amount)
      setUseUsd(saved.useUsd ?? false)
      setUsdAmountText(saved.usdAmountText ?? '')
      setExchangeRateText(saved.exchangeRateText ?? '')
      if (saved.exchangeRateText) {
        exchangeRateEditedManuallyRef.current = true
      }
      setKind(saved.kind)
      setFrequency(saved.frequency)
      const validPocket = pocketOptions.some((option) => option.id === saved.pocketId)
      const validCard =
        !saved.selectedCardId || creditCards.some((card) => card.id === saved.selectedCardId)
      if (validPocket) setPocketId(saved.pocketId)
      setPaymentStatus(saved.paymentStatus)
      setSelectedCardId(validCard ? saved.selectedCardId : undefined)
      setInstallmentsText(saved.installmentsText)
      setInterestFree(saved.interestFree)
      setStart(saved.start)
      setEnd(saved.end)
      setDay(saved.day)
      setSemimonthlyDayA(saved.semimonthlyDayA)
      setSemimonthlyDayB(saved.semimonthlyDayB)
      setDayEditedManually(saved.dayEditedManually)
      setStartEditedManually(saved.startEditedManually)
      setCategory(saved.category)
      setCategoryEdited(saved.categoryEdited ?? Boolean(saved.category))
      setPocketEdited(saved.pocketEdited ?? true)
      acceptedPatternKeyRef.current = saved.patternKey
      setErrors(
        validCard && validPocket
          ? {}
          : {
              amount:
                'El medio de pago del borrador ya no está disponible. Revisa el actual antes de guardar.',
            },
      )
    },
  )
  const leaveSubview = useCallback(() => {
    if (context !== 'form') setContext('form')
    else setConfirmDelete(false)
  }, [context])
  const dismissSubview = context !== 'form' || confirmDelete ? leaveSubview : undefined
  const back = dismissSubview ?? (pickerEnabled && !showTemplatePicker ? onReset : undefined)
  const close = useSheetBack(navigation, back, dismissSubview)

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
      !recordedKind &&
      existing === undefined &&
      draft === undefined &&
      !isTemplate &&
      !hasMatchingRecurringRule,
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
      if (errors.start || errors.end)
        setErrors((prev) => ({
          ...prev,
          start: undefined,
          end: end && end >= nextStart && isValidISODateInput(end) ? undefined : prev.end,
        }))
      if (!dayEditedManually && isValidISODateInput(nextStart)) {
        const parsedDay = Number(nextStart.slice(8, 10))
        if (parsedDay >= 1 && parsedDay <= 31) {
          setDay(String(parsedDay))
        }
      }
    },
    [dayEditedManually, errors.start, errors.end, end],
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
        category: savedCategory,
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
    savedCategory,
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
  const schedule = useMemo(() => {
    const month = Number(start.slice(5, 7))
    return {
      frequency,
      startDateISO: start,
      ...(frequency !== 'once' && end ? { endDateISO: end } : {}),
      ...(usesDayOfMonth ? { dayOfMonth: Number(day) } : {}),
      ...(usesSemimonthly
        ? {
            semimonthlyDays: [Number(semimonthlyDayA), Number(semimonthlyDayB)] as [number, number],
          }
        : {}),
      ...(frequency === 'semiannual'
        ? {
            semiannualMonths:
              existing?.frequency === 'semiannual' &&
              existing.startDateISO.slice(5, 7) === start.slice(5, 7) &&
              existing.semiannualMonths
                ? existing.semiannualMonths
                : ([month, ((month + 5) % 12) + 1] as [number, number]),
          }
        : {}),
    }
  }, [
    frequency,
    start,
    end,
    usesDayOfMonth,
    day,
    usesSemimonthly,
    semimonthlyDayA,
    semimonthlyDayB,
    existing,
  ])
  const { issues: scheduleIssues, preview: recurrencePreview } = useMemo(
    () =>
      reviewMovementSchedule(
        isCardPurchase ? { frequency: 'once', startDateISO: start } : schedule,
        todayISO,
      ),
    [isCardPurchase, start, schedule, todayISO],
  )
  const pocketSummary = pocketName(state, effectivePocketId)
  const showPaymentMethod = !existing && kind === 'expense' && creditCards.length > 0
  // "Ya pagado" only applies to a brand-new one-off movement dated today or
  // earlier; its single occurrence is paid when the form saves.
  const canMarkPaid =
    !existing &&
    !isCardPurchase &&
    frequency === 'once' &&
    isValidISODateInput(start) &&
    start <= todayISO
  const entry = recordedKind
    ? recordedMovement(recordedKind, title, start > todayISO, isCardPurchase)
    : undefined
  const supportsForeignCurrency =
    !editingKey &&
    !isCardPurchase &&
    !entry &&
    (frequency !== 'once' ||
      Boolean(route.params?.subscription) ||
      Boolean(existing?.subscription) ||
      existing?.foreignCurrency === 'USD')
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
    if (!supportsForeignCurrency || !useUsd) return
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
  }, [supportsForeignCurrency, useUsd, todayISO, syncForeignAmount])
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
  const paymentStatus = entry?.paymentStatus ?? chosenStatus
  const markAsPaid = canMarkPaid && paymentStatus === 'paid'
  const paymentPocket = pocketOptions.find((pocket) => pocket.id === effectivePocketId)
  const changes =
    editingKey && amount > 0
      ? paymentChanges(state, editingKey, { amount, pocketId: effectivePocketId })
      : markAsPaid && kind === 'expense' && paymentPocket && amount > 0
        ? [{ pocket: paymentPocket, ...pocketImpact(paymentPocket, -amount) }]
        : []
  const negativeAction = changes.some((change) => change.overdrawn)
    ? 'Dejar en negativo'
    : undefined
  const otherAction =
    kind === 'income'
      ? 'Guardar como otro ingreso'
      : negativeAction
        ? 'Otro gasto en negativo'
        : 'Guardar como otro gasto'
  const scheduled = useMemo(
    () =>
      markAsPaid
        ? scheduledMatch(state, { kind, title, amount, pocketId: effectivePocketId }, start)
        : undefined,
    [markAsPaid, state, kind, title, amount, effectivePocketId, start],
  )
  const fundingWarning = (id: PocketId) =>
    markAsPaid && kind === 'expense'
      ? pocketFunding(availability.get(id), amount, scheduled?.key).warning
      : undefined
  const duplicate = useMemo(
    () =>
      markAsPaid && !scheduled
        ? alreadyRecorded(state, { kind, title, amount, pocketId: effectivePocketId }, start)
        : undefined,
    [markAsPaid, scheduled, state, kind, title, amount, effectivePocketId, start],
  )
  const quickPocket = entry && markAsPaid && !scheduled && !duplicate ? paymentPocket : undefined
  // Keep the amount field still when the first digit reveals the balance and funding warning.
  const pinQuickAction = quickPocket && !adaptive && usableHeight >= 640 && fontScale <= 1.2
  const preview = quickPocket
    ? (changes[0] ?? pocketImpact(quickPocket, kind === 'income' ? amount : -amount))
    : undefined
  const quickWarning =
    quickPocket && amount > 0 && !preview?.overdrawn ? fundingWarning(quickPocket.id) : undefined
  const paidStatusLabel = kind === 'income' ? 'Ya recibido' : 'Ya pagado'
  useEffect(() => {
    if (!canMarkPaid) setPaymentStatus('pending')
  }, [canMarkPaid])
  const categoryField = (
    <TextField
      label="Categoría"
      value={displayCategory}
      placeholder={
        kind === 'income'
          ? activeProfile === 'business'
            ? 'Ej. Ventas, Servicios prestados'
            : 'Ej. Nómina, Ventas'
          : (inferredCategory ?? UNCATEGORIZED)
      }
      compactQuickActions
      quickActions={
        kind === 'expense'
          ? expenseCategoryChoicesForProfile(activeProfile, budgets).map((label) => ({
              label,
              active: label === savedCategory,
              onPress: () => chooseCategory(label),
            }))
          : activeProfile === 'business'
            ? BUSINESS_INCOME_CATEGORIES.map((label) => ({
                label,
                active: label === savedCategory,
                onPress: () => chooseCategory(label),
              }))
            : undefined
      }
      onChangeText={chooseCategory}
    />
  )
  const advancedSummary = isCardPurchase
    ? category.trim() || 'Categoría opcional'
    : `${pocketSummary}${category.trim() ? ` · ${category.trim()}` : ''}${
        canMarkPaid ? ` · ${markAsPaid ? paidStatusLabel : 'Pendiente'}` : ''
      }`

  const reportErrors = (issues: FormErrors) => {
    setErrors(issues)
    if (issues.title) titleInput.current?.focus()
    else if (issues.foreignAmount) usdAmountInput.current?.focus()
    else if (issues.exchangeRate) exchangeRateInput.current?.focus()
    else if (issues.amount) amountInput.current?.focus()
    else if (issues.start) setContext('startCalendar')
    else if (issues.installments) installmentsInput.current?.focus()
    else if (issues.day) dayInput.current?.focus()
    else if (issues.semimonthlyDays)
      (isValidPaymentDay(Number(semimonthlyDayA)) ? secondDayInput : firstDayInput).current?.focus()
    else if (issues.end) setContext('endCalendar')
  }
  const save = (useScheduled = false) => {
    if (savingRef.current || invalidEdit) return
    const nextErrors: FormErrors = editingKey ? {} : { ...scheduleIssues }
    const trimmedTitle = entry?.title ?? title.trim()
    if (trimmedTitle.length === 0) {
      nextErrors.title = 'Ingresa un nombre para el movimiento.'
    }
    if (supportsForeignCurrency && useUsd) {
      if (parsedUsdAmount === undefined) {
        nextErrors.foreignAmount = 'Ingresa un monto en USD mayor a 0.'
      }
      if (parsedExchangeRate === undefined) {
        nextErrors.exchangeRate = 'Ingresa una TRM válida mayor a 0.'
      }
    }
    const effectiveAmount =
      supportsForeignCurrency && useUsd && computedForeignCop !== undefined
        ? computedForeignCop
        : amount
    if (!Number.isFinite(effectiveAmount) || effectiveAmount <= 0) {
      nextErrors.amount = 'El monto debe ser mayor a $0.'
    }
    if (isCardPurchase) {
      if (start > todayISO) nextErrors.start = 'Selecciona hoy o una fecha anterior para la compra.'
      if (parsedInstallments === null) {
        nextErrors.installments = 'Ingresa un número de cuotas entre 1 y 120.'
      }
      if (Object.keys(nextErrors).length > 0) {
        hapticNotification('warning')
        reportErrors(nextErrors)
        return
      }
      savingRef.current = true
      const result = recordCardPurchase({
        debtId: selectedCard.id,
        title: trimmedTitle,
        amount,
        category: savedCategory,
        purchaseDateISO: start,
        installmentsTotal: parsedInstallments!,
        interestFree: parsedInstallments === 1 ? true : interestFree,
      })
      if (!result.ok) {
        hapticNotification('error')
        savingRef.current = false
        reportErrors({ amount: result.error })
        return
      }
      hapticNotification('success')
      illuminate()
      clearDraft()
      navigation.goBack()
      return
    }
    if (Object.keys(nextErrors).length > 0) {
      hapticNotification('warning')
      reportErrors(nextErrors)
      return
    }

    savingRef.current = true
    if (editingKey) {
      const result = editRecording(editingKey, {
        title: trimmedTitle,
        amount,
        pocketId: effectivePocketId,
        category: savedCategory,
      })
      if (!result.ok) {
        savingRef.current = false
        hapticNotification('error')
        reportErrors({ amount: result.error })
        return
      }
      clearDraft()
      hapticNotification('success')
      navigation.goBack()
      return
    }
    if (scheduled && useScheduled) {
      const payment = toggleOccurrencePaid(
        scheduled.key,
        true,
        true,
        start,
        kind === 'expense' && effectivePocketId === OPERATING_POCKET_ID
          ? vehiclePaymentSource(state, scheduled.key, amount, true)
          : undefined,
        kind === 'expense' && category.trim() ? savedCategory : undefined,
        scheduled.paymentPocketId,
      )
      if (!payment.ok) {
        savingRef.current = false
        hapticNotification('error')
        reportErrors({ amount: payment.error ?? 'No se pudo registrar el pago.' })
        return
      }
      illuminate()
      clearDraft()
      hapticNotification('success')
      navigation.goBack()
      return
    }
    const foreignFields =
      supportsForeignCurrency &&
      useUsd &&
      parsedUsdAmount !== undefined &&
      parsedExchangeRate !== undefined
        ? {
            foreignAmount: parsedUsdAmount,
            foreignCurrency: 'USD' as const,
            exchangeRate: parsedExchangeRate,
          }
        : {}
    const input = {
      title: trimmedTitle,
      amount: effectiveAmount,
      ...foreignFields,
      kind,
      pocketId: effectivePocketId,
      ...schedule,
      category: savedCategory,
    }
    if (markAsPaid) {
      const payment = registerPaidRule(input, true)
      if (!payment.ok) {
        hapticNotification('error')
        savingRef.current = false
        reportErrors({ amount: payment.error })
        return
      }
      offerRecordingUndo(payment.occurrenceKey)
      illuminate()
    } else {
      const savedRule = upsertRule({
        ...input,
        ...(route.params?.subscription ? { subscription: true } : {}),
        ...(existing ? { id: existing.id } : {}),
      })
      if (acceptedPatternKeyRef.current !== undefined && frequency !== 'once') {
        accept(acceptedPatternKeyRef.current, savedRule.id)
      }
    }
    hapticNotification('success')
    clearDraft()
    navigation.goBack()
  }

  const applyRecurrenceSuggestion = (pattern: RecurrencePattern) => {
    const suggestion = draftFor(pattern)
    acceptedPatternKeyRef.current = pattern.key
    setKind(suggestion.kind)
    setFrequency(suggestion.frequency)
    setErrors((prev) => ({ ...prev, day: undefined, semimonthlyDays: undefined }))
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
      setErrors((prev) => ({ ...prev, amount: undefined }))
    }
    if (category.trim() === '' && suggestion.category) {
      setCategory(suggestion.category)
    }
    if (!pocketEdited && effectivePocketId === OPERATING_POCKET_ID && suggestion.pocketId) {
      setPocketId(suggestion.pocketId)
    }

    recurrenceHint.markUsed(suggestion.frequency)
  }

  if (invalidEdit)
    return (
      <SheetFormLayout title="Editar movimiento" onClose={close}>
        <Text {...typography.bodyMd} color={colors.onSurface}>
          Este movimiento ya no se puede editar aquí.
        </Text>
      </SheetFormLayout>
    )
  return (
    <SheetFormLayout
      wide
      subtitle={
        paidAt && context === 'form'
          ? `Solo el ${kind === 'expense' ? 'pago' : 'ingreso'} del ${formatSpanishDate(paidAt)}`
          : undefined
      }
      footerPlacement={pinQuickAction ? 'fixed' : 'adaptive'}
      title={
        showTemplatePicker
          ? '¿Qué vas a programar?'
          : activeTemplate
            ? activeTemplate.formTitle
            : context === 'form'
              ? existing
                ? editingKey
                  ? kind === 'income'
                    ? 'Editar ingreso'
                    : 'Editar gasto'
                  : editingSalary
                    ? 'Editar salario'
                    : 'Editar movimiento'
                : (entry?.heading ?? (kind === 'income' ? 'Nuevo ingreso' : 'Nuevo gasto'))
              : context === 'frequency'
                ? 'Repetición'
                : context === 'paymentMethod'
                  ? 'Medio de pago'
                  : context === 'pocket'
                    ? 'Bolsillo'
                    : 'Elegir fecha'
      }
      recovery={!showTemplatePicker && !isTemplate && !dismissSubview ? recovery : null}
      onClose={close}
      leftAction={
        !showTemplatePicker && context !== 'form' ? (
          <SheetBackButton label="Volver al movimiento" onPress={() => setContext('form')} />
        ) : undefined
      }
      rightAction={
        !showTemplatePicker && context === 'form' && pickerEnabled ? (
          <SheetBackButton label="Volver a las plantillas" onPress={onReset} />
        ) : undefined
      }
      footer={
        context === 'form' && !showTemplatePicker && !isTemplate ? (
          <View layout={{ gap: spacing.sm }}>
            {quickPocket && preview ? (
              <View
                layout={{ minHeight: 2 * typography.bodySm.lineHeight, justifyContent: 'center' }}
              >
                <Text
                  {...typography.bodySm}
                  color={preview.overdrawn ? colors.error : colors.onSurface}
                  font={fonts.tabularBold}
                >
                  {amount > 0
                    ? `${quickPocket.name} · ${formatCOP(preview.before)} → ${formatCOP(preview.after)}`
                    : `${quickPocket.name} · Saldo actual ${formatCOP(preview.before)}`}
                </Text>
                {quickWarning ? (
                  <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                    {quickWarning}
                  </Text>
                ) : null}
              </View>
            ) : (
              changes.map(({ pocket, before, after, overdrawn }) => (
                <Text
                  key={pocket.id}
                  color={overdrawn ? colors.error : colors.onSurfaceVariant}
                  {...typography.bodySm}
                >
                  {[
                    `${pocket.name} · ${formatCOP(before)} → ${formatCOP(after)}`,
                    !overdrawn && fundingWarning(pocket.id),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              ))
            )}
            {recording &&
            amount > 0 &&
            !changes.length &&
            (amount !== recording.amount || effectivePocketId !== recording.pocketId) ? (
              <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                Tu saldo no cambiará.
              </Text>
            ) : null}
            {scheduled ? (
              <>
                {negativeAction ? (
                  <Text {...typography.bodySm} color={colors.onSurface}>
                    {`${scheduled.title} · ${formatSpanishDate(scheduled.dateISO, 'short')}`}
                  </Text>
                ) : null}
                <Button
                  title={
                    negativeAction ??
                    `Confirmar ${scheduled.title}${scheduled.dateISO === start ? '' : ` · ${formatSpanishDate(scheduled.dateISO, 'short')}`}`
                  }
                  onPress={() => save(true)}
                />
                <Button variant="ghost" title={otherAction} onPress={() => save()} />
              </>
            ) : duplicate ? (
              <>
                <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                  Ya registraste «{duplicate.title}» en esta fecha.
                </Text>
                <Button variant="ghost" title={otherAction} onPress={() => save()} />
              </>
            ) : (
              <Button
                title={
                  negativeAction ??
                  entry?.action ??
                  (existing ? 'Guardar cambios' : isCardPurchase ? 'Guardar compra' : 'Guardar')
                }
                accessibilityLabel={
                  negativeAction ??
                  entry?.action ??
                  (existing
                    ? 'Guardar cambios'
                    : isCardPurchase
                      ? 'Guardar compra en tarjeta'
                      : 'Guardar movimiento')
                }
                variant="primary"
                fullWidth
                onPress={() => save()}
              />
            )}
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
            setErrors((prev) => ({
              ...prev,
              day: undefined,
              semimonthlyDays: undefined,
              end: undefined,
            }))
            recurrenceHint.markFrequencyChanged()
            setContext('form')
          }}
        />
      ) : context === 'paymentMethod' ? (
        <FrequencyPicker<string>
          key="paymentMethod"
          options={[
            ...pocketOptions.map((pocket) => ({
              value: `pocket:${pocket.id}`,
              label: pocketDisplayLabel(pocket),
              detail: [formatCOP(pocket.balance), fundingWarning(pocket.id)]
                .filter(Boolean)
                .join(' · '),
            })),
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
              setPocketEdited(true)
              setPocketId(choice.slice('pocket:'.length))
            }
            setContext('form')
          }}
        />
      ) : context === 'pocket' ? (
        <FrequencyPicker<PocketId>
          key="pocket"
          options={pocketOptions.map((pocket) => ({
            value: pocket.id,
            label: pocketDisplayLabel(pocket),
            detail: [formatCOP(pocket.balance), fundingWarning(pocket.id)]
              .filter(Boolean)
              .join(' · '),
          }))}
          value={effectivePocketId}
          onSelect={(nextPocketId) => {
            setPocketEdited(true)
            setPocketId(nextPocketId)
            setContext('form')
          }}
        />
      ) : context === 'startCalendar' || context === 'endCalendar' ? (
        <>
          {(context === 'startCalendar' ? errors.start : errors.end) ? (
            <Text color={colors.error} {...typography.bodySm}>
              {context === 'startCalendar' ? errors.start : errors.end}
            </Text>
          ) : null}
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
        </>
      ) : (
        <>
          {!entry && !editingKey ? (
            <>
              <FormChapter title="Tipo y monto" />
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
            </>
          ) : null}

          <FormRow
            first={
              <MoneyInput
                label="Monto"
                ref={amountInput}
                autoFocus={!!entry && amount === 0 && !recovery}
                accessibilityIdentifier="movement-amount"
                value={amount}
                onChangeValue={(value) => {
                  setAmount(value)
                  if (useUsd) setUseUsd(false)
                  if (errors.amount) setErrors((prev) => ({ ...prev, amount: undefined }))
                }}
                error={errors.amount}
              />
            }
            second={
              <TextField
                label={entry ? 'Nombre (opcional)' : 'Nombre'}
                inputRef={titleInput}
                value={title}
                quickActions={frequent?.map((item) => ({
                  label: item.title,
                  onPress: () => setTitle(item.title),
                }))}
                placeholder={
                  kind === 'income'
                    ? activeProfile === 'business'
                      ? 'Ej. Venta del día'
                      : 'Ej. Venta'
                    : activeProfile === 'business'
                      ? 'Ej. Insumos, Arriendo local'
                      : entry
                        ? 'Ej. Almuerzo'
                        : 'Ej. Arriendo'
                }
                onChangeText={(nextText) => {
                  setTitle(nextText)
                  if (errors.title) setErrors((prev) => ({ ...prev, title: undefined }))
                }}
                error={errors.title}
              />
            }
          />

          {supportsForeignCurrency ? (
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
                    <Text
                      {...typography.bodySm}
                      color={colors.onSurfaceVariant}
                      layout={{ flex: 1 }}
                    >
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
                    <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                      {`Equivalente calculado: ${formatCOP(computedForeignCop)}`}
                    </Text>
                  ) : null}
                </>
              ) : null}
            </View>
          ) : null}

          {hintMatch && !isCardPurchase ? (
            <RecurrenceSuggestionRow
              compact
              title={`Parece ${recurrenceCadenceLabel(hintMatch.pattern.cadence).toLowerCase()}`}
              actionLabel="Usar repetición"
              detail={`${formatCOP(hintMatch.pattern.amount)} · ${recurrenceCadenceLabel(hintMatch.pattern.cadence)} · ${hintMatch.pattern.evidence.count} pagos`}
              onAction={() => applyRecurrenceSuggestion(hintMatch.pattern)}
              onDismiss={recurrenceHint.dismiss}
              dismissLabel="Descartar sugerencia de recurrencia"
            />
          ) : null}

          {editingKey ? (
            <MovementContextRow
              label="Bolsillo"
              value={pocketSummary}
              icon="wallet"
              onPress={() => setContext('pocket')}
            />
          ) : entry ? (
            <>
              {showPaymentMethod || pocketOptions.length > 1 ? (
                <MovementContextRow
                  label={
                    kind === 'income' ? 'Recibir en' : showPaymentMethod ? 'Pagar con' : 'Desde'
                  }
                  value={selectedCard ? `Tarjeta · ${selectedCard.name}` : pocketSummary}
                  icon={selectedCard ? 'debts' : 'wallet'}
                  onPress={() => setContext(showPaymentMethod ? 'paymentMethod' : 'pocket')}
                />
              ) : null}
              <MovementContextRow
                label="Fecha"
                value={start === todayISO ? 'Hoy' : formatSpanishDate(start)}
                icon="calendar"
                onPress={() => setContext('startCalendar')}
              />
            </>
          ) : (
            <>
              <FormChapter
                title={showPaymentMethod ? 'Fecha y medio de pago' : 'Fecha y frecuencia'}
              />
              <FormRow
                minimum={324}
                first={
                  <MovementDateField
                    label={isCardPurchase || frequency === 'once' ? 'Fecha' : 'Primera fecha'}
                    value={start}
                    actions={startQuickActions}
                    open={openDateActions === 'start'}
                    onToggle={() =>
                      setOpenDateActions((current) => (current === 'start' ? null : 'start'))
                    }
                    onCalendar={() => {
                      setOpenDateActions(null)
                      setContext('startCalendar')
                    }}
                    error={errors.start}
                  />
                }
                second={
                  <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
                    {showPaymentMethod ? (
                      <MovementContextCard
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

                    {!isCardPurchase ? (
                      <MovementContextCard
                        label="Repetición"
                        value={
                          FREQUENCY_OPTIONS.find((option) => option.value === frequency)?.label ??
                          ''
                        }
                        icon="repeat"
                        onPress={() => setContext('frequency')}
                      />
                    ) : null}
                  </View>
                }
              />
            </>
          )}
          {isCardPurchase ? (
            <View layout={{ gap: spacing.sm }}>
              {!entry ? (
                <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                  Para repetir este gasto, paga desde un bolsillo.
                </Text>
              ) : null}
              <TextField
                label="Cuotas"
                inputRef={installmentsInput}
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
                    setErrors((prev) => ({ ...prev, installments: undefined }))
                  },
                }))}
                error={errors.installments}
              />

              {parsedInstallments !== null && parsedInstallments > 1 ? (
                <ToggleSwitch
                  label="Cuotas sin intereses"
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
                      ? 'Tu saldo bajaría del mínimo'
                      : 'Así cambiaría tu pago'}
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
                    {`Saldo estimado ese día: ${formatCOP(cardImpactPreview.projectedTotalOnDueDate)}`}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {!editingKey && usesSemimonthly ? (
            <View layout={{ gap: spacing.sm }}>
              <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
                <View layout={{ flex: 1 }}>
                  <TextField
                    label="Primer pago"
                    inputRef={firstDayInput}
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
                    inputRef={secondDayInput}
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

          {!editingKey && !isCardPurchase && frequency !== 'once' ? (
            <>
              {usesDayOfMonth ? (
                <TextField
                  label="Día del mes"
                  inputRef={dayInput}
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
              {recurrencePreview ? (
                <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                  {recurrencePreview}
                </Text>
              ) : null}
            </>
          ) : null}

          {entry || editingKey ? (
            categoryField
          ) : (
            <AdvancedOptions
              title="Más detalles"
              summary={advancedSummary}
              onExpandedChange={(open) => {
                if (!open) setConfirmDelete(false)
                setCalendarRevision((revision) => revision + 1)
              }}
            >
              {canMarkPaid ? (
                <View layout={{ gap: spacing.xs }}>
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.labelMd.fontSize}
                    lineHeight={typography.labelMd.lineHeight}
                    fontWeight="semibold"
                  >
                    Estado del pago
                  </Text>
                  <SegmentedControl<PaymentStatus>
                    options={[
                      { value: 'pending', label: 'Pendiente', icon: 'clock' },
                      { value: 'paid', label: paidStatusLabel, icon: 'check' },
                    ]}
                    value={paymentStatus}
                    onChange={setPaymentStatus}
                    fullWidth
                  />
                </View>
              ) : null}

              {!isCardPurchase ? (
                <MovementContextRow
                  label="Bolsillo"
                  value={pocketName(state, effectivePocketId)}
                  icon="wallet"
                  onPress={() => setContext('pocket')}
                />
              ) : null}

              {categoryField}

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
                        También se borrarán los ajustes puntuales y las marcas de pago.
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
                          title="Eliminar"
                          accessibilityLabel="Confirmar eliminación"
                          variant="destructive"
                          size="sm"
                          layout={{ flex: 1 }}
                          onPress={() => {
                            if (savingRef.current) return
                            savingRef.current = true
                            hapticNotification('success')
                            deleteRule(existing.id)
                            clearDraft()
                            navigation.goBack()
                          }}
                        />
                      </View>
                    </Card>
                  ) : (
                    <Button
                      title="Eliminar movimiento"
                      variant="destructiveGhost"
                      fullWidth
                      onPress={() => {
                        hapticNotification('warning')
                        setConfirmDelete(true)
                      }}
                    />
                  )}
                </View>
              ) : null}
            </AdvancedOptions>
          )}
          {isCardPurchase || (!entry && !existing && !changes.length) ? (
            <Text color={colors.onSurfaceVariant} {...typography.bodySm}>
              {isCardPurchase
                ? 'El cobro va a tu tarjeta. Tu saldo de hoy no cambia.'
                : markAsPaid
                  ? kind === 'income'
                    ? 'Quedará registrado como recibido en tu proyección.'
                    : 'Quedará registrado como pagado en tu proyección.'
                  : 'Quedará pendiente en tu proyección.'}
            </Text>
          ) : null}
        </>
      )}
    </SheetFormLayout>
  )
}
