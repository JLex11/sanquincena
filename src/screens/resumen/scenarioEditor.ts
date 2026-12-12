import { addDaysISO } from '../../domain/format'
import type { SimulationPatch } from '../../domain/types'
import { MAX_SAVED_SCENARIOS } from '../../storage/scenarioRepository'
import { addMonthsISO } from './scenarioSolve'

export type Duration = 'indefinido' | '3' | '6' | '12'

export function monthlyDuration(draft: SimulationPatch, today: string): Duration {
  if (!draft.extraMonthlyEndISO) return 'indefinido'
  const start = draft.extraMonthlyStartISO ?? today
  for (const months of ['3', '6', '12'] as const) {
    if (addDaysISO(addMonthsISO(start, Number(months)), -1) === draft.extraMonthlyEndISO)
      return months
  }
  return 'indefinido'
}

// The store replaces entries with the same normalized name before enforcing the limit.
export function scenarioSaveStatus(saved: readonly { name: string }[], draftName: string) {
  const name = draftName.trim() || 'Escenario'
  if (saved.some((item) => item.name === name)) return 'replace'
  return saved.length >= MAX_SAVED_SCENARIOS ? 'full' : 'new'
}
