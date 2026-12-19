import { assistantStarters } from './assistantStarters'

export const assistantQueries = {
  vehicle: assistantStarters.vehicle.prompt,
  goals: assistantStarters.goals.prompt,
  spend: assistantStarters.spend.prompt,
  upcoming: assistantStarters.upcoming.prompt,
  expenses: assistantStarters.expenses.prompt,
  debts: assistantStarters.debts.prompt,
  receivables: assistantStarters.receivables.prompt,
} as const
