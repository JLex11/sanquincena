import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useRef, useState } from 'react'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import {
  Button,
  Card,
  FormChapter,
  InlineNotice,
  ProgressBar,
  SelectField,
  type SelectOption,
  SheetFormLayout,
} from '../../components/ui'
import {
  buildBudgetOverview,
  monthlyExpensesByCategory,
  sanitizeBudgets,
  suggestBudgets,
} from '../../domain/budgets'
import { expenseCategory } from '../../domain/expenseCategory'
import { formatCOP } from '../../domain/format'
import { recurrenceCadenceLabel } from '../../domain/recurrence/cadence'
import type { Budget } from '../../domain/types'
import type {
  PlataStackParamList,
  RootStackParamList,
  StackNavigationProp,
} from '../../navigation/types'
import {
  useBudgets,
  useFinancialActions,
  useFinancialState,
  useTodayISO,
} from '../../state/financialSelectors'
import { useRecurrence } from '../../state/RecurrenceStore'
import { useTheme } from '../../theme/tokens'
import { useSheetDraft } from '../useSheetDraft'
import { availableBudgetCategories, mergeBudgetSuggestions } from './budgetSuggestions'

export function ControlSheet() {
  const navigation = useNavigation<StackNavigationProp<PlataStackParamList, 'ControlSheet'>>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const budgets = useBudgets()
  const { setBudgets } = useFinancialActions()
  const { suggestions, draftFor, dismiss } = useRecurrence()
  const { colors, fonts, spacing, typography } = useTheme()

  const suggested = useMemo(() => suggestBudgets(state, todayISO), [state, todayISO])
  const history = suggested.filter((item) => item.monthlyLimit > 0)
  const [rows, setRows] = useState<Budget[]>(() => sanitizeBudgets(budgets) ?? [])
  const [removed, setRemoved] = useState<string[]>([])
  const drafts = useMemo(
    () => rows.filter((row) => !removed.includes(row.category)),
    [rows, removed],
  )
  const fields = useRef(new Map<string, MoneyInputHandle>())
  const pendingFocus = useRef<string | null>(null)
  const [newCategory, setNewCategory] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const { recovery, clearDraft } = useSheetDraft(
    'budgets',
    { rows, removed, newCategory },
    (saved) => {
      const active =
        sanitizeBudgets(saved.rows.filter((row) => !saved.removed.includes(row.category))) ?? []
      const discarded =
        sanitizeBudgets(saved.rows.filter((row) => saved.removed.includes(row.category))) ?? []
      const archived = discarded.filter(
        (row) => !active.some((item) => item.category === row.category),
      )
      setRows([...active, ...archived])
      setRemoved(archived.map((item) => item.category))
      setNewCategory(saved.newCategory ? expenseCategory(saved.newCategory) : '')
      setSubmitted(false)
    },
  )
  const close = () => navigation.goBack()
  const saving = useRef(false)

  const spentByCategory = useMemo(
    () => monthlyExpensesByCategory(state, todayISO),
    [state, todayISO],
  )
  const overview = useMemo(
    () => buildBudgetOverview(state, drafts, todayISO),
    [state, drafts, todayISO],
  )
  const subscriptions = useMemo(
    () =>
      suggestions.filter(
        (pattern) =>
          pattern.kind === 'expense' &&
          (pattern.cadence === 'monthly' || pattern.cadence === 'semiannual'),
      ),
    [suggestions],
  )
  const monthlySubscriptions = subscriptions.reduce(
    (sum, pattern) => sum + (pattern.cadence === 'monthly' ? pattern.amount : pattern.amount / 6),
    0,
  )

  const availableCategories = useMemo(
    () => availableBudgetCategories(rows, spentByCategory, suggested, state.rules),
    [rows, spentByCategory, suggested, state.rules],
  )
  const selectedNewCategory = availableCategories.includes(newCategory)
    ? newCategory
    : (availableCategories[0] ?? '')
  const categoryOptions: ReadonlyArray<SelectOption<string>> = availableCategories.map(
    (category) => ({
      value: category,
      label: category,
      detail: spentByCategory[category]
        ? `Gastado este mes · ${formatCOP(spentByCategory[category]!)}`
        : undefined,
    }),
  )

  const updateLimit = (category: string, monthlyLimit: number) => {
    setRows((prev) =>
      prev.map((budget) => (budget.category === category ? { ...budget, monthlyLimit } : budget)),
    )
  }

  const full = drafts.length >= 20
  const withSuggestions = mergeBudgetSuggestions(rows, removed, history)
  const addCategory = (category: string, focus = true) => {
    if (!category || full) return
    if (focus) pendingFocus.current = category
    setRemoved((prev) => prev.filter((name) => name !== category))
    setRows((prev) =>
      prev.some((item) => item.category === category)
        ? prev
        : [...prev, { category, monthlyLimit: 0 }],
    )
    setNewCategory('')
  }

  const missing = drafts.filter((item) => item.monthlyLimit <= 0)
  const ratio = overview.totalLimit > 0 ? overview.totalSpent / overview.totalLimit : 0
  const save = () => {
    if (saving.current) return
    setSubmitted(true)
    if (missing[0]) {
      fields.current.get(missing[0].category)?.focus()
      return
    }
    if (!drafts.length && !budgets.length) return
    saving.current = true
    setBudgets(drafts)
    clearDraft()
    navigation.goBack()
  }

  return (
    <SheetFormLayout
      recovery={recovery}
      title={subscriptions.length ? 'Límites y suscripciones' : 'Límites de gasto'}
      subtitle={
        overview.totalLimit > 0
          ? `Este mes · ${formatCOP(overview.totalSpent)} de ${formatCOP(overview.totalLimit)} · ${Math.round(100 * ratio)}%`
          : 'Define cuánto quieres gastar al mes por categoría.'
      }
      onClose={close}
      fitToContent={false}
      footerPlacement="fixed"
      footer={
        <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button title="Cerrar" variant="secondary" onPress={close} />
          {drafts.length || budgets.length ? (
            <Button
              title={drafts.length ? 'Guardar límites' : 'Quitar límites'}
              variant="primary"
              layout={{ flex: 1 }}
              onPress={save}
            />
          ) : null}
        </View>
      }
    >
      <View layout={{ gap: spacing.lg }}>
        <View layout={{ gap: spacing.sm }}>
          {overview.totalLimit > 0 ? (
            <ProgressBar value={ratio} tone={ratio > 1 ? 'error' : 'primary'} />
          ) : null}
          {submitted && missing.length > 0 ? (
            <InlineNotice
              tone="error"
              message={
                missing.length === 1 && missing[0]
                  ? `Falta el límite de ${missing[0].category}.`
                  : `Faltan ${missing.length} límites por definir.`
              }
            />
          ) : null}
          {withSuggestions !== rows ? (
            <Button
              title="Sugerir desde mi historial"
              variant="ghost"
              size="sm"
              onPress={() => setRows(withSuggestions)}
            />
          ) : null}

          {rows.map((budget) => {
            if (removed.includes(budget.category))
              return (
                <Card
                  key={budget.category}
                  variant="low"
                  padding={spacing.md}
                  layout={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}
                >
                  <Text {...typography.bodyMd} color={colors.onSurfaceVariant} layout={{ flex: 1 }}>
                    {budget.category}
                  </Text>
                  <Button
                    title="Deshacer"
                    variant="ghost"
                    disabled={full}
                    onPress={() => addCategory(budget.category, false)}
                  />
                </Card>
              )
            const progress = overview.items.find((item) => item.category === budget.category)
            const limit = budget.monthlyLimit
            const spent = progress?.spent ?? 0
            const over = limit > 0 && spent > limit
            return (
              <Card
                key={budget.category}
                variant="surface"
                padding={spacing.lg}
                layout={{ gap: spacing.sm }}
              >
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
                    numberOfLines={1}
                    layout={{ flex: 1 }}
                  >
                    {budget.category}
                  </Text>
                  <Button
                    title="Quitar"
                    variant="ghost"
                    size="sm"
                    onPress={() => setRemoved((prev) => [...prev, budget.category])}
                  />
                </View>
                {limit > 0 ? (
                  <ProgressBar
                    value={Math.min(1, spent / limit)}
                    tone={over ? 'error' : 'primary'}
                  />
                ) : null}
                <Text
                  color={over ? colors.error : colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                >
                  {limit > 0
                    ? `${formatCOP(spent)} de ${formatCOP(limit)} · ${over ? `excedido por ${formatCOP(spent - limit)}` : `quedan ${formatCOP(Math.max(0, limit - spent))}`}`
                    : `Gastado ${formatCOP(spent)} · sin límite`}
                </Text>
                <MoneyInput
                  ref={(input) => {
                    if (!input) {
                      fields.current.delete(budget.category)
                      return
                    }
                    fields.current.set(budget.category, input)
                    if (pendingFocus.current === budget.category) {
                      pendingFocus.current = null
                      input.focus()
                    }
                  }}
                  label={`Límite de ${budget.category}`}
                  value={budget.monthlyLimit}
                  initialEmptyIfZero
                  error={
                    submitted && limit <= 0 ? `Ponle un límite a ${budget.category}.` : undefined
                  }
                  onChangeValue={(value) => updateLimit(budget.category, value)}
                />
              </Card>
            )
          })}

          {full ? (
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              Puedes tener hasta 20 categorías.
            </Text>
          ) : categoryOptions.length > 0 ? (
            <View layout={{ gap: spacing.sm }}>
              <SelectField
                label={drafts.length ? 'Agregar otra categoría' : 'Categoría'}
                options={categoryOptions}
                value={selectedNewCategory}
                hint={
                  categoryOptions.find((option) => option.value === selectedNewCategory)?.detail
                }
                onChange={setNewCategory}
              />
              <Button
                title="Agregar límite"
                variant="secondary"
                onPress={() => addCategory(selectedNewCategory)}
              />
            </View>
          ) : null}
        </View>

        {subscriptions.length > 0 ? (
          <View layout={{ gap: spacing.sm }}>
            <FormChapter title="Posibles suscripciones" />
            <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.sm }}>
              <Text
                {...typography.bodySm}
                font={fonts.tabularRegular}
                color={colors.onSurfaceVariant}
              >
                {`${subscriptions.length} cobro${subscriptions.length === 1 ? '' : 's'} recurrente${subscriptions.length === 1 ? '' : 's'} · ${formatCOP(monthlySubscriptions)} al mes`}
              </Text>
              {subscriptions.map((pattern, index) => {
                const monthly = pattern.cadence === 'monthly' ? pattern.amount : pattern.amount / 6
                return (
                  <View key={pattern.key} layout={{ gap: spacing.xs }}>
                    {index > 0 ? (
                      <View
                        layout={{ height: 1, marginBottom: spacing.xxs }}
                        style={{ background: colors.outlineVariant }}
                      />
                    ) : null}
                    <View layout={{ gap: spacing.xxs }}>
                      <View
                        layout={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: spacing.sm,
                        }}
                      >
                        <Text
                          {...typography.titleMd}
                          color={colors.onSurface}
                          numberOfLines={1}
                          layout={{ flex: 1 }}
                        >
                          {pattern.title}
                        </Text>
                        <Text
                          {...typography.labelMd}
                          font={fonts.tabularBold}
                          color={colors.onSurface}
                          numberOfLines={1}
                        >
                          {`${formatCOP(monthly)}/mes`}
                        </Text>
                      </View>
                      <Text
                        {...typography.labelSm}
                        font={fonts.tabularRegular}
                        color={colors.onSurfaceVariant}
                        numberOfLines={1}
                      >
                        {`${recurrenceCadenceLabel(pattern.cadence)} · ${formatCOP(pattern.amount)} · ${formatCOP(monthly * 12)} al año`}
                      </Text>
                    </View>
                    <View layout={{ flexDirection: 'row', gap: spacing.xs }}>
                      <Button
                        title="Programar"
                        variant="tonal"
                        size="sm"
                        accessibilityLabel={`Programar ${pattern.title}`}
                        onPress={() =>
                          rootNavigation.navigate('MovimientoFormSheet', {
                            draft: draftFor(pattern),
                            recurrencePatternKey: pattern.key,
                          })
                        }
                      />
                      <Button
                        title="No sugerir"
                        variant="ghost"
                        size="sm"
                        accessibilityLabel={`No sugerir ${pattern.title}`}
                        onPress={() => dismiss(pattern.key)}
                      />
                    </View>
                  </View>
                )
              })}
            </Card>
          </View>
        ) : null}
      </View>
    </SheetFormLayout>
  )
}
