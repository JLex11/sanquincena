import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Button,
  Card,
  ProgressBar,
  SelectField,
  type SelectOption,
  SheetFormLayout,
} from '../../components/ui'
import {
  buildBudgetOverview,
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

export function ControlSheet() {
  const navigation = useNavigation<StackNavigationProp<PlataStackParamList, 'ControlSheet'>>()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const budgets = useBudgets()
  const { setBudgets } = useFinancialActions()
  const { patterns } = useRecurrence()
  const { colors, spacing, typography } = useTheme()

  const suggested = useMemo(() => suggestBudgets(state, todayISO), [state, todayISO])
  const [drafts, setDrafts] = useState<Budget[]>(() =>
    budgets.length > 0 ? budgets.map((budget) => ({ ...budget })) : suggested,
  )
  const [newCategory, setNewCategory] = useState('')
  const [error, setError] = useState<string | null>(null)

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
    setDrafts((prev) =>
      prev.map((budget) => (budget.category === category ? { ...budget, monthlyLimit } : budget)),
    )
  }

  const addCategory = () => {
    if (selectedNewCategory.length === 0) return
    setDrafts((prev) => [...prev, { category: selectedNewCategory, monthlyLimit: 0 }])
    setNewCategory('')
  }

  const save = () => {
    setError(null)
    const toSave = drafts.filter((budget) => budget.monthlyLimit > 0)
    if (toSave.length === 0) {
      setError('Ponle un límite a al menos un sobre.')
      return
    }
    setBudgets(toSave)
    navigation.goBack()
  }

  return (
    <SheetFormLayout
      title="Sobres y suscripciones"
      subtitle="Cuánto puedes gastar en cada categoría y qué cobros se repiten."
      onClose={() => navigation.goBack()}
      footer={
        <View layout={{ gap: spacing.sm }}>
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
            <Button
              title="Cerrar"
              variant="secondary"
              layout={{ flex: 1 }}
              onPress={() => navigation.goBack()}
            />
            <Button title="Guardar sobres" variant="primary" layout={{ flex: 1 }} onPress={save} />
          </View>
        </View>
      }
    >
      <View layout={{ gap: spacing.lg }}>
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
              color={colors.onSurface}
              fontSize={typography.titleLg.fontSize}
              lineHeight={typography.titleLg.lineHeight}
              fontWeight={typography.titleLg.fontWeight}
            >
              Sobres del mes
            </Text>
            <Button
              title="Sugerir desde mi historial"
              variant="ghost"
              size="sm"
              onPress={() => {
                setDrafts(suggestBudgets(state, todayISO))
                setError(null)
              }}
            />
          </View>

          {drafts.map((budget, index) => {
            const progress = overview.items[index]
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
                    onPress={() =>
                      setDrafts((prev) => prev.filter((item) => item.category !== budget.category))
                    }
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
                  label={`Límite de ${budget.category}`}
                  value={budget.monthlyLimit}
                  onChangeValue={(value) => updateLimit(budget.category, value)}
                />
              </Card>
            )
          })}

          {categoryOptions.length > 0 ? (
            <View layout={{ gap: spacing.sm }}>
              <SelectField
                label="Agregar otra categoría"
                options={categoryOptions}
                value={selectedNewCategory}
                onChange={setNewCategory}
              />
              <Button title="Agregar sobre" variant="secondary" size="sm" onPress={addCategory} />
            </View>
          ) : null}
        </View>

        <View layout={{ gap: spacing.sm }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight={typography.titleLg.fontWeight}
          >
            Suscripciones detectadas
          </Text>
          {subscriptions.length === 0 ? (
            <Card variant="low" padding={spacing.lg}>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                Aún no detectamos cobros recurrentes. Con más movimientos registrados aparecerán
                aquí.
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
                Detectadas desde tus movimientos. Revisa si sigues usando cada una.
              </Text>
            </Card>
          )}
        </View>

        {overview.unbudgeted.length > 0 ? (
          <View layout={{ gap: spacing.sm }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              fontWeight={typography.titleMd.fontWeight}
            >
              Sin sobre
            </Text>
            {overview.unbudgeted.map((item) => (
              <View
                key={item.category}
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing.sm,
                }}
              >
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  numberOfLines={1}
                  layout={{ flex: 1 }}
                >
                  {item.category}
                </Text>
                <Text
                  color={colors.onSurface}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight="semibold"
                  numberOfLines={1}
                >
                  {formatCOP(item.amount)}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </SheetFormLayout>
  )
}
