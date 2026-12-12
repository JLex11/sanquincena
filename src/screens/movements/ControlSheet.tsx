import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useRef, useState } from 'react'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import {
  Button,
  Card,
  FormChapter,
  ProgressBar,
  SelectField,
  type SelectOption,
  SheetFormLayout,
} from '../../components/ui'
import {
  buildBudgetOverview,
  DEFAULT_BUDGET_CATEGORIES,
  monthlyExpensesByCategory,
  suggestBudgets,
} from '../../domain/budgets'
import { formatCOP } from '../../domain/format'
import { recurrenceCadenceLabel } from '../../domain/recurrence/cadence'
import type { Budget } from '../../domain/types'
import type { PlataStackParamList, StackNavigationProp } from '../../navigation/types'
import {
  useBudgets,
  useFinancialActions,
  useFinancialState,
  useTodayISO,
} from '../../state/financialSelectors'
import { useRecurrence } from '../../state/RecurrenceStore'
import { useTheme } from '../../theme/tokens'
import { useDraftDismiss } from '../useDraftDismiss'
import { mergeBudgetSuggestions } from './budgetSuggestions'

export function ControlSheet() {
  const navigation = useNavigation<StackNavigationProp<PlataStackParamList, 'ControlSheet'>>()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const budgets = useBudgets()
  const { setBudgets } = useFinancialActions()
  const { patterns } = useRecurrence()
  const { colors, spacing, typography } = useTheme()

  const suggested = useMemo(() => suggestBudgets(state, todayISO), [state, todayISO])
  const history = suggested.filter((item) => item.monthlyLimit > 0)
  const [rows, setRows] = useState<Budget[]>(() =>
    budgets.length > 0 ? budgets.map((budget) => ({ ...budget })) : history,
  )
  const initial = useRef(rows)
  const [removed, setRemoved] = useState<string[]>([])
  const drafts = useMemo(
    () => rows.filter((row) => !removed.includes(row.category)),
    [rows, removed],
  )
  const dirty =
    drafts.length !== initial.current.length ||
    drafts.some(
      (item, index) =>
        item.category !== initial.current[index]?.category ||
        item.monthlyLimit !== initial.current[index]?.monthlyLimit,
    )
  const { close, prompt } = useDraftDismiss(navigation, dirty)
  const fields = useRef(new Map<string, MoneyInputHandle>())
  const pendingFocus = useRef<string | null>(null)
  const [newCategory, setNewCategory] = useState('')
  const [submitted, setSubmitted] = useState(false)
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
      patterns.filter(
        (pattern) =>
          pattern.kind === 'expense' &&
          (pattern.cadence === 'monthly' || pattern.cadence === 'semiannual'),
      ),
    [patterns],
  )
  const monthlySubscriptions = subscriptions.reduce(
    (sum, pattern) => sum + (pattern.cadence === 'monthly' ? pattern.amount : pattern.amount / 6),
    0,
  )

  const availableCategories = useMemo(() => {
    const used = new Set(drafts.map((budget) => budget.category))
    const all = new Set([
      ...Object.keys(spentByCategory),
      ...suggested.map((budget) => budget.category),
      ...DEFAULT_BUDGET_CATEGORIES,
    ])
    return [...all].filter((category) => !used.has(category))
  }, [drafts, spentByCategory, suggested])
  const selectedNewCategory = availableCategories.includes(newCategory)
    ? newCategory
    : (availableCategories[0] ?? '')
  const categoryOptions: ReadonlyArray<SelectOption<string>> = availableCategories.map(
    (category) => ({ value: category, label: category }),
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
    if (!drafts.length) return
    saving.current = true
    setBudgets(drafts)
    navigation.goBack()
  }

  return (
    <SheetFormLayout
      title="Sobres y suscripciones"
      subtitle={
        overview.totalLimit > 0
          ? `Este mes · ${formatCOP(overview.totalSpent)} de ${formatCOP(overview.totalLimit)} · ${Math.round(100 * ratio)}%`
          : 'Define cuánto quieres gastar al mes por categoría.'
      }
      onClose={close}
      fitToContent={false}
      footerPlacement="fixed"
      footer={
        prompt ?? (
          <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
            <Button title="Cerrar" variant="secondary" onPress={close} />
            <Button title="Guardar sobres" variant="primary" layout={{ flex: 1 }} onPress={save} />
          </View>
        )
      }
    >
      <View layout={{ gap: spacing.lg }}>
        <View layout={{ gap: spacing.sm }}>
          {overview.totalLimit > 0 ? (
            <ProgressBar value={ratio} tone={ratio > 1 ? 'error' : 'primary'} />
          ) : null}
          {submitted && (!drafts.length || missing.length > 0) ? (
            <Text {...typography.bodySm} color={colors.error}>
              {!drafts.length
                ? 'Agrega al menos un sobre.'
                : `Falta definir el límite de ${missing.map((item) => item.category).join(', ')}.`}
            </Text>
          ) : null}
          <FormChapter title="Sobres del mes" />
          {withSuggestions !== rows ? (
            <Button
              title="Sugerir desde mi historial"
              variant="ghost"
              size="sm"
              onPress={() => setRows(withSuggestions)}
            />
          ) : history.length === 0 ? (
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              Con más historial de gastos podremos sugerirte límites.
            </Text>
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
                <ProgressBar
                  value={limit > 0 ? Math.min(1, spent / limit) : spent > 0 ? 1 : 0}
                  tone={over ? 'error' : 'primary'}
                />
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
              Puedes tener hasta 20 sobres.
            </Text>
          ) : categoryOptions.length > 0 ? (
            <View layout={{ gap: spacing.sm }}>
              <SelectField
                label={drafts.length ? 'Agregar otra categoría' : 'Categoría'}
                options={categoryOptions}
                value={selectedNewCategory}
                onChange={setNewCategory}
              />
              <Button
                title="Agregar sobre"
                variant="secondary"
                onPress={() => addCategory(selectedNewCategory)}
              />
            </View>
          ) : null}
        </View>

        <View layout={{ gap: spacing.sm }}>
          <FormChapter title="Suscripciones detectadas" />
          {subscriptions.length === 0 ? (
            <Card variant="low" padding={spacing.lg}>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                Aquí verás los cobros que se repiten.
              </Text>
            </Card>
          ) : (
            <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                {`${subscriptions.length} cobro${subscriptions.length === 1 ? '' : 's'} recurrente${subscriptions.length === 1 ? '' : 's'} · ${formatCOP(monthlySubscriptions)} al mes`}
              </Text>
              {subscriptions.map((pattern) => {
                const monthly = pattern.cadence === 'monthly' ? pattern.amount : pattern.amount / 6
                return (
                  <View key={pattern.key} layout={{ gap: spacing.xxs }}>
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
                        {pattern.title}
                      </Text>
                      <Text
                        color={colors.onSurface}
                        fontSize={typography.bodySm.fontSize}
                        lineHeight={typography.bodySm.lineHeight}
                        fontWeight="semibold"
                        numberOfLines={1}
                      >
                        {`${formatCOP(monthly)}/mes`}
                      </Text>
                    </View>
                    <Text
                      color={colors.onSurfaceVariant}
                      fontSize={typography.labelSm.fontSize}
                      lineHeight={typography.labelSm.lineHeight}
                      numberOfLines={1}
                    >
                      {`${recurrenceCadenceLabel(pattern.cadence)} · ${formatCOP(pattern.amount)} · ${formatCOP(monthly * 12)} al año`}
                    </Text>
                  </View>
                )
              })}
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelSm.fontSize}
                lineHeight={typography.labelSm.lineHeight}
              >
                Revisa si aún usas estas suscripciones.
              </Text>
            </Card>
          )}
        </View>

        {overview.unbudgeted.length > 0 ? (
          <View layout={{ gap: spacing.sm }}>
            <FormChapter title="Sin sobre" />
            {overview.unbudgeted.map((item) => (
              <Button
                key={item.category}
                variant="tonal"
                title={`+ ${item.category} · ${formatCOP(item.amount)}`}
                accessibilityLabel={`Agregar sobre de ${item.category}, gastado ${formatCOP(item.amount)}`}
                disabled={full}
                onPress={() => addCategory(item.category)}
              />
            ))}
          </View>
        ) : null}
      </View>
    </SheetFormLayout>
  )
}
