import type { Budget, FinancialState } from './types'

export const UNCATEGORIZED = 'Sin categoría'
export const EXPENSE_CATEGORIES = [
  'Alimentación',
  'Transporte',
  'Ocio',
  'Servicios',
  'Vivienda',
  'Salud',
  'Educación',
  'Ropa',
  'Mascotas',
  'Otros',
] as const

function key(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

const labels = new Map<string, string>(
  [...EXPENSE_CATEGORIES, UNCATEGORIZED].map((label) => [key(label), label]),
)
labels.set('comida', 'Alimentación')

export function expenseCategory(value: string | undefined | null): string {
  const label = value?.trim()
  return label ? (labels.get(key(label)) ?? label) : UNCATEGORIZED
}

export function expenseCategoryChoices(budgets: readonly Budget[], current?: string) {
  return [
    ...new Set([
      ...budgets.map((b) => expenseCategory(b.category)),
      ...EXPENSE_CATEGORIES,
      expenseCategory(current),
      UNCATEGORIZED,
    ]),
  ]
}

export function suggestedExpenseCategory(title: string): string | undefined {
  const name = key(title.trim())
  if (/^(almuerzo|desayuno|cena|cafe|comida|merienda|restaurante|mercado)\b/.test(name))
    return 'Alimentación'
  if (/^(taxi|bus|metro|transporte|pasaje|transmilenio)\b/.test(name)) return 'Transporte'
  return undefined
}

export function categorizePaidExpense(
  state: FinancialState,
  occurrenceKey: string,
  value: string,
): FinancialState {
  const snapshot = state.paidOccurrenceSnapshots?.[occurrenceKey]
  if (!state.paidOccurrenceKeys[occurrenceKey] || snapshot?.kind !== 'expense') return state
  const category = expenseCategory(value)
  if (snapshot.category === category) return state
  return {
    ...state,
    paidOccurrenceSnapshots: {
      ...state.paidOccurrenceSnapshots,
      [occurrenceKey]: { ...snapshot, category },
    },
    rules: state.rules.map((rule) =>
      rule.kind === 'expense' &&
      rule.frequency === 'once' &&
      `${rule.id}:${rule.startDateISO}` === occurrenceKey
        ? { ...rule, category }
        : rule,
    ),
  }
}
