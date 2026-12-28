import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Badge,
  Button,
  Card,
  EnteringView,
  InlineNotice,
  SegmentedControl,
  type SegmentedOption,
  SheetBackButton,
  SheetFormLayout,
  sanitizeDecimalInput,
  TextField,
} from '../../components/ui'
import { estimateMonthlyPayment } from '../../domain/amortization'
import type { MovementDraft } from '../../domain/chat/types'
import { addDaysISO, formatCOP, formatSpanishDate } from '../../domain/format'
import { describeRuleSchedule } from '../../domain/frequency'
import { projectCashFlow } from '../../domain/projection'
import type { FinancialState, MovementRule, SimulationPatch } from '../../domain/types'
import { hapticNotification } from '../../native/haptics'
import { markExplicitSubPageNavigation } from '../../navigation/tabReset'
import type {
  PlanStackParamList,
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
import { MovementCalendar } from '../movements/MovementPickers'
import { SimulationColumns } from '../plan/SimulationColumns'
import { useSheetBack, useSheetDraft } from '../useSheetDraft'
import { ScenarioAmount } from './ScenarioAmount'
import { ScenarioFootnote, ScenarioResult } from './ScenarioResult'
import { ScenarioRow, ScenarioSelect } from './ScenarioRows'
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
type DebtMonths = '6' | '8' | '12' | '18' | '24' | '36'

const DURATION_OPTIONS: ReadonlyArray<SegmentedOption<Duration>> = [
  { value: 'indefinido', label: 'Indefinido' },
  { value: '3', label: '3 meses' },
  { value: '6', label: '6 meses' },
  { value: '12', label: '12 meses' },
]

const MONTHLY_SIGN_OPTIONS: ReadonlyArray<SegmentedOption<MonthlySign>> = [
  { value: 'add', label: 'Aumentar' },
  { value: 'sub', label: 'Reducir' },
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

const TERM_OPTIONS: ReadonlyArray<SegmentedOption<DebtMonths>> = (
  ['6', '12', '18', '24', '36'] as const
).map((value) => ({ value, label: value }))
const GOAL_OPTIONS: ReadonlyArray<SegmentedOption<DebtMonths>> = (
  ['6', '8', '12', '24', '36'] as const
).map((value) => ({ value, label: value }))

const INTENT_LABELS: Record<ScenarioIntent, string> = {
  purchase: 'Simular compra',
  income: 'Cambio de ingreso',
  expense: 'Cambio de gastos',
  debt: 'Abonar a deuda',
  'adjust-rule': 'Ajustar gasto fijo',
  financing: 'Financiar compra',
  'income-delay': 'Retraso de ingreso',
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
  const [calendarOpen, setCalendarOpen] = useState(false)
  const select = (dateISO: string) => {
    onChange(minISO !== undefined && dateISO < minISO ? minISO : dateISO)
    setCalendarOpen(false)
  }
  return (
    <View layout={{ gap: spacing.xs }}>
      <ScenarioRow
        title={label}
        icon="calendar"
        detail={formatSpanishDate(value)}
        expanded={calendarOpen}
        onPress={() => setCalendarOpen((v) => !v)}
      />
      {calendarOpen ? (
        <EnteringView layout={{ gap: spacing.xs }}>
          <View layout={{ flexDirection: 'row', gap: spacing.xs }}>
            {[0, 1, 3].map((months) => (
              <Button
                key={months}
                size="sm"
                variant="tonal"
                layout={{ flex: 1 }}
                title={months === 0 ? 'Hoy' : months === 1 ? '+1 mes' : '+3 meses'}
                onPress={() => select(addMonthsISO(today, months))}
              />
            ))}
          </View>
          <MovementCalendar
            value={value}
            today={today}
            onSelect={select}
            onMonthChange={() => {}}
          />
        </EnteringView>
      ) : null}
    </View>
  )
}
const CUSTOM_FIELDS = [
  { key: 'extraMonthlyIncome', label: 'Ingreso mensual', icon: 'arrowUp' },
  { key: 'extraMonthlyExpense', label: 'Gasto mensual', icon: 'repeat' },
  { key: 'oneTimeDeltaToday', label: 'Cambio único', icon: 'receipt' },
  { key: 'extraDebtMonthlyPayment', label: 'Abono mensual', icon: 'debts' },
  { key: 'extraDebtOneTimePayment', label: 'Abono único', icon: 'loan' },
] as const
type CustomKey = (typeof CUSTOM_FIELDS)[number]['key']
function CustomChanges({
  draft,
  update,
  today,
  hasDebts,
}: {
  draft: SimulationPatch
  update: (patch: Partial<SimulationPatch>) => void
  today: string
  hasDebts: boolean
}) {
  const { spacing, colors, radii } = useTheme()
  const [editing, setEditing] = useState<CustomKey | null>(null)
  const [adding, setAdding] = useState(false)
  const [negative, setNegative] = useState(false)
  const fields = CUSTOM_FIELDS.filter(
    ({ key }) => hasDebts || !key.startsWith('extraDebt') || draft[key],
  )
  const empty = fields.filter(({ key }) => !draft[key])
  const open = (key: CustomKey) => {
    setNegative((draft[key] ?? 0) < 0)
    setEditing(key)
    setAdding(false)
  }
  return (
    <View layout={{ gap: spacing.sm }}>
      {fields.map(({ key, label, icon }) => {
        const value = draft[key] ?? 0
        const once = key === 'oneTimeDeltaToday'
        if (editing !== key) {
          if (!value) return null
          const signed = key === 'extraMonthlyIncome' || once ? value : -value
          return (
            <ScenarioRow
              key={key}
              title={once && value < 0 ? 'Compra' : label}
              detail={formatCOP(signed, { signed: true })}
              icon={icon}
              onPress={() => open(key)}
            />
          )
        }
        return (
          <Card key={key} variant="low" layout={{ gap: spacing.sm }}>
            {once ? (
              <SegmentedControl
                variant="inset"
                fullWidth
                value={negative ? 'sub' : 'add'}
                options={[
                  { value: 'add', label: 'Recibir' },
                  { value: 'sub', label: 'Gastar' },
                ]}
                onChange={(v) => {
                  setNegative(v === 'sub')
                  update({ oneTimeDeltaToday: v === 'sub' ? -Math.abs(value) : Math.abs(value) })
                }}
              />
            ) : null}
            <MoneyInput
              label={negative && !once ? `Reducir · ${label}` : label}
              value={Math.abs(value)}
              onChangeValue={(v) => update({ [key]: negative ? -v : v })}
            />
            {once ? (
              <ScenarioDateField
                label="Fecha"
                today={today}
                minISO={today}
                value={draft.oneTimeDeltaDateISO ?? today}
                onChange={(date) => update({ oneTimeDeltaDateISO: date })}
              />
            ) : null}
            <View layout={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Button
                title="Quitar"
                variant="ghost"
                onPress={() => {
                  update(
                    once ? { oneTimeDeltaToday: 0, oneTimeDeltaDateISO: undefined } : { [key]: 0 },
                  )
                  setEditing(null)
                }}
              />
              <Button title="Listo" variant="tonal" onPress={() => setEditing(null)} />
            </View>
          </Card>
        )
      })}
      {!editing && empty.length > 0 ? (
        adding || empty.length === fields.length ? (
          <>
            {empty.map(({ key, label, icon }) => (
              <ScenarioRow picker key={key} title={label} icon={icon} onPress={() => open(key)} />
            ))}
            {adding ? (
              <Button title="Cancelar" variant="ghost" onPress={() => setAdding(false)} />
            ) : null}
          </>
        ) : (
          <Button
            title="Añadir cambio"
            variant="tonal"
            style={{ cornerRadius: radii.md }}
            leftIcon={
              <Icon
                name="plus"
                layout={{ width: 18, height: 18 }}
                style={{ tintColor: colors.primary }}
              />
            }
            onPress={() => setAdding(true)}
          />
        )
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

function DebtPicker({
  debts,
  selectedId,
  onSelect,
}: {
  debts: FinancialState['debts']
  selectedId: string | undefined
  onSelect: (debtId: string | undefined) => void
}) {
  const selected =
    debts.find((d) => d.id === selectedId) ?? (debts.length === 1 ? debts[0] : undefined)
  const options = [
    { value: 'auto', label: 'Repartir automático', detail: 'Prioriza las deudas de mayor tasa' },
    ...debts.map((debt) => ({
      value: debt.id,
      label: debt.name,
      detail: `${formatCOP(debt.balance)} · ${(debt.annualRateEA * 100).toFixed(1)}% E.A.`,
    })),
  ]
  return (
    <ScenarioSelect
      title={selected?.name ?? 'Repartir automático'}
      icon={
        selected?.kind === 'credit_card'
          ? 'debts'
          : /vehículo|carro|auto/i.test(selected?.name ?? '')
            ? 'car'
            : 'bank'
      }
      detail={formatCOP(selected?.balance ?? debts.reduce((sum, d) => sum + d.balance, 0))}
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
  const { colors, spacing, typography, radii } = useTheme()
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
  const [panel, setPanel] = useState<'edit' | 'save' | 'details'>('edit')
  const [showSaved, setShowSaved] = useState(false)
  const [financeEdit, setFinanceEdit] = useState<'purchase' | 'rate' | null>(null)
  const [editingReduction, setEditingReduction] = useState(false)
  const [debtMode, setDebtMode] = useState<'goal' | 'amount'>('amount')
  const [goalMet, setGoalMet] = useState(false)
  const startDraft = (patch: SimulationPatch, name: string) => {
    setShowSaved(false)
    setFinanceEdit(null)
    setEditingReduction(false)
    setPanel('edit')
    setDebtMode('amount')
    setDebouncedDraft(patch)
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
  const initialRuleAdjustmentId = Object.keys(draft.ruleAdjustments ?? {})[0]
  const [selectedRuleId, setSelectedRuleId] = useState<string | null>(
    initialRuleAdjustmentId ??
      state.rules.find(
        (rule) => rule.active && rule.kind === 'expense' && rule.frequency !== 'once',
      )?.id ??
      null,
  )
  const [ruleMode, setRuleMode] = useState<RuleMode>(() => {
    const adjustment = initialRuleAdjustmentId
      ? draft.ruleAdjustments?.[initialRuleAdjustmentId]
      : undefined
    return adjustment?.amount !== undefined ? 'reduce' : adjustment?.endDateISO ? 'end' : 'cancel'
  })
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
  const pendingIncome = useMemo(
    () =>
      projection.timelineEvents.filter(
        (event) =>
          event.source === 'rule' &&
          event.kind === 'income' &&
          !event.skipped &&
          !event.paid &&
          event.paidAmount === undefined &&
          event.scheduledDateISO >= todayISO,
      ),
    [projection, todayISO],
  )
  const incomeRules = activeRules.filter(
    (rule) => rule.kind === 'income' && pendingIncome.some((event) => event.ruleId === rule.id),
  )
  const occurrences = pendingIncome.filter((event) => event.ruleId === selectedIncomeRuleId)
  const delayedEvent = occurrences.find((event) => event.originalDateISO === delayDateISO)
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
  const canApply =
    hasChanges &&
    !projection.error &&
    !preview.error &&
    (intent !== 'income-delay' || !!delayedEvent) &&
    (intent !== 'financing' || (draft.newDebt?.principal ?? 0) > 0)
  const maxScenarioDateISO = addDaysISO(todayISO, projectionHorizonDays - 1)
  const beyondHorizon =
    (intent === 'income-delay' &&
      delayedEvent !== undefined &&
      addDaysISO(delayedEvent.scheduledDateISO, Number(delayOption)) > maxScenarioDateISO) ||
    (draft.oneTimeDeltaDateISO !== undefined && draft.oneTimeDeltaDateISO > maxScenarioDateISO) ||
    (draft.extraMonthlyStartISO !== undefined && draft.extraMonthlyStartISO > maxScenarioDateISO) ||
    (draft.newDebt !== undefined && draft.newDebt.startDateISO > maxScenarioDateISO)

  const update = (patch: Partial<SimulationPatch>) => {
    if ('extraDebtTargetId' in patch || 'extraDebtOneTimePayment' in patch) setDebtMode('amount')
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
      const occurrence =
        pendingIncome.find((event) => event.ruleId === rule?.id)?.originalDateISO ?? todayISO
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
    setEditingReduction(false)
    setRuleMode(mode)
    const rule = adjustableRules.find((item) => item.id === selectedRuleId)
    if (rule === undefined) return
    if (mode === 'cancel') applyRuleAdjustment(rule.id, { active: false })
    else if (mode === 'reduce') applyRuleAdjustment(rule.id, { amount: rule.amount })
    else applyRuleAdjustment(rule.id, { endDateISO: todayISO })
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

  const purchaseDate = draft.oneTimeDeltaDateISO ?? todayISO
  const maximum = useMemo(
    () =>
      intent === 'purchase' && purchaseDate <= maxScenarioDateISO
        ? maxSafeOneTimeSpend({
            state,
            todayISO,
            horizonDays: projectionHorizonDays,
            dateISO: purchaseDate,
          })
        : null,
    [intent, purchaseDate, maxScenarioDateISO, projectionHorizonDays, state, todayISO],
  )

  const safeguard = state.liquidityFloor > 0 ? 'sin usar el colchón' : 'sin quedar en negativo'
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
            ? 'Tus ingresos actuales alcanzan.'
            : `Necesitas ${formatCOP(result.amount)} más al mes para cubrir tus gastos ${safeguard}.`,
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
          ? `No puedes aumentar tus gastos ${safeguard}.`
          : `Puedes gastar hasta ${formatCOP(result.amount)} más al mes ${safeguard}.`,
      )
    } else {
      setSavedNotice(result.reason ?? 'No se pudo calcular el cambio mensual.')
    }
  }

  const suggestDebt = (months: DebtMonths) => {
    const result = minExtraDebtPayment({
      state,
      todayISO,
      horizonDays: projectionHorizonDays,
      targetMonths: Number(months),
      targetId: selectedDebtId,
      patch: { ...draft, extraDebtMonthlyPayment: 0 },
    })
    setGoalMet(result.feasible)
    if (result.feasible) {
      update({ extraDebtMonthlyPayment: result.amount })
      setSavedNotice(
        result.amount === 0 ? 'Con tus cuotas actuales ya liquidas en ese plazo.' : null,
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
    hapticNotification('success')
    clearDraft()
    setBaseline(JSON.stringify([latest, scenarioNameRef.current]))
    setPanel('edit')
    setSavedNotice('Escenario guardado en este dispositivo.')
  }

  const apply = () => {
    const latest = validatedDraft()
    if (!latest) return
    replaceSimulation({ ...latest, enabled: true })
    clearDraft()
    setActiveScenarioName(scenarioNameRef.current)
    navigation.goBack()
  }

  const clearAndClose = () => {
    clearDraft()
    resetSimulation()
    setActiveScenarioName(null)
    navigation.goBack()
  }

  const editing = intent !== null
  const { recovery, clearDraft, stashDraft } = useSheetDraft(
    `scenario:${todayISO}:${JSON.stringify(route.params ?? {})}`,
    {
      draft,
      scenarioName,
      intent,
      baseline,
      editingActive,
      newDebtRateText,
      debtMode,
      debtMonths,
      duration,
      monthlySign,
      ruleMode,
      selectedRuleId,
      selectedDebtId,
      showDebtOneTime,
      selectedIncomeRuleId,
      delayDateISO,
      delayOption,
    },
    (saved) => {
      loadPatchIntoEditor(saved.draft, saved.scenarioName, saved.editingActive)
      setIntent(saved.intent)
      setBaseline(saved.baseline)
      setNewDebtRateText(saved.newDebtRateText)
      setDebtMode(saved.debtMode)
      setDebtMonths(saved.debtMonths)
      setDuration(saved.duration)
      setMonthlySign(saved.monthlySign)
      setRuleMode(saved.ruleMode)
      setSelectedRuleId(saved.selectedRuleId)
      setSelectedDebtId(saved.selectedDebtId)
      setShowDebtOneTime(saved.showDebtOneTime)
      setSelectedIncomeRuleId(saved.selectedIncomeRuleId)
      setDelayDateISO(saved.delayDateISO)
      setDelayOption(saved.delayOption)
    },
    editing && snapshot !== baseline,
  )
  const changeScenario = useCallback(() => {
    if (showSaved) {
      setShowSaved(false)
      return
    }
    if (panel !== 'edit') {
      setPanel('edit')
      return
    }
    stashDraft()
    setIntent(null)
  }, [stashDraft, panel, showSaved])
  const closeSheet = useSheetBack(navigation, editing || showSaved ? changeScenario : undefined)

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
          annualRateEA: draft.newDebt.annualRateEA,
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

  const saving = editing && panel === 'save'
  const comparing = editing && panel === 'details'
  const showComparison = useCallback(() => setPanel('details'), [])
  const selectedRule = adjustableRules.find((rule) => rule.id === selectedRuleId)
  const financing = draft.newDebt
  const title = comparing
    ? 'Comparación'
    : showSaved
      ? 'Escenarios guardados'
      : saving
        ? 'Guardar escenario'
        : intent === null
          ? 'Explorar simulaciones'
          : INTENT_LABELS[intent]
  const footer =
    intent === null ? (
      <Button
        title="Crear escenario personalizado"
        style={{ cornerRadius: spacing.lg }}
        layout={{ minHeight: 54 }}
        leftIcon={
          <Icon
            name="plus"
            layout={{ width: 18, height: 18 }}
            style={{ tintColor: colors.onPrimary }}
          />
        }
        onPress={() => selectIntent('custom')}
      />
    ) : saving ? (
      <Button
        title={saveStatus === 'replace' ? 'Reemplazar escenario' : 'Guardar escenario'}
        disabled={!canApply || saveStatus === 'full' || !scenarioName.trim()}
        onPress={saveCurrent}
      />
    ) : (
      <Button
        title="Ver en mi proyección"
        style={{ cornerRadius: spacing.lg }}
        layout={{ minHeight: 54 }}
        rightIcon={
          <Icon
            name="arrowRight"
            layout={{ width: 18, height: 18 }}
            style={{ tintColor: colors.onPrimary }}
          />
        }
        disabled={!canApply}
        onPress={apply}
      />
    )
  return (
    <SheetFormLayout
      wide={editing && !showSaved && panel === 'edit'}
      recovery={
        !showSaved && (!editing || initialIntent !== null) && panel === 'edit' ? recovery : null
      }
      key={showSaved ? 'saved' : editing ? panel : 'selector'}
      title={title}
      showFooterDivider={false}
      leftAction={
        editing || showSaved ? (
          <SheetBackButton
            label={saving || comparing ? 'Volver al escenario' : 'Cambiar escenario'}
            onPress={changeScenario}
          />
        ) : undefined
      }
      rightAction={
        saving || showSaved ? undefined : (
          <Button
            variant="ghost"
            accessibilityLabel={editing ? 'Guardar escenario' : 'Escenarios guardados'}
            disabled={editing && !canApply}
            layout={{ width: 44, height: 44, paddingHorizontal: 0 }}
            leftIcon={
              <Icon
                name="bookmark"
                layout={{ width: 22, height: 22 }}
                resizeMode="contain"
                style={{ tintColor: colors.onSurface }}
              />
            }
            onPress={() => (editing ? setPanel('save') : setShowSaved(true))}
          />
        )
      }
      onClose={closeSheet}
      footer={footer}
      footerPlacement="fixed"
    >
      {intent === null ? (
        <>
          {!showSaved ? (
            <>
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
                  <Text {...body}>
                    {describeScenario(simulation, { state, todayISO }).join(' · ')}
                  </Text>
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

              <View layout={{ gap: spacing.xs }}>
                <Text {...typography.titleMd} color={colors.onSurfaceVariant}>
                  Compras y deudas
                </Text>
                <ScenarioRow
                  picker
                  icon="shoppingBag"
                  title="Hacer una compra"
                  onPress={() => selectIntent('purchase')}
                />
                <ScenarioRow
                  picker
                  icon="debts"
                  title="Financiar una compra"
                  onPress={() => selectIntent('financing')}
                />
                {activeDebts.length > 0 ? (
                  <ScenarioRow
                    picker
                    icon="bank"
                    title="Abonar a una deuda"
                    onPress={() => selectIntent('debt')}
                  />
                ) : null}
              </View>
              <View layout={{ gap: spacing.xs }}>
                <Text {...typography.titleMd} color={colors.onSurfaceVariant}>
                  Ingresos y gastos
                </Text>
                <ScenarioRow
                  picker
                  icon="trendUp"
                  title="Cambiar mis ingresos"
                  onPress={() => selectIntent('income')}
                />
                <ScenarioRow
                  picker
                  icon="wallet"
                  title="Cambiar mis gastos"
                  onPress={() => selectIntent('expense')}
                />
                {adjustableRules.length > 0 ? (
                  <ScenarioRow
                    picker
                    icon="repeat"
                    title="Ajustar un gasto fijo"
                    onPress={() => selectIntent('adjust-rule')}
                  />
                ) : null}
                {incomeRules.length > 0 ? (
                  <ScenarioRow
                    picker
                    icon="calendarClock"
                    title="Retrasar un ingreso"
                    onPress={() => selectIntent('income-delay')}
                  />
                ) : null}
              </View>
              <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
              <ScenarioRow
                icon="bookmark"
                title="Escenarios guardados"
                detail={String(savedScenarios.length)}
                onPress={() => setShowSaved(true)}
              />
            </>
          ) : null}
          {showSaved && savedScenarios.length === 0 ? (
            <Text {...body}>
              Todavía no has guardado simulaciones. Toca el marcador al editar una para verla aquí.
            </Text>
          ) : null}
          {showSaved && savedScenarios.length > 0 ? (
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
                    <EnteringView key={`delete-${saved.id}`}>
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
                    </EnteringView>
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
      ) : comparing ? (
        <>
          <MetricRows insight={insight} />
          {canConvertToPlan ? (
            <View layout={{ gap: spacing.sm }}>
              <Text {...body}>
                Abrirás un formulario para revisar y confirmar. La simulación no registra
                movimientos ni cambia tus saldos.
              </Text>
              {simulation.enabled ? (
                <Text {...body}>
                  Si registras este cambio, quita el escenario activo para no sumarlo también en la
                  proyección.
                </Text>
              ) : null}
              <Button title="Convertir en plan" variant="secondary" onPress={convertToPlan} />
            </View>
          ) : null}
        </>
      ) : saving ? (
        <>
          <TextField
            label="Nombre del escenario"
            value={scenarioName}
            onChangeText={(name) => {
              scenarioNameRef.current = name
              setScenarioName(name)
            }}
            placeholder={INTENT_LABELS[intent]}
          />
          {saveStatus === 'replace' ? (
            <Text {...body}>Se reemplazará el escenario con este nombre.</Text>
          ) : saveStatus === 'full' ? (
            <Text {...body}>
              Ya tienes tres escenarios. Usa un nombre existente para reemplazarlo.
            </Text>
          ) : null}
        </>
      ) : (
        <SimulationColumns
          first={
            <>
              {preview.error || projection.error ? (
                <EnteringView key={preview.error ?? projection.error}>
                  <Card variant="warning">
                    <Text {...body}>{preview.error ?? projection.error}</Text>
                  </Card>
                </EnteringView>
              ) : intent === 'custom' && !hasChanges ? (
                <SectionTitle>Elige el primer cambio</SectionTitle>
              ) : (
                <ScenarioResult
                  onCompare={canApply ? showComparison : undefined}
                  intent={intent}
                  state={state}
                  base={projection}
                  scenario={preview}
                  patch={debouncedDraft}
                  insight={insight}
                  todayISO={todayISO}
                  debtGoalMonths={debtMode === 'goal' && goalMet ? Number(debtMonths) : undefined}
                />
              )}
              {savedNotice ? (
                <InlineNotice
                  message={savedNotice}
                  tone={savedNotice.startsWith('Escenario guardado') ? 'success' : 'neutral'}
                />
              ) : null}
            </>
          }
          second={
            <>
              {intent === 'purchase' ? (
                <>
                  <ScenarioAmount
                    label="Monto de compra"
                    value={Math.abs(draft.oneTimeDeltaToday)}
                    onChange={(value) => update({ oneTimeDeltaToday: -value })}
                    suggestedMax={Math.max(
                      100000,
                      Math.round((maximum?.amount ?? 0) * 1.5),
                      totals.expenses,
                    )}
                  />
                  <ScenarioDateField
                    label="Fecha de compra"
                    value={draft.oneTimeDeltaDateISO ?? todayISO}
                    today={todayISO}
                    minISO={todayISO}
                    onChange={(dateISO) => update({ oneTimeDeltaDateISO: dateISO })}
                  />
                  {maximum?.feasible ? (
                    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                      <View layout={{ flex: 1 }}>
                        <Text {...body}>{`Máximo ${safeguard}`}</Text>
                        <Text {...typography.titleLg} color={colors.onSurface}>
                          {formatCOP(maximum.amount)}
                        </Text>
                      </View>
                      <Button
                        title="Usar máximo"
                        variant="tonal"
                        style={{ cornerRadius: radii.md }}
                        disabled={maximum.amount <= 0}
                        onPress={() => update({ oneTimeDeltaToday: -maximum.amount })}
                      />
                    </View>
                  ) : maximum?.reason ? (
                    <Text {...body}>{maximum.reason}</Text>
                  ) : null}
                </>
              ) : null}

              {intent === 'income' || intent === 'expense' ? (
                <>
                  <SegmentedControl<MonthlySign>
                    variant="inset"
                    fullWidth
                    options={MONTHLY_SIGN_OPTIONS}
                    value={monthlySign}
                    onChange={changeMonthlySign}
                  />
                  <ScenarioAmount
                    label={intent === 'income' ? 'Cambio mensual' : 'Gasto mensual'}
                    suggestedMax={Math.max(
                      100000,
                      intent === 'income' ? totals.income : totals.expenses + totals.debt,
                    )}
                    value={
                      intent === 'income'
                        ? Math.abs(draft.extraMonthlyIncome)
                        : Math.abs(draft.extraMonthlyExpense)
                    }
                    onChange={(value) =>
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
                          extraMonthlyEndISO: addDaysISO(
                            addMonthsISO(dateISO, Number(duration)),
                            -1,
                          ),
                        })
                      } else {
                        update({ extraMonthlyStartISO: dateISO })
                      }
                    }}
                  />
                  <ScenarioSelect<Duration>
                    icon="clock"
                    title="Duración"
                    options={DURATION_OPTIONS}
                    value={duration}
                    onChange={setMonthlyDuration}
                  />
                  {monthlySign === 'add' ? (
                    <Button
                      title={`Sugerir monto ${safeguard}`}
                      variant="secondary"
                      onPress={() => suggestMonthly(intent)}
                    />
                  ) : null}
                </>
              ) : null}

              {intent === 'debt' ? (
                <>
                  <DebtPicker
                    debts={activeDebts}
                    selectedId={selectedDebtId}
                    onSelect={(debtId) => {
                      setSelectedDebtId(debtId)
                      update({ extraDebtTargetId: debtId })
                    }}
                  />
                  <SegmentedControl
                    variant="inset"
                    fullWidth
                    options={[
                      { value: 'amount', label: 'Definir abono' },
                      { value: 'goal', label: 'Elegir plazo' },
                    ]}
                    value={debtMode}
                    onChange={(mode) => {
                      setDebtMode(mode)
                      setSavedNotice(null)
                      if (mode === 'goal') suggestDebt(debtMonths)
                    }}
                  />
                  {debtMode === 'amount' ? (
                    <ScenarioAmount
                      label="Abono mensual"
                      value={draft.extraDebtMonthlyPayment}
                      onChange={(value) => update({ extraDebtMonthlyPayment: value })}
                      suggestedMax={Math.max(100000, totals.debt * 2)}
                    />
                  ) : (
                    <>
                      <Text {...body}>Meses para saldar la deuda</Text>
                      <SegmentedControl
                        variant="inset"
                        fullWidth
                        options={GOAL_OPTIONS}
                        value={debtMonths}
                        onChange={(months) => {
                          setDebtMonths(months)
                          suggestDebt(months)
                        }}
                      />
                    </>
                  )}
                  {showDebtOneTime ? (
                    <MoneyInput
                      label="Abono único hoy (opcional)"
                      value={draft.extraDebtOneTimePayment ?? 0}
                      onChangeValue={(value) =>
                        update({ extraDebtOneTimePayment: value > 0 ? value : undefined })
                      }
                      hint="Simula cómo bajaría tu deuda si abonas hoy."
                    />
                  ) : (
                    <Button
                      title="Añadir abono único"
                      leftIcon={
                        <Icon
                          name="plus"
                          layout={{ width: 18, height: 18 }}
                          style={{ tintColor: colors.primary }}
                        />
                      }
                      variant="ghost"
                      onPress={() => setShowDebtOneTime(true)}
                    />
                  )}
                  {activeDebts.length > 0 ? (
                    <Button
                      title="Ver plan de pago"
                      variant="tonal"
                      fullWidth
                      onPress={() => {
                        const routeNames = navigation.getState().routeNames as readonly string[]
                        const params = selectedDebtId ? { debtId: selectedDebtId } : undefined
                        if (routeNames.includes('DeudaPlanSheet')) {
                          ;(
                            navigation as unknown as StackNavigationProp<PlanStackParamList>
                          ).navigate('DeudaPlanSheet', params)
                          return
                        }
                        markExplicitSubPageNavigation()
                        const target = {
                          screen: 'PlanTab' as const,
                          params: {
                            screen: 'DeudaPlanSheet' as const,
                            params,
                            initial: false,
                            pop: true,
                          },
                        }
                        rootNavigation.navigate('MainTabs', target)
                      }}
                    />
                  ) : null}
                </>
              ) : null}

              {intent === 'adjust-rule' ? (
                <>
                  <ScenarioSelect
                    title={selectedRule?.title ?? 'Movimiento'}
                    icon="repeat"
                    detail={selectedRule ? describeRuleSchedule(selectedRule) : 'Seleccionar'}
                    options={adjustableRules.map((rule) => ({
                      value: rule.id,
                      label: rule.title,
                      detail: formatCOP(rule.amount),
                    }))}
                    value={selectedRuleId ?? ''}
                    onChange={(id) => {
                      const rule = adjustableRules.find((r) => r.id === id)
                      if (rule) selectRule(rule)
                    }}
                  />
                  <SegmentedControl<RuleMode>
                    variant="inset"
                    fullWidth
                    value={ruleMode}
                    options={RULE_MODE_OPTIONS}
                    onChange={changeRuleMode}
                  />
                  {ruleMode === 'reduce' && selectedRuleId !== null ? (
                    <View
                      layout={{
                        flexDirection: 'row',
                        gap: spacing.sm,
                        padding: spacing.lg,
                        alignItems: 'center',
                      }}
                      style={{ background: colors.surfaceContainerLow, cornerRadius: spacing.lg }}
                    >
                      <View layout={{ flex: 1, gap: spacing.xs }}>
                        <Text {...body}>Antes</Text>
                        <View layout={{ minHeight: 44, justifyContent: 'center' }}>
                          <Text {...typography.headlineMd} color={colors.onSurface}>
                            {formatCOP(selectedRule?.amount ?? 0)}
                          </Text>
                        </View>
                      </View>
                      <Icon
                        name="arrowRight"
                        layout={{ width: 20, height: 20 }}
                        style={{ tintColor: colors.onSurfaceVariant }}
                      />
                      <View layout={{ flex: 1, gap: spacing.xs }}>
                        <Text {...body}>Nuevo monto</Text>
                        {editingReduction ? (
                          <MoneyInput
                            autoFocus
                            inline
                            hideClear
                            accessibilityLabel="Nuevo monto"
                            value={draft.ruleAdjustments?.[selectedRuleId]?.amount ?? 0}
                            onChangeValue={(value) =>
                              applyRuleAdjustment(selectedRuleId, { amount: value })
                            }
                          />
                        ) : (
                          <Button
                            accessibilityLabel={`Editar nuevo monto, ${formatCOP(draft.ruleAdjustments?.[selectedRuleId]?.amount ?? 0)}`}
                            layout={{
                              paddingHorizontal: 0,
                              justifyContent: 'flex-start',
                              gap: spacing.xs,
                            }}
                            variant="ghost"
                            leftIcon={
                              <Text
                                {...typography.headlineMd}
                                layout={{ flexShrink: 1 }}
                                color={colors.primary}
                              >
                                {formatCOP(draft.ruleAdjustments?.[selectedRuleId]?.amount ?? 0)}
                              </Text>
                            }
                            rightIcon={
                              <Icon
                                name="edit"
                                layout={{ width: 15, height: 15 }}
                                style={{ tintColor: colors.primary }}
                              />
                            }
                            onPress={() => setEditingReduction(true)}
                          />
                        )}
                      </View>
                    </View>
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
                </>
              ) : null}

              {intent === 'financing' && financing ? (
                <>
                  <View>
                    <ScenarioRow
                      icon="shoppingBag"
                      title="Compra"
                      detail={formatCOP(financing.principal)}
                      expanded={financeEdit === 'purchase'}
                      onPress={() => setFinanceEdit(financeEdit === 'purchase' ? null : 'purchase')}
                    />
                    {financeEdit === 'purchase' ? (
                      <EnteringView key="finance-purchase-editor">
                        <View layout={{ gap: spacing.sm }}>
                          <MoneyInput
                            label="Monto financiado"
                            value={financing.principal}
                            onChangeValue={(principal) =>
                              update({ newDebt: { ...financing, principal } })
                            }
                          />
                          <TextField
                            label="Nombre"
                            value={financing.name}
                            onChangeText={(name) => update({ newDebt: { ...financing, name } })}
                          />
                        </View>
                      </EnteringView>
                    ) : null}
                    <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                    <ScenarioRow
                      icon="percent"
                      title="Tasa efectiva anual"
                      detail={`${Number((financing.annualRateEA * 100).toFixed(3))} %`}
                      expanded={financeEdit === 'rate'}
                      onPress={() => setFinanceEdit(financeEdit === 'rate' ? null : 'rate')}
                    />
                    {financeEdit === 'rate' ? (
                      <EnteringView key="finance-rate-editor">
                        {(() => {
                          const rateValue =
                            newDebtRateText ??
                            String(Math.round((draft.newDebt?.annualRateEA ?? 0.24) * 1000) / 10)
                          const parsedRate = Number(rateValue.trim().replace(',', '.'))
                          const rateError =
                            rateValue.trim() !== '' &&
                            (!Number.isFinite(parsedRate) || parsedRate < 0 || parsedRate > 1000)
                              ? 'Entre 0 y 1.000 %'
                              : undefined
                          return (
                            <TextField
                              label="Tasa E.A. (%)"
                              value={rateValue}
                              keyboardType="decimal"
                              error={rateError}
                              onBeforeTextChange={(edit) =>
                                sanitizeDecimalInput(edit.text, edit.proposedText)
                              }
                              onChangeText={(text) => {
                                setNewDebtRateText(text)
                                const trimmed = text.trim()
                                if (trimmed === '') {
                                  update({ newDebt: { ...financing, annualRateEA: 0 } })
                                  return
                                }
                                const parsed = Number(trimmed.replace(',', '.'))
                                if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1000) return
                                update({ newDebt: { ...financing, annualRateEA: parsed / 100 } })
                              }}
                            />
                          )
                        })()}
                      </EnteringView>
                    ) : null}
                    <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                    <ScenarioDateField
                      label="Inicio"
                      value={financing.startDateISO}
                      today={todayISO}
                      minISO={todayISO}
                      onChange={(startDateISO) =>
                        update({ newDebt: { ...financing, startDateISO } })
                      }
                    />
                  </View>
                  <Text {...typography.labelLg} color={colors.onSurface}>
                    Plazo en meses
                  </Text>
                  <SegmentedControl<DebtMonths>
                    variant="inset"
                    fullWidth
                    options={TERM_OPTIONS}
                    value={String(financing.termMonths) as DebtMonths}
                    onChange={(value) =>
                      update({ newDebt: { ...financing, termMonths: Number(value) } })
                    }
                  />
                </>
              ) : null}

              {intent === 'income-delay' ? (
                <>
                  <ScenarioSelect
                    icon="wallet"
                    title={
                      incomeRules.find((r) => r.id === selectedIncomeRuleId)?.title ?? 'Ingreso'
                    }
                    detail={
                      delayedEvent
                        ? `${formatSpanishDate(delayedEvent.scheduledDateISO, 'short')} · ${formatCOP(delayedEvent.amount)}`
                        : 'Seleccionar'
                    }
                    value={delayedEvent?.key ?? ''}
                    options={pendingIncome.map((event) => ({
                      value: event.key,
                      label: event.title,
                      detail: `${formatSpanishDate(event.scheduledDateISO)} · ${formatCOP(event.amount)}`,
                    }))}
                    onChange={(key) => {
                      const event = pendingIncome.find((e) => e.key === key)
                      if (!event?.ruleId) return
                      setSelectedIncomeRuleId(event.ruleId)
                      setDelayDateISO(event.originalDateISO)
                      update({
                        incomeDelay: {
                          ruleId: event.ruleId,
                          originalDateISO: event.originalDateISO,
                          delayDays: Number(delayOption),
                        },
                      })
                    }}
                  />
                  <SegmentedControl<DelayOption>
                    variant="inset"
                    fullWidth
                    options={DELAY_OPTIONS}
                    value={delayOption}
                    onChange={setDelay}
                  />
                </>
              ) : null}
              {(intent === 'income-delay' || intent === 'financing') &&
              !preview.error &&
              !projection.error ? (
                <ScenarioFootnote
                  intent={intent}
                  state={state}
                  base={projection}
                  scenario={preview}
                  patch={debouncedDraft}
                  insight={insight}
                  todayISO={todayISO}
                />
              ) : null}
              {intent === 'custom' ? (
                <CustomChanges
                  draft={draft}
                  update={update}
                  today={todayISO}
                  hasDebts={activeDebts.length > 0}
                />
              ) : null}

              {beyondHorizon ? (
                <Card variant="warning" padding={spacing.md} layout={{ gap: spacing.sm }}>
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                  >
                    Hay una fecha fuera del periodo proyectado.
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

              {editingActive ? (
                <Button title="Quitar escenario" variant="ghost" onPress={clearAndClose} />
              ) : null}
            </>
          }
        />
      )}
    </SheetFormLayout>
  )
}
