import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { MoneyInput } from '../../components/MoneyInput'
import { ProjectionChart } from '../../components/ProjectionChart'
import {
  Badge,
  Button,
  Card,
  EnteringView,
  type FieldQuickAction,
  FormChapter,
  type SegmentedOption,
  SelectField,
  SheetFormLayout,
  sanitizeDecimalInput,
  TextField,
  useDiscardGuard,
} from '../../components/ui'
import { estimateMonthlyPayment } from '../../domain/amortization'
import type { MovementDraft } from '../../domain/chat/types'
import { addDaysISO, formatCOP, formatSpanishDate } from '../../domain/format'
import { describeRuleSchedule } from '../../domain/frequency'
import { projectCashFlow } from '../../domain/projection'
import { ruleOccurrenceDatesBetween } from '../../domain/ruleSchedule'
import type { FinancialState, MovementRule, SimulationPatch } from '../../domain/types'
import { hapticNotification } from '../../native/haptics'
import type {
  ResumenStackParamList,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import {
  useActiveScenarioName,
  useFinancialActions,
  useFinancialSimulation,
  useFinancialState,
  useHorizonDays,
  useProjection,
  useProjectionHorizonDays,
  useSavedScenarios,
  useTodayISO,
} from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { MovementCalendar, MovementDateField } from '../movements/MovementPickers'
import { buildScenarioInsight, type ScenarioInsight } from './scenarioAnalysis'
import { type Duration, monthlyDuration, scenarioSaveStatus } from './scenarioEditor'
import {
  addMonthsISO,
  maxMonthlyExpenseIncrease,
  maxSafeOneTimeSpend,
  minExtraDebtPayment,
  minMonthlyExtra,
} from './scenarioSolve'
import {
  describeScenario,
  emptyScenario,
  hasScenarioChanges,
  monthlyRecurringTotals,
  type ScenarioIntent,
  scenarioKind,
  suggestedScenario,
} from './scenarios'

type MonthlySign = 'add' | 'sub'
type RuleMode = 'cancel' | 'reduce' | 'end'
type DelayOption = '7' | '15' | '30'
type DebtMonths = '6' | '12' | '24' | '36'

const DURATION_OPTIONS: ReadonlyArray<SegmentedOption<Duration>> = [
  { value: 'indefinido', label: 'Indefinido' },
  { value: '3', label: '3 meses' },
  { value: '6', label: '6 meses' },
  { value: '12', label: '12 meses' },
]

const MONTHLY_SIGN_OPTIONS: ReadonlyArray<SegmentedOption<MonthlySign>> = [
  { value: 'add', label: 'Más (+)' },
  { value: 'sub', label: 'Menos (−)' },
]

const RULE_MODE_OPTIONS: ReadonlyArray<SegmentedOption<RuleMode>> = [
  { value: 'cancel', label: 'Cancelar' },
  { value: 'reduce', label: 'Reducir' },
  { value: 'end', label: 'Terminar' },
]

const DELAY_OPTIONS: ReadonlyArray<SegmentedOption<DelayOption>> = [
  { value: '7', label: '7 días' },
  { value: '15', label: '15 días' },
  { value: '30', label: '30 días' },
]

const DEBT_MONTHS_OPTIONS: ReadonlyArray<SegmentedOption<DebtMonths>> = [
  { value: '6', label: '6 meses' },
  { value: '12', label: '12 meses' },
  { value: '24', label: '24 meses' },
  { value: '36', label: '36 meses' },
]

const INTENT_LABELS: Record<ScenarioIntent, string> = {
  purchase: 'Compra',
  income: 'Ingreso extra',
  expense: 'Gasto mensual',
  debt: 'Abono a deudas',
  'adjust-rule': 'Ajuste de gasto',
  financing: 'Compra financiada',
  'income-delay': 'Pago retrasado',
  custom: 'Escenario personalizado',
}

function SectionTitle({ children }: { children: string }) {
  const { colors, typography } = useTheme()
  return (
    <Text
      color={colors.onSurface}
      fontSize={typography.titleMd.fontSize}
      lineHeight={typography.titleMd.lineHeight}
      fontWeight={typography.titleMd.fontWeight}
    >
      {children}
    </Text>
  )
}

function useBodyStyle() {
  const { colors, typography } = useTheme()
  return {
    color: colors.onSurfaceVariant,
    fontSize: typography.bodySm.fontSize,
    lineHeight: typography.bodySm.lineHeight,
  }
}

function PickerCard({
  icon,
  title,
  description,
  onPress,
}: {
  icon: IconName
  title: string
  description: string
  onPress: () => void
}) {
  const { colors, radii, spacing, typography } = useTheme()
  const body = useBodyStyle()
  return (
    <Card variant="surface" padding={spacing.sm} onPress={onPress}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <View
          layout={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}
          style={{ background: colors.surfaceContainer, cornerRadius: radii.full }}
        >
          <Icon
            name={icon}
            resizeMode="contain"
            layout={{ width: 18, height: 18 }}
            style={{ tintColor: colors.primary }}
          />
        </View>
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
          >
            {title}
          </Text>
          <Text {...body}>{description}</Text>
        </View>
        <Icon
          name="arrow"
          resizeMode="contain"
          layout={{ width: 16, height: 16 }}
          style={{ tintColor: colors.outline }}
        />
      </View>
    </Card>
  )
}

function ScenarioDateField({
  label,
  value,
  today,
  minISO,
  onChange,
}: {
  label: string
  value: string
  today: string
  minISO?: string
  onChange: (dateISO: string) => void
}) {
  const { spacing } = useTheme()
  const [open, setOpen] = useState(false)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const toggle = () => {
    setOpen((current) => !current)
    setCalendarOpen(false)
  }

  const oneMonth = addMonthsISO(today, 1)
  const threeMonths = addMonthsISO(today, 3)
  const select = (dateISO: string) => {
    onChange(minISO !== undefined && dateISO < minISO ? minISO : dateISO)
    setCalendarOpen(false)
  }
  const actions: FieldQuickAction[] = [
    {
      label: 'Hoy',
      detail: formatSpanishDate(today, 'medium'),
      active: value === today,
      onPress: () => select(today),
    },
    {
      label: '+1 mes',
      detail: formatSpanishDate(oneMonth, 'medium'),
      active: value === oneMonth,
      onPress: () => select(oneMonth),
    },
    {
      label: '+3 meses',
      detail: formatSpanishDate(threeMonths, 'medium'),
      active: value === threeMonths,
      onPress: () => select(threeMonths),
    },
  ]

  return (
    <View layout={{ gap: spacing.xs }}>
      <MovementDateField
        label={label}
        value={value}
        actions={actions}
        compactActions
        open={open}
        onToggle={toggle}
        onCalendar={() => {
          setOpen(false)
          setCalendarOpen((current) => !current)
        }}
      />
      {calendarOpen ? (
        <MovementCalendar value={value} today={today} onSelect={select} onMonthChange={() => {}} />
      ) : null}
    </View>
  )
}
function MetricRows({ insight }: { insight: ScenarioInsight }) {
  const { colors, fonts, spacing, typography } = useTheme()
  return (
    <View layout={{ gap: spacing.xs }}>
      {insight.metrics.map((metric, index) => {
        const calm =
          insight.verdict === 'safe' ||
          insight.verdict === 'improves' ||
          insight.verdict === 'neutral'
        const toneColor =
          metric.tone === 'negative' && calm
            ? colors.onSurface
            : metric.tone === 'positive'
              ? colors.primary
              : metric.tone === 'negative'
                ? colors.error
                : colors.onSurfaceVariant
        return (
          <View key={metric.key}>
            {index > 0 ? (
              <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            ) : null}
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: spacing.sm,
                paddingVertical: spacing.xs,
              }}
            >
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                {metric.label}
              </Text>
              <Text
                color={toneColor}
                font={fonts.tabularBold}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                {metric.delta}
              </Text>
            </View>
            <View
              layout={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                gap: spacing.sm,
                paddingBottom: spacing.xs,
              }}
            >
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelSm.fontSize}
                lineHeight={typography.labelSm.lineHeight}
              >
                {`Base ${metric.base}`}
              </Text>
              <Text
                color={colors.onSurface}
                fontSize={typography.labelSm.fontSize}
                lineHeight={typography.labelSm.lineHeight}
              >
                {`Esc. ${metric.scenario}`}
              </Text>
            </View>
          </View>
        )
      })}
    </View>
  )
}

