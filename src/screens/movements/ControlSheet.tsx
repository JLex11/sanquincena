import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useRef, useState } from 'react'
import type { MoneyInputHandle } from '../../components/MoneyInput'
import {
  Button,
  Card,
  InlineNotice,
  SelectField,
  type SelectOption,
  SheetFormLayout,
} from '../../components/ui'
import { monthlyExpensesByCategory, sanitizeBudgets, suggestBudgets } from '../../domain/budgets'
import { expenseCategory } from '../../domain/expenseCategory'
import { formatCOP } from '../../domain/format'
import type { Budget } from '../../domain/types'
import type {
  PlataStackParamList,
  ScreenRouteProp,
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
import { BudgetLimitRow } from './BudgetLimitRow'
import { availableBudgetCategories, mergeBudgetSuggestions } from './budgetSuggestions'
import { SubscriptionCalendarSheet } from './SubscriptionCalendarSheet'

export function ControlSheet() {
  const route = useRoute<ScreenRouteProp<PlataStackParamList, 'ControlSheet'>>()
  return route.params?.section === 'subscriptions' ? <Subscriptions /> : <BudgetSheet />
}

function Subscriptions() {
  const recurrence = useRecurrence()
  return <SubscriptionCalendarSheet recurrence={recurrence} />
}

function BudgetSheet() {
  const navigation = useNavigation<StackNavigationProp<PlataStackParamList, 'ControlSheet'>>()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const budgets = useBudgets()
  const { setBudgets } = useFinancialActions()
  const { colors, spacing, typography } = useTheme()

  const suggested = useMemo(() => suggestBudgets(state, todayISO), [state, todayISO])
  const history = suggested.filter((item) => item.monthlyLimit > 0)
  const [rows, setRows] = useState<Budget[]>(() => sanitizeBudgets(budgets) ?? [])
  const [removed, setRemoved] = useState<string[]>([])
  const drafts = useMemo(
    () => rows.filter((row) => !removed.includes(row.category)),
    [rows, removed],
  )
  const fields = useRef(new Map<string, MoneyInputHandle>())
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
  // Changing a limit does not change the month's ledger.
  const overview = drafts.reduce(
    (total, row) => {
      if (row.monthlyLimit > 0) {
        const spent = spentByCategory[row.category] ?? 0
        total.totalLimit += row.monthlyLimit
        total.totalSpent += spent
        if (spent > row.monthlyLimit) total.overCount++
      }
      return total
    },
    { totalLimit: 0, totalSpent: 0, overCount: 0 },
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
  const addCategory = (category: string) => {
    if (!category || full) return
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
      title="Límites de gasto"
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

          {drafts.length ? (
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: spacing.xs,
                flexWrap: 'wrap',
              }}
            >
              <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                Arrastra el círculo para ajustar
              </Text>
              {overview.overCount > 0 ? (
                <Text {...typography.labelMd} color={colors.error}>
                  {overview.overCount === 1
                    ? '1 límite excedido'
                    : `${overview.overCount} límites excedidos`}
                </Text>
              ) : null}
            </View>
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
                    onPress={() => addCategory(budget.category)}
                  />
                </Card>
              )
            return (
              <BudgetLimitRow
                key={budget.category}
                category={budget.category}
                todayISO={todayISO}
                spent={spentByCategory[budget.category] ?? 0}
                limit={budget.monthlyLimit}
                submitted={submitted}
                register={(field) => {
                  if (!field) {
                    fields.current.delete(budget.category)
                    return
                  }
                  fields.current.set(budget.category, field)
                }}
                onChange={(value) => updateLimit(budget.category, value)}
                onRemove={() => setRemoved((prev) => [...prev, budget.category])}
              />
            )
          })}

          {withSuggestions !== rows ? (
            <Button
              title="Sugerir desde mi historial"
              variant="ghost"
              size="sm"
              onPress={() => setRows(withSuggestions)}
            />
          ) : null}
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
      </View>
    </SheetFormLayout>
  )
}
