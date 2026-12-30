import { parsePaymentDayInput, paymentDaysFromInput } from '../../domain/frequency'
import type { CompleteOnboardingInput, OnboardingFixedItem } from '../../state/financialSelectors'

export type Frequency = 'semimonthly' | 'monthly' | 'variable'
export type Payday = '15/30' | '1/15' | '15' | '30' | 'custom'

export interface Income {
  frequency: Frequency
  payday: Payday
  first: string
  second: string
  salary: number
}

export interface PaymentDraft {
  title: string
  amount: number
  day: string
}

export const suggestions = ['Arriendo', 'Servicios', 'Celular', 'Internet']
export const businessSuggestions = ['Arriendo local', 'Servicios', 'Internet', 'Nómina']

export function paymentFromDraft(
  draft: PaymentDraft,
  isBusiness = false,
): OnboardingFixedItem | undefined {
  const title = draft.title.trim()
  const dayOfMonth = parsePaymentDayInput(draft.day)
  if (!title || !dayOfMonth || !Number.isSafeInteger(draft.amount) || draft.amount <= 0) return
  const category = isBusiness
    ? title === 'Arriendo local'
      ? 'Arriendo local'
      : title === 'Nómina'
        ? 'Nómina'
        : businessSuggestions.includes(title)
          ? 'Servicios'
          : ''
    : title === 'Arriendo'
      ? 'Vivienda'
      : suggestions.includes(title)
        ? 'Servicios'
        : ''
  return { title, dayOfMonth, amount: draft.amount, category }
}

export function setupInput(
  openingBalance: number | undefined,
  income: Income,
  fixed: OnboardingFixedItem[],
): { value: CompleteOnboardingInput } | { field: 'balance' | 'days'; message: string } {
  if (openingBalance === undefined || !Number.isSafeInteger(openingBalance) || openingBalance < 0)
    return { field: 'balance', message: 'Escribe tu saldo, incluso si es $0.' }
  if (income.frequency === 'variable') return { value: { openingBalance, fixed } }
  const monthly = income.frequency === 'monthly'
  const [first, second] =
    income.payday === 'custom' ? [income.first, income.second] : income.payday.split('/')
  const days = paymentDaysFromInput(first ?? '', monthly ? '' : (second ?? ''))
  if (days.length !== (monthly ? 1 : 2))
    return {
      field: 'days',
      message: monthly ? 'Elige un día entre 1 y 31.' : 'Elige dos días distintos entre 1 y 31.',
    }
  return {
    value: {
      openingBalance,
      fixed,
      payCycleDays: days,
      ...(income.salary > 0 ? { salary: { amount: income.salary, days } } : {}),
    },
  }
}