function VerdictCard({ insight, chart }: { insight: ScenarioInsight; chart?: ReactNode }) {
  const { colors, motion, spacing, typography } = useTheme()
  const tone =
    insight.verdict === 'negative'
      ? 'error'
      : insight.verdict === 'dip' || insight.verdict === 'tight'
        ? 'warning'
        : insight.verdict === 'improves' || insight.verdict === 'safe'
          ? 'primary'
          : 'neutral'
  const variant =
    insight.verdict === 'negative'
      ? 'error'
      : insight.verdict === 'dip' || insight.verdict === 'tight'
        ? 'warning'
        : 'low'
  const badge =
    insight.verdict === 'safe'
      ? 'Seguro'
      : insight.verdict === 'tight'
        ? 'Justo'
        : insight.verdict === 'improves'
          ? 'Mejora'
          : insight.verdict === 'dip'
            ? 'Riesgo'
            : insight.verdict === 'negative'
              ? 'Déficit'
              : 'Neutro'

  // The verdict recomputes on every keystroke, so only its badge fades when the
  // verdict itself changes: the numbers update without restarting a transition.
  const badgeRef = useRef<ViewRef | null>(null)
  const previousVerdictRef = useRef(insight.verdict)
  useLayoutEffect(() => {
    const previous = previousVerdictRef.current
    previousVerdictRef.current = insight.verdict
    if (previous === insight.verdict) return
    const view = badgeRef.current
    if (!view) return
    view.opacity = 0
    view
      .animate(motion.stateChange, motion.curve, () => {
        view.opacity = 1
      })
      .startAnimation()
  }, [insight.verdict, motion.curve, motion.stateChange])

  return (
    <Card variant={variant} padding={spacing.md} layout={{ gap: spacing.sm }}>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        }}
      >
        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          layout={{ flex: 1 }}
        >
          {insight.headline}
        </Text>
        <View ref={badgeRef}>
          <Badge label={badge} tone={tone} size="sm" />
        </View>
      </View>
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
      >
        {insight.detail}
      </Text>
      {chart}
      <MetricRows insight={insight} />
      {insight.sustainability ? (
        <Text
          color={insight.sustainability.over > 0 ? colors.error : colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
        >
          {insight.sustainability.over > 0
            ? `Tu excedente mensual es ${formatCOP(Math.max(0, insight.sustainability.monthlySurplus))}; este cambio de ${formatCOP(insight.sustainability.monthlyCost)} lo supera en ${formatCOP(insight.sustainability.over)}.`
            : `Cabe en tu excedente mensual: ${formatCOP(insight.sustainability.monthlySurplus)} de margen.`}
        </Text>
      ) : null}
      {insight.causes.length > 0 ? (
        <View layout={{ gap: spacing.xxs }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
          >
            Qué pesa más
          </Text>
          {insight.causes.map((cause) => (
            <View
              key={cause.title}
              layout={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm }}
            >
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                layout={{ flex: 1 }}
              >
                {cause.count > 1 ? `${cause.title} (${cause.count}×)` : cause.title}
              </Text>
              <Text
                color={colors.onSurface}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                {formatCOP(-cause.amount, { compact: true })}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </Card>
  )
}

function RulePicker({
  label,
  rules,
  selectedId,
  onSelect,
}: {
  label: string
  rules: readonly MovementRule[]
  selectedId: string | null
  onSelect: (rule: MovementRule) => void
}) {
  const body = useBodyStyle()
  if (rules.length === 0) {
    return <Text {...body}>No hay movimientos recurrentes activos para ajustar.</Text>
  }
  const options = rules.map((rule) => ({
    value: rule.id,
    label: rule.title,
    detail: `${formatCOP(rule.amount, { compact: true })} · ${describeRuleSchedule(rule)}`,
  }))
  return (
    <SelectField
      label={label}
      options={options}
      value={selectedId ?? ''}
      onChange={(ruleId) => {
        const rule = rules.find((item) => item.id === ruleId)
        if (rule !== undefined) onSelect(rule)
      }}
    />
  )
}

function DebtPicker({
  debts,
  selectedId,
  onSelect,
}: {
  debts: FinancialState['debts']
  selectedId: string | undefined
  onSelect: (debtId: string | undefined) => void
}) {
  const options = [
    {
      value: 'auto',
      label: 'Repartir automático',
      detail: 'Prioriza las deudas de mayor tasa',
    },
    ...debts.map((debt) => ({
      value: debt.id,
      label: debt.name,
      detail: `${formatCOP(debt.balance, { compact: true })} · ${(debt.annualRateEA * 100).toFixed(1)}% E.A.`,
    })),
  ]
  return (
    <SelectField
      label="¿A qué deuda?"
      options={options}
      value={selectedId ?? 'auto'}
      onChange={(value) => onSelect(value === 'auto' ? undefined : value)}
    />
  )
}
export function WhatIfSheet() {
  const navigation = useNavigation<StackNavigationProp<ResumenStackParamList, 'WhatIfSheet'>>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const route = useRoute<ScreenRouteProp<ResumenStackParamList, 'WhatIfSheet'>>()
  const state = useFinancialState()
  const projection = useProjection('preference')
  const todayISO = useTodayISO()
  const horizonDays = useHorizonDays()
  const projectionHorizonDays = useProjectionHorizonDays()
  const simulation = useFinancialSimulation()
  const savedScenarios = useSavedScenarios()
  const activeScenarioName = useActiveScenarioName()
  const {
    replaceSimulation,
    resetSimulation,
    saveScenario,
    deleteScenario,
    setHorizonDays,
    setActiveScenarioName,
  } = useFinancialActions()
  const { colors, spacing, typography } = useTheme()
  const body = useBodyStyle()

  const initialIntent: ScenarioIntent | null =
    route.params?.intent ?? (simulation.enabled ? scenarioKind(simulation) : null)
  const [intent, setIntent] = useState<ScenarioIntent | null>(initialIntent)
  const [draft, setDraft] = useState<SimulationPatch>(() => {
    if (route.params?.prefill !== undefined) {
      return { ...emptyScenario(), ...route.params.prefill, enabled: true }
    }
    if (simulation.enabled) return { ...simulation }
    if (initialIntent !== null) return suggestedScenario(initialIntent, { state, todayISO })
    return emptyScenario()
  })
  const [scenarioName, setScenarioName] = useState(
    simulation.enabled && activeScenarioName !== null
      ? activeScenarioName
      : initialIntent !== null
        ? INTENT_LABELS[initialIntent]
        : 'Escenario',
  )
  const draftRef = useRef(draft)
  draftRef.current = draft
  const scenarioNameRef = useRef(scenarioName)
  scenarioNameRef.current = scenarioName
  // A suggested patch already differs from the projection before any user edit.
  const snapshot = JSON.stringify([draft, scenarioName])
  const [baseline, setBaseline] = useState(snapshot)
  const startDraft = (patch: SimulationPatch, name: string) => {
    setDraft(patch)
    setScenarioName(name)
    setBaseline(JSON.stringify([patch, name]))
  }
  // Local text for the financing rate: deriving it from the numeric draft
  // would snap trailing dots/decimals away while typing (syncFromProp).
  const [newDebtRateText, setNewDebtRateText] = useState<string | null>(null)
  const [savedNotice, setSavedNotice] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [editingActive, setEditingActive] = useState(
    simulation.enabled && route.params?.intent === undefined,
  )
  const [showDebtOneTime, setShowDebtOneTime] = useState(
    (simulation.extraDebtOneTimePayment ?? 0) > 0,
  )
  const initialRuleAdjustmentId = Object.keys(simulation.ruleAdjustments ?? {})[0]
  const [selectedRuleId, setSelectedRuleId] = useState<string | null>(
    initialRuleAdjustmentId ??
      state.rules.find((rule) => rule.active && rule.frequency !== 'once')?.id ??
      null,
  )
  const [ruleMode, setRuleMode] = useState<RuleMode>('cancel')
  const [selectedDebtId, setSelectedDebtId] = useState<string | undefined>(
    simulation.extraDebtTargetId,
  )
  const [debtMonths, setDebtMonths] = useState<DebtMonths>('12')
  const [duration, setDuration] = useState<Duration>(() => monthlyDuration(draft, todayISO))
  const [monthlySign, setMonthlySign] = useState<MonthlySign>(
    simulation.extraMonthlyIncome < 0 || simulation.extraMonthlyExpense < 0 ? 'sub' : 'add',
  )
  const initialDelayDays = simulation.incomeDelay?.delayDays
  const [delayOption, setDelayOption] = useState<DelayOption>(
    initialDelayDays === 7 ? '7' : initialDelayDays === 30 ? '30' : '15',
  )
  const [selectedIncomeRuleId, setSelectedIncomeRuleId] = useState<string | null>(
    simulation.incomeDelay?.ruleId ??
      state.rules.find((rule) => rule.active && rule.kind === 'income')?.id ??
      null,
  )
  const [delayDateISO, setDelayDateISO] = useState<string>(
    simulation.incomeDelay?.originalDateISO ?? todayISO,
  )

  const savedScenarioIds = savedScenarios.map((saved) => saved.id).join('|')
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new saved list must disarm any pending delete confirmation
  useEffect(() => {
    setConfirmDeleteId(null)
  }, [savedScenarioIds])

  const activeRules = state.rules.filter(
    (rule) => rule.active && Number.isFinite(rule.amount) && rule.amount > 0,
  )
  const recurringRules = activeRules.filter((rule) => rule.frequency !== 'once')
  const adjustableRules = recurringRules.filter((rule) => rule.kind === 'expense')
  const incomeRules = activeRules.filter((rule) => rule.kind === 'income')
  const activeDebts = state.debts.filter(
    (debt) => debt.active && Number.isFinite(debt.balance) && debt.balance > 0,
  )
  const totals = monthlyRecurringTotals(state)

  // Typing a new amount must not re-project on every keystroke: the preview
  // follows the draft after a short pause, while apply/save below keep
  // reading draftRef.current so the latest keystrokes are never lost.
  const [debouncedDraft, setDebouncedDraft] = useState(draft)
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedDraft(draft), 90)
    return () => clearTimeout(timer)
  }, [draft])

  const preview = useMemo(
    () =>
      projectCashFlow(state, {
        startDateISO: todayISO,
        horizonDays: projectionHorizonDays,
        simulation: { ...debouncedDraft, enabled: true },
      }),
    [debouncedDraft, projectionHorizonDays, state, todayISO],
  )

  const insight = useMemo(
    () =>
      buildScenarioInsight({
        state,
        base: projection,
        scenario: preview,
        patch: debouncedDraft,
        todayISO,
        horizonDays: projectionHorizonDays,
      }),
    [debouncedDraft, preview, projection, projectionHorizonDays, state, todayISO],
  )

  const savedInsights = useMemo(
    () =>
      savedScenarios.map((saved) => {
        const savedProjection = projectCashFlow(state, {
          startDateISO: todayISO,
          horizonDays: projectionHorizonDays,
          simulation: { ...saved.patch, enabled: true },
          includeTimelineEvents: false,
        })
        return buildScenarioInsight({
          state,
          base: projection,
          scenario: savedProjection,
          patch: saved.patch,
          todayISO,
          horizonDays: projectionHorizonDays,
        })
      }),
    [projection, projectionHorizonDays, savedScenarios, state, todayISO],
  )

  const hasChanges = hasScenarioChanges(draft)
  const canApply = hasChanges && preview.error === undefined
  const maxScenarioDateISO = addDaysISO(todayISO, projectionHorizonDays - 1)
  const beyondHorizon =
    (draft.oneTimeDeltaDateISO !== undefined && draft.oneTimeDeltaDateISO > maxScenarioDateISO) ||
    (draft.extraMonthlyStartISO !== undefined && draft.extraMonthlyStartISO > maxScenarioDateISO) ||
    (draft.newDebt !== undefined && draft.newDebt.startDateISO > maxScenarioDateISO)

  const update = (patch: Partial<SimulationPatch>) => {
    setDraft((current) => ({ ...current, ...patch }))
    setSavedNotice(null)
  }

  const loadPatchIntoEditor = (patch: SimulationPatch, name?: string, active = false) => {
    const nextIntent = scenarioKind(patch)
    setEditingActive(active)
    setIntent(nextIntent)
    startDraft({ ...patch }, name ?? INTENT_LABELS[nextIntent])
    setDuration(monthlyDuration(patch, todayISO))
    setNewDebtRateText(null)
    setSavedNotice(null)
    setConfirmDeleteId(null)
    setSelectedDebtId(patch.extraDebtTargetId)
    setShowDebtOneTime((patch.extraDebtOneTimePayment ?? 0) > 0)
    setMonthlySign(patch.extraMonthlyIncome < 0 || patch.extraMonthlyExpense < 0 ? 'sub' : 'add')
    const ruleId = Object.keys(patch.ruleAdjustments ?? {})[0]
    if (ruleId !== undefined) {
      setSelectedRuleId(ruleId)
      const adjustment = patch.ruleAdjustments?.[ruleId]
      if (adjustment?.active === false) setRuleMode('cancel')
      else if (adjustment?.amount !== undefined) setRuleMode('reduce')
      else if (adjustment?.endDateISO !== undefined) setRuleMode('end')
    }
    if (patch.incomeDelay !== undefined) {
      setSelectedIncomeRuleId(patch.incomeDelay.ruleId)
      setDelayDateISO(patch.incomeDelay.originalDateISO)
      setDelayOption(
        patch.incomeDelay.delayDays === 7 ? '7' : patch.incomeDelay.delayDays === 30 ? '30' : '15',
      )
    }
  }

  const applyRuleAdjustment = (
    ruleId: string,
    adjustment: { active?: boolean; amount?: number; endDateISO?: string },
  ) => {
    setDraft((current) => ({ ...current, ruleAdjustments: { [ruleId]: adjustment } }))
    setSavedNotice(null)
  }

  const selectIntent = (next: ScenarioIntent) => {
    setIntent(next)
    setEditingActive(false)
    const start = (patch: SimulationPatch) => startDraft(patch, INTENT_LABELS[next])
    setDuration('indefinido')
    setShowDebtOneTime(false)
    setSavedNotice(null)
    setConfirmDeleteId(null)
    setMonthlySign('add')
    if (next === 'adjust-rule') {
      const rule = adjustableRules[0]
      setSelectedRuleId(rule?.id ?? null)
      start({
        ...suggestedScenario('adjust-rule', { state, todayISO }),
        ...(rule !== undefined ? { ruleAdjustments: { [rule.id]: { active: false } } } : {}),
      })
      setRuleMode('cancel')
      return
    }
    if (next === 'income-delay') {
      const rule = incomeRules[0]
      const dates =
        rule !== undefined
          ? ruleOccurrenceDatesBetween(rule, todayISO, addDaysISO(todayISO, 120))
          : []
      const occurrence = dates[0] ?? todayISO
      setSelectedIncomeRuleId(rule?.id ?? null)
      setDelayDateISO(occurrence)
      start({
        ...suggestedScenario('income-delay', { state, todayISO }),
        ...(rule !== undefined
          ? {
              incomeDelay: {
                ruleId: rule.id,
                originalDateISO: occurrence,
                delayDays: 15,
              },
            }
          : {}),
      })
      setDelayOption('15')
      return
    }
    start(
      next === 'debt'
        ? {
            ...suggestedScenario(next, { state, todayISO }),
            extraDebtTargetId: undefined,
            extraDebtOneTimePayment: undefined,
          }
        : suggestedScenario(next, { state, todayISO }),
    )
    setNewDebtRateText(null)
    if (next === 'debt') setSelectedDebtId(undefined)
  }

  const selectRule = (rule: MovementRule) => {
    setSelectedRuleId(rule.id)
    if (ruleMode === 'cancel') applyRuleAdjustment(rule.id, { active: false })
    else if (ruleMode === 'reduce') applyRuleAdjustment(rule.id, { amount: rule.amount })
    else applyRuleAdjustment(rule.id, { endDateISO: todayISO })
  }

  const changeRuleMode = (mode: RuleMode) => {
    setRuleMode(mode)
    const rule = adjustableRules.find((item) => item.id === selectedRuleId)
    if (rule === undefined) return
    if (mode === 'cancel') applyRuleAdjustment(rule.id, { active: false })
    else if (mode === 'reduce') applyRuleAdjustment(rule.id, { amount: rule.amount })
    else applyRuleAdjustment(rule.id, { endDateISO: todayISO })
  }

  const selectIncomeRule = (rule: MovementRule) => {
    const dates = ruleOccurrenceDatesBetween(rule, todayISO, addDaysISO(todayISO, 120))
    const occurrence = dates[0] ?? todayISO
    setSelectedIncomeRuleId(rule.id)
    setDelayDateISO(occurrence)
    setDraft((current) => ({
      ...current,
      incomeDelay: {
        ruleId: rule.id,
        originalDateISO: occurrence,
        delayDays: Number(delayOption),
      },
    }))
  }

  const setDelay = (option: DelayOption) => {
    setDelayOption(option)
    setDraft((current) =>
      current.incomeDelay === undefined
        ? current
        : { ...current, incomeDelay: { ...current.incomeDelay, delayDays: Number(option) } },
    )
  }

  const changeMonthlySign = (next: MonthlySign) => {
    setMonthlySign(next)
    const amount =
      intent === 'income' ? Math.abs(draft.extraMonthlyIncome) : Math.abs(draft.extraMonthlyExpense)
    if (intent === 'income') {
      update({
        extraMonthlyIncome: next === 'sub' ? -amount : amount,
        extraMonthlyExpense: 0,
      })
    } else {
      update({
        extraMonthlyExpense: next === 'sub' ? -amount : amount,
        extraMonthlyIncome: 0,
      })
    }
  }

  const setMonthlyDuration = (next: Duration) => {
    setDuration(next)
    const startISO = draft.extraMonthlyStartISO ?? todayISO
    const endISO =
      next === 'indefinido' ? undefined : addDaysISO(addMonthsISO(startISO, Number(next)), -1)
    setDraft((current) => ({
      ...current,
      extraMonthlyStartISO: startISO,
      extraMonthlyEndISO: endISO,
    }))
    setSavedNotice(null)
  }

  const suggestPurchase = () => {
    const result = maxSafeOneTimeSpend({
      state,
      todayISO,
      horizonDays: projectionHorizonDays,
      dateISO: draft.oneTimeDeltaDateISO ?? todayISO,
      patch: { ...draft, oneTimeDeltaToday: 0 },
    })
    if (result.feasible) {
      update({
        oneTimeDeltaToday: -result.amount,
        oneTimeDeltaDateISO: draft.oneTimeDeltaDateISO ?? todayISO,
      })
      setSavedNotice(
        result.amount > 0
          ? `Puedes gastar hasta ${formatCOP(result.amount)} y mantenerte sobre el piso.`
          : 'No tienes margen sobre el piso para una compra hoy.',
      )
    } else {
      setSavedNotice(result.reason ?? 'No se pudo calcular el máximo seguro.')
    }
  }

  const suggestMonthly = (field: 'income' | 'expense') => {
    if (field === 'income') {
      const result = minMonthlyExtra({
        state,
        todayISO,
        horizonDays: projectionHorizonDays,
        startISO: draft.extraMonthlyStartISO ?? todayISO,
        field,
        patch: { ...draft, extraMonthlyIncome: 0, extraMonthlyExpense: 0 },
      })
      if (result.feasible) {
        setMonthlySign('add')
        update({
          extraMonthlyIncome: result.amount,
          extraMonthlyExpense: 0,
          extraMonthlyStartISO: draft.extraMonthlyStartISO ?? todayISO,
        })
        setSavedNotice(
          result.amount === 0
            ? 'Con tus datos actuales ya te mantienes sobre el piso.'
            : `Necesitas ${formatCOP(result.amount)}/mes para no bajar del piso.`,
        )
      } else {
        setSavedNotice(result.reason ?? 'No se pudo calcular el cambio mensual.')
      }
      return
    }
    const result = maxMonthlyExpenseIncrease({
      state,
      todayISO,
      horizonDays: projectionHorizonDays,
      startISO: draft.extraMonthlyStartISO ?? todayISO,
      patch: { ...draft, extraMonthlyIncome: 0, extraMonthlyExpense: 0 },
    })
    if (result.feasible) {
      setMonthlySign('add')
      update({
        extraMonthlyIncome: 0,
        extraMonthlyExpense: result.amount,
        extraMonthlyStartISO: draft.extraMonthlyStartISO ?? todayISO,
      })
      setSavedNotice(
        result.amount === 0
          ? 'No tienes margen mensual sobre el piso para aumentar el gasto.'
          : `Puedes gastar hasta ${formatCOP(result.amount)}/mes más sin bajar del piso.`,
      )
    } else {
      setSavedNotice(result.reason ?? 'No se pudo calcular el cambio mensual.')
    }
  }

  const suggestDebt = () => {
    const result = minExtraDebtPayment({
      state,
      todayISO,
      horizonDays: projectionHorizonDays,
      targetMonths: Number(debtMonths),
      targetId: selectedDebtId,
      patch: { ...draft, extraDebtMonthlyPayment: 0 },
    })
    if (result.feasible) {
      update({ extraDebtMonthlyPayment: result.amount })
      setSavedNotice(
        result.amount === 0
          ? 'Con tus cuotas actuales ya liquidas en ese plazo.'
          : `Necesitas abonar ${formatCOP(result.amount)}/mes para liquidar en ${debtMonths} meses.`,
      )
    } else {
      setSavedNotice(result.reason ?? 'No se pudo calcular el abono.')
    }
  }

  // Preview is debounced. Save and apply both need the exact latest keystrokes.
  const validatedDraft = () => {
    const latest = draftRef.current
    if (!hasScenarioChanges(latest)) return
    const error =
      debouncedDraft === latest
        ? preview.error
        : projectCashFlow(state, {
            startDateISO: todayISO,
            horizonDays: projectionHorizonDays,
            simulation: { ...latest, enabled: true },
          }).error
    return error === undefined ? latest : undefined
  }
  const saveStatus = scenarioSaveStatus(savedScenarios, scenarioName)
  const saveCurrent = () => {
    const latest = validatedDraft()
    if (!latest) return
    if (scenarioSaveStatus(savedScenarios, scenarioNameRef.current) === 'full') {
      setSavedNotice('Ya tienes 3 escenarios guardados. Elimina uno para guardar otro.')
      return
    }
    saveScenario(scenarioNameRef.current, { ...latest, enabled: true })
    setBaseline(JSON.stringify([latest, scenarioNameRef.current]))
    setSavedNotice('Escenario guardado en este dispositivo.')
  }

  const apply = () => {
    const latest = validatedDraft()
    if (!latest) return
    replaceSimulation({ ...latest, enabled: true })
    setActiveScenarioName(scenarioNameRef.current)
    navigation.goBack()
  }

  const clearAndClose = () => {
    resetSimulation()
    setActiveScenarioName(null)
    navigation.goBack()
  }

  const leaveEditor = useRef<() => void>(() => navigation.goBack())
  const finishLeaving = useCallback(() => leaveEditor.current(), [])
  const dirty = intent !== null && snapshot !== baseline
  const { close: checkDiscard, prompt } = useDiscardGuard(dirty, finishLeaving)
  const changeScenario = useCallback(() => {
    leaveEditor.current = () => setIntent(null)
    checkDiscard()
  }, [checkDiscard])
  const closeSheet = useCallback(() => {
    leaveEditor.current = () => navigation.goBack()
    checkDiscard()
  }, [navigation, checkDiscard])
  const editing = intent !== null
  useLayoutEffect(() => {
    navigation.setOptions({
      onAndroidBackPress: editing ? changeScenario : undefined,
      onSheetDismissAttempt: dirty ? closeSheet : undefined,
    })
    return () =>
      navigation.setOptions({ onAndroidBackPress: undefined, onSheetDismissAttempt: undefined })
  }, [navigation, editing, dirty, changeScenario, closeSheet])

  const canConvertToPlan =
    hasChanges &&
    (intent === 'purchase' ||
      intent === 'income' ||
      intent === 'expense' ||
      intent === 'financing' ||
      intent === 'adjust-rule')

  const convertToPlan = () => {
    if (!canConvertToPlan) return
    if (intent === 'adjust-rule') {
      const ruleId = Object.keys(draft.ruleAdjustments ?? {})[0]
      const adjustment = ruleId !== undefined ? draft.ruleAdjustments?.[ruleId] : undefined
      const rule = state.rules.find((item) => item.id === ruleId)
      if (ruleId !== undefined && rule !== undefined && adjustment !== undefined) {
        const planDraft: MovementDraft = {
          kind: rule.kind,
          title: rule.title,
          amount: adjustment.amount ?? rule.amount,
          frequency: rule.frequency,
          startDateISO: rule.startDateISO,
          ...(rule.dayOfMonth !== undefined ? { dayOfMonth: rule.dayOfMonth } : {}),
          ...(adjustment.endDateISO !== undefined
            ? { endDateISO: adjustment.endDateISO }
            : adjustment.active === false
              ? { endDateISO: todayISO }
              : {}),
          category: rule.category,
          pocketId: rule.pocketId,
          provenance: {},
          ambiguousAmount: false,
        }
        rootNavigation.navigate('MovimientoFormSheet', { ruleId, draft: planDraft })
      }
      return
    }
    if (intent === 'financing' && draft.newDebt !== undefined) {
      rootNavigation.navigate('DeudaFormSheet', {
        prefill: {
          name: draft.newDebt.name,
          balance: draft.newDebt.principal,
          monthlyPayment: estimateMonthlyPayment(
            draft.newDebt.principal,
            draft.newDebt.annualRateEA,
            draft.newDebt.termMonths,
          ),
        },
      })
      return
    }
    const startDateISO =
      intent === 'purchase'
        ? (draft.oneTimeDeltaDateISO ?? todayISO)
        : (draft.extraMonthlyStartISO ?? todayISO)
    const amount =
      intent === 'purchase'
        ? Math.abs(draft.oneTimeDeltaToday)
        : intent === 'income'
          ? Math.abs(draft.extraMonthlyIncome)
          : Math.abs(draft.extraMonthlyExpense)
    const planDraft: MovementDraft = {
      kind: intent === 'income' ? 'income' : 'expense',
      title: scenarioName,
      amount,
      frequency: intent === 'purchase' ? 'once' : 'monthly',
      startDateISO,
      ...(intent !== 'purchase'
        ? {
            dayOfMonth: Number(startDateISO.slice(8, 10)),
            ...(draft.extraMonthlyEndISO !== undefined
              ? { endDateISO: draft.extraMonthlyEndISO }
              : {}),
          }
        : {}),
      category: 'Escenario',
      pocketId: 'operating',
      provenance: {},
      ambiguousAmount: false,
    }
    rootNavigation.navigate('MovimientoFormSheet', { draft: planDraft })
  }

  const title = intent === null ? 'Explorar escenarios' : 'Ajustar escenario'
  const subtitle =
    intent === null
      ? 'Elige una decisión y mira el veredicto antes de aplicarla.'
      : 'El veredicto usa tu piso y el peor momento de la curva.'

  const footer =
    prompt ??
    (intent !== null ? (
      <View layout={{ gap: spacing.sm }}>
        {!hasChanges ? (
          <Text {...body}>
            Cambia un valor para comparar el escenario con tu proyección actual.
          </Text>
        ) : preview.error !== undefined ? (
          <Text {...body}>Corrige los datos del escenario para ver la proyección.</Text>
        ) : saveStatus === 'full' ? (
          <Text {...body}>Ya guardaste 3 escenarios. Borra uno para guardar otro.</Text>
        ) : null}
        <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button
            title="Guardar"
            variant="secondary"
            disabled={!canApply || saveStatus === 'full'}
            onPress={saveCurrent}
          />
          <Button
            title="Ver en mi proyección"
            variant="primary"
            disabled={!canApply}
            onPress={apply}
            layout={{ flex: 1, paddingHorizontal: spacing.sm }}
          />
        </View>
      </View>
    ) : undefined)

  return (
    <SheetFormLayout
      title={title}
      subtitle={subtitle}
      onClose={closeSheet}
      footer={footer}
      footerPlacement={editing ? 'fixed' : 'inline'}
    >
      {intent === null ? (
        <>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
          >
            ¿Qué quieres saber?
          </Text>
          <Text {...body}>
            Los montos son ejemplos basados en tus datos; puedes cambiarlos antes de comparar.
          </Text>
          <PickerCard
            icon="receipt"
            title="¿Puedo hacer esta compra?"
            description="Monto y fecha; tu máximo sin bajar del piso."
            onPress={() => selectIntent('purchase')}
          />
          <PickerCard
            icon="arrowUp"
            title="¿Y si mi ingreso cambia?"
            description="Ingreso extra, aumento o reducción mensual."
            onPress={() => selectIntent('income')}
          />
          <PickerCard
            icon="wallet"
            title="¿Y si mis gastos cambian?"
            description="Aumenta o recorta un gasto mensual."
            onPress={() => selectIntent('expense')}
          />
          {adjustableRules.length > 0 ? (
            <PickerCard
              icon="edit"
              title="¿Y si ajusto un gasto fijo?"
              description="Cancela, reduce o termina una regla real."
              onPress={() => selectIntent('adjust-rule')}
            />
          ) : null}
          {activeDebts.length > 0 ? (
            <PickerCard
              icon="debts"
              title="¿Y si pago deudas?"
              description="Abono mensual o único; libertad e intereses."
              onPress={() => selectIntent('debt')}
            />
          ) : null}
          <PickerCard
            icon="loan"
            title="¿Y si financio una compra?"
            description="Cuota, intereses y efecto en la curva."
            onPress={() => selectIntent('financing')}
          />
          {incomeRules.length > 0 ? (
            <PickerCard
              icon="calendar"
              title="¿Y si se retrasa un pago?"
              description="Mueve una ocurrencia y mira el hueco."
              onPress={() => selectIntent('income-delay')}
            />
          ) : null}
          <PickerCard
            icon="sparkle"
            title="Escenario personalizado"
            description="Combina varios cambios a la vez."
            onPress={() => selectIntent('custom')}
          />

          {simulation.enabled ? (
            <Card variant="container" padding={spacing.md} layout={{ gap: spacing.xs }}>
              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing.sm,
                }}
              >
                <SectionTitle>Escenario activo</SectionTitle>
                <Badge label="Temporal" tone="neutral" size="sm" />
              </View>
              <Text {...body}>{describeScenario(simulation, { state, todayISO }).join(' · ')}</Text>
              <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
                <Button
                  title="Seguir editando"
                  variant="secondary"
                  size="sm"
                  onPress={() =>
                    loadPatchIntoEditor(simulation, activeScenarioName ?? undefined, true)
                  }
                />
                <Button
                  title="Quitar escenario"
                  variant="ghost"
                  size="sm"
                  onPress={clearAndClose}
                />
              </View>
            </Card>
          ) : null}

          {savedScenarios.length > 0 ? (
            <Card variant="low" padding={spacing.md} layout={{ gap: spacing.sm }}>
              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing.sm,
                }}
              >
                <SectionTitle>Mis escenarios</SectionTitle>
                <Text {...body}>{`${savedScenarios.length}/3`}</Text>
              </View>
              {savedScenarios.map((saved, index) => (
                <View key={saved.id} layout={{ gap: spacing.xs }}>
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.titleMd.fontSize}
                    lineHeight={typography.titleMd.lineHeight}
                    fontWeight={typography.titleMd.fontWeight}
                  >
                    {saved.name}
                  </Text>
                  <Text {...body}>
                    {describeScenario(saved.patch, { state, todayISO }).join(' · ')}
                  </Text>
                  {savedInsights[index] !== undefined ? (
                    <Text
                      color={colors.onSurfaceVariant}
                      fontSize={typography.bodySm.fontSize}
                      lineHeight={typography.bodySm.lineHeight}
                    >
                      {`${savedInsights[index]!.headline} · margen ${formatCOP(savedInsights[index]!.margin.scenario)}`}
                    </Text>
                  ) : null}
                  {confirmDeleteId === saved.id ? (
                    <View layout={{ gap: spacing.xs }}>
                      <Text
                        color={colors.error}
                        fontSize={typography.bodySm.fontSize}
                        lineHeight={typography.bodySm.lineHeight}
                      >
                        Se eliminará este escenario guardado. Esta acción no se puede deshacer.
                      </Text>
                      <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
                        <Button
                          title="Confirmar borrado"
                          variant="destructive"
                          size="sm"
                          onPress={() => {
                            deleteScenario(saved.id)
                            setConfirmDeleteId(null)
                            hapticNotification('success')
                          }}
                        />
                        <Button
                          title="Cancelar"
                          variant="ghost"
                          size="sm"
                          onPress={() => setConfirmDeleteId(null)}
                        />
                      </View>
                    </View>
                  ) : (
                    <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
                      <Button
                        title="Usar"
                        variant="secondary"
                        size="sm"
                        onPress={() => {
                          replaceSimulation({ ...saved.patch, enabled: true })
                          setActiveScenarioName(saved.name)
                          navigation.goBack()
                        }}
                      />
                      <Button
                        title="Editar"
                        variant="ghost"
                        size="sm"
                        onPress={() => loadPatchIntoEditor(saved.patch, saved.name, false)}
                      />
                      <Button
                        title="Borrar"
                        variant="ghost"
                        size="sm"
                        onPress={() => {
                          setConfirmDeleteId(saved.id)
                          hapticNotification('warning')
                        }}
                      />
                    </View>
                  )}
                  <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                </View>
              ))}
            </Card>
          ) : null}
        </>
      ) : (
        <>
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: spacing.sm,
            }}
          >
            <Button title="Cambiar escenario" variant="ghost" size="sm" onPress={changeScenario} />
            {editingActive ? (
              <Button
                title="Quitar escenario"
                variant="ghost"
                size="sm"
                onPress={() => {
                  leaveEditor.current = clearAndClose
                  checkDiscard()
                }}
              />
            ) : null}
          </View>

          <FormChapter title="Datos del escenario" />
          {intent === 'purchase' ? (
            <>
              <MoneyInput
                label="Monto de la compra"
                value={Math.abs(draft.oneTimeDeltaToday)}
                onChangeValue={(value) => update({ oneTimeDeltaToday: -value })}
                hint="Se descuenta una sola vez en la fecha elegida."
              />
              <ScenarioDateField
                label="Fecha de la compra"
                value={draft.oneTimeDeltaDateISO ?? todayISO}
                today={todayISO}
                minISO={todayISO}
                onChange={(dateISO) => update({ oneTimeDeltaDateISO: dateISO })}
              />
              <Button
                title="¿Cuánto puedo gastar sin bajar del piso?"
                variant="secondary"
                onPress={suggestPurchase}
              />
            </>
          ) : null}

          {intent === 'income' || intent === 'expense' ? (
            <>
              <SelectField<MonthlySign>
                label="Ajuste"
                options={MONTHLY_SIGN_OPTIONS}
                value={monthlySign}
                onChange={changeMonthlySign}
              />
              <MoneyInput
                label={
                  intent === 'income' ? 'Cambio mensual de ingreso' : 'Cambio mensual de gasto'
                }
                value={
                  intent === 'income'
                    ? Math.abs(draft.extraMonthlyIncome)
                    : Math.abs(draft.extraMonthlyExpense)
                }
                onChangeValue={(value) =>
                  intent === 'income'
                    ? update({
                        extraMonthlyIncome: monthlySign === 'sub' ? -value : value,
                        extraMonthlyExpense: 0,
                      })
                    : update({
                        extraMonthlyExpense: monthlySign === 'sub' ? -value : value,
                        extraMonthlyIncome: 0,
                      })
                }
                hint={
                  intent === 'income'
                    ? `Ingreso mensual total estimado: ${formatCOP(totals.income)}.`
                    : `Gasto mensual total estimado: ${formatCOP(totals.expenses + totals.debt)}.`
                }
              />
              <ScenarioDateField
                label="Desde cuándo"
                value={draft.extraMonthlyStartISO ?? todayISO}
                today={todayISO}
                minISO={todayISO}
                onChange={(dateISO) => {
                  if (duration !== 'indefinido') {
                    update({
                      extraMonthlyStartISO: dateISO,
                      extraMonthlyEndISO: addDaysISO(addMonthsISO(dateISO, Number(duration)), -1),
                    })
                  } else {
                    update({ extraMonthlyStartISO: dateISO })
                  }
                }}
              />
              <SelectField<Duration>
                label="Duración"
                options={DURATION_OPTIONS}
                value={duration}
                onChange={setMonthlyDuration}
              />
              {monthlySign === 'add' ? (
                <Button
                  title="Sugerir monto para no bajar del piso"
                  variant="secondary"
                  onPress={() => suggestMonthly(intent)}
                />
              ) : (
                <Text {...body}>
                  Ingresa cuánto quieres reducir; el veredicto te dirá si alcanza.
                </Text>
              )}
            </>
          ) : null}

          {intent === 'debt' ? (
            <>
              <MoneyInput
                label="Abono extra mensual"
                value={draft.extraDebtMonthlyPayment}
                onChangeValue={(value) => update({ extraDebtMonthlyPayment: value })}
                hint="Se reparte entre las deudas activas o se aplica a la deuda elegida."
              />
              <DebtPicker
                debts={activeDebts}
                selectedId={selectedDebtId}
                onSelect={(debtId) => {
                  setSelectedDebtId(debtId)
                  update({ extraDebtTargetId: debtId })
                }}
              />
              {showDebtOneTime ? (
                <MoneyInput
                  label="Abono único hoy (opcional)"
                  value={draft.extraDebtOneTimePayment ?? 0}
                  onChangeValue={(value) =>
                    update({ extraDebtOneTimePayment: value > 0 ? value : undefined })
                  }
                  hint="Reduce el saldo hoy; el resto de la proyección se ajusta."
                />
              ) : (
                <Button
                  title="Añadir abono único hoy"
                  variant="subtle"
                  size="sm"
                  onPress={() => setShowDebtOneTime(true)}
                />
              )}
              <SelectField<DebtMonths>
                label="Quiero liquidar en"
                options={DEBT_MONTHS_OPTIONS}
                value={debtMonths}
                onChange={setDebtMonths}
              />
              <Button title="Sugerir abono" variant="secondary" onPress={suggestDebt} />
            </>
          ) : null}

          {intent === 'adjust-rule' ? (
            <>
              <RulePicker
                label="Movimiento"
                rules={adjustableRules}
                selectedId={selectedRuleId}
                onSelect={selectRule}
              />
              <SelectField<RuleMode>
                label="¿Qué haces con él?"
                options={RULE_MODE_OPTIONS}
                value={ruleMode}
                onChange={changeRuleMode}
              />
              {ruleMode === 'reduce' && selectedRuleId !== null ? (
                <MoneyInput
                  label="Nuevo monto mensual"
                  value={draft.ruleAdjustments?.[selectedRuleId]?.amount ?? 0}
                  onChangeValue={(value) => applyRuleAdjustment(selectedRuleId, { amount: value })}
                />
              ) : null}
              {ruleMode === 'end' && selectedRuleId !== null ? (
                <ScenarioDateField
                  label="Última fecha del movimiento"
                  value={draft.ruleAdjustments?.[selectedRuleId]?.endDateISO ?? todayISO}
                  today={todayISO}
                  minISO={todayISO}
                  onChange={(dateISO) =>
                    applyRuleAdjustment(selectedRuleId, { endDateISO: dateISO })
                  }
                />
              ) : null}
              <Text {...body}>
                Solo cambia la proyección; tu regla real sigue intacta hasta que lo apliques como
                plan.
              </Text>
            </>
          ) : null}

          {intent === 'financing' ? (
            <>
              <TextField
                label="Nombre"
                value={draft.newDebt?.name ?? 'Compra financiada'}
                onChangeText={(name) =>
                  update({
                    newDebt: {
                      ...(draft.newDebt ??
                        suggestedScenario('financing', { state, todayISO }).newDebt!),
                      name,
                    },
                  })
                }
              />
              <MoneyInput
                label="Monto financiado"
                value={draft.newDebt?.principal ?? 0}
                onChangeValue={(value) =>
                  update({
                    newDebt: {
                      ...(draft.newDebt ??
                        suggestedScenario('financing', { state, todayISO }).newDebt!),
                      principal: value,
                    },
                  })
                }
                hint="Asume que la compra ya está hecha; aquí solo simulas la cuota."
              />
              <TextField
                label="Tasa E.A. (%)"
                value={
                  newDebtRateText ??
                  String(Math.round((draft.newDebt?.annualRateEA ?? 0.24) * 1000) / 10)
                }
                keyboardType="decimal"
                onBeforeTextChange={(edit) => sanitizeDecimalInput(edit.text, edit.proposedText)}
                onChangeText={(text) => {
                  setNewDebtRateText(text)
                  const parsed = Number(text.replace(',', '.'))
                  const rate = Number.isFinite(parsed)
                    ? Math.min(100, Math.max(0, parsed)) / 100
                    : 0
                  update({
                    newDebt: {
                      ...(draft.newDebt ??
                        suggestedScenario('financing', { state, todayISO }).newDebt!),
                      annualRateEA: rate,
                    },
                  })
                }}
              />
              <SelectField<DebtMonths>
                label="Plazo"
                options={DEBT_MONTHS_OPTIONS}
                value={String(draft.newDebt?.termMonths ?? 12) as DebtMonths}
                onChange={(value) =>
                  update({
                    newDebt: {
                      ...(draft.newDebt ??
                        suggestedScenario('financing', { state, todayISO }).newDebt!),
                      termMonths: Number(value),
                    },
                  })
                }
              />
              <ScenarioDateField
                label="Fecha de inicio"
                value={draft.newDebt?.startDateISO ?? todayISO}
                today={todayISO}
                minISO={todayISO}
                onChange={(dateISO) =>
                  update({
                    newDebt: {
                      ...(draft.newDebt ??
                        suggestedScenario('financing', { state, todayISO }).newDebt!),
                      startDateISO: dateISO,
                    },
                  })
                }
              />
              <Text {...body}>
                {draft.newDebt !== undefined
                  ? `Cuota estimada: ${formatCOP(estimateMonthlyPayment(draft.newDebt.principal, draft.newDebt.annualRateEA, draft.newDebt.termMonths))}/mes.`
                  : ''}
              </Text>
            </>
          ) : null}

          {intent === 'income-delay' ? (
            <>
              <RulePicker
                label="Ingreso"
                rules={incomeRules}
                selectedId={selectedIncomeRuleId}
                onSelect={selectIncomeRule}
              />
              <ScenarioDateField
                label="Ocurrencia a mover"
                value={delayDateISO}
                today={todayISO}
                minISO={todayISO}
                onChange={(dateISO) => {
                  setDelayDateISO(dateISO)
                  if (selectedIncomeRuleId !== null) {
                    update({
                      incomeDelay: {
                        ruleId: selectedIncomeRuleId,
                        originalDateISO: dateISO,
                        delayDays: Number(delayOption),
                      },
                    })
                  }
                }}
              />
              <SelectField<DelayOption>
                label="¿Cuánto se retrasa?"
                options={DELAY_OPTIONS}
                value={delayOption}
                onChange={setDelay}
              />
              <Text {...body}>
                Mueve solo esa ocurrencia; no cambia la regla ni el historial pagado.
              </Text>
            </>
          ) : null}

          {intent === 'custom' ? (
            <>
              <MoneyInput
                label="Ingreso extra mensual"
                value={draft.extraMonthlyIncome}
                onChangeValue={(value) => update({ extraMonthlyIncome: value })}
              />
              <MoneyInput
                label="Gasto extra mensual"
                value={draft.extraMonthlyExpense}
                onChangeValue={(value) => update({ extraMonthlyExpense: value })}
              />
              <MoneyInput
                label="Cambio por una sola vez"
                value={Math.abs(draft.oneTimeDeltaToday)}
                onChangeValue={(value) =>
                  update({ oneTimeDeltaToday: draft.oneTimeDeltaToday < 0 ? -value : value })
                }
              />
              <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
                <Button
                  title="Recibir (+)"
                  variant={draft.oneTimeDeltaToday >= 0 ? 'tonal' : 'subtle'}
                  size="sm"
                  onPress={() => update({ oneTimeDeltaToday: Math.abs(draft.oneTimeDeltaToday) })}
                />
                <Button
                  title="Gastar (−)"
                  variant={draft.oneTimeDeltaToday < 0 ? 'tonal' : 'subtle'}
                  size="sm"
                  onPress={() => update({ oneTimeDeltaToday: -Math.abs(draft.oneTimeDeltaToday) })}
                />
              </View>
              <ScenarioDateField
                label="Fecha del cambio único"
                value={draft.oneTimeDeltaDateISO ?? todayISO}
                today={todayISO}
                minISO={todayISO}
                onChange={(dateISO) => update({ oneTimeDeltaDateISO: dateISO })}
              />
              <MoneyInput
                label="Abono extra mensual a deudas"
                value={draft.extraDebtMonthlyPayment}
                onChangeValue={(value) => update({ extraDebtMonthlyPayment: value })}
              />
            </>
          ) : null}

          {savedNotice !== null ? (
            <EnteringView key={savedNotice}>
              <Card variant="low" padding={spacing.md}>
                <Text {...body}>{savedNotice}</Text>
              </Card>
            </EnteringView>
          ) : null}

          {beyondHorizon ? (
            <Card variant="warning" padding={spacing.md} layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                Hay una fecha fuera de tu horizonte actual. Cambia a 12 meses para verla completa.
              </Text>
              {horizonDays === 90 ? (
                <Button
                  title="Ver a 12 meses"
                  variant="secondary"
                  size="sm"
                  onPress={() => setHorizonDays(365)}
                />
              ) : null}
            </Card>
          ) : null}

          {preview.error !== undefined ? (
            <Card variant="warning" padding={spacing.md}>
              <Text {...body}>{`No se puede calcular: ${preview.error}`}</Text>
            </Card>
          ) : (
            <>
              <VerdictCard
                insight={insight}
                chart={
                  <View layout={{ gap: spacing.xs }}>
                    <ProjectionChart
                      points={projection.points}
                      simulatedPoints={preview.points}
                      liquidityFloor={state.liquidityFloor}
                      horizonDays={horizonDays}
                      height={140}
                      hapticCues
                    />
                    <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
                      <View
                        layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}
                      >
                        <View
                          layout={{ width: 8, height: 8 }}
                          style={{ background: colors.primary, cornerRadius: 4 }}
                        />
                        <Text
                          color={colors.onSurfaceVariant}
                          fontSize={typography.labelSm.fontSize}
                          lineHeight={typography.labelSm.lineHeight}
                        >
                          Base
                        </Text>
                      </View>
                      <View
                        layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}
                      >
                        <View
                          layout={{ width: 8, height: 8 }}
                          style={{ background: colors.outline, cornerRadius: 4 }}
                        />
                        <Text
                          color={colors.onSurfaceVariant}
                          fontSize={typography.labelSm.fontSize}
                          lineHeight={typography.labelSm.lineHeight}
                        >
                          Escenario
                        </Text>
                      </View>
                      {state.liquidityFloor > 0 ? (
                        <View
                          layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}
                        >
                          <View
                            layout={{ width: 8, height: 8 }}
                            style={{ background: colors.warning, cornerRadius: 4 }}
                          />
                          <Text
                            color={colors.onSurfaceVariant}
                            fontSize={typography.labelSm.fontSize}
                            lineHeight={typography.labelSm.lineHeight}
                          >
                            {`Piso (${formatCOP(state.liquidityFloor, { compact: true })})`}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </View>
                }
              />
              {canConvertToPlan ? (
                <Button title="Convertir en plan" variant="secondary" onPress={convertToPlan} />
              ) : null}
              <Card variant="low" padding={spacing.md} layout={{ gap: spacing.xs }}>
                <Text
                  color={colors.onSurface}
                  fontSize={typography.titleMd.fontSize}
                  lineHeight={typography.titleMd.lineHeight}
                  fontWeight={typography.titleMd.fontWeight}
                >
                  Guardar como
                </Text>
                <TextField
                  label="Nombre del escenario"
                  hint={
                    saveStatus === 'replace'
                      ? 'Al guardar se reemplazará el escenario con este nombre.'
                      : undefined
                  }
                  value={scenarioName}
                  onChangeText={(name) => {
                    setSavedNotice(null)
                    scenarioNameRef.current = name
                    setScenarioName(name)
                  }}
                  placeholder={INTENT_LABELS[intent]}
                />
              </Card>
              <Text {...body}>
                Es una simulación temporal; tus datos no cambian. Convertir en plan abre el
                formulario con estos valores y no modifica nada hasta que confirmes.
              </Text>
            </>
          )}
        </>
      )}
    </SheetFormLayout>
  )
}
