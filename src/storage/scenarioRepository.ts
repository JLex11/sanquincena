import { todayISODate } from '../domain/format'
import type {
  SavedScenario,
  ScenarioLibrary,
  ScenarioNewDebt,
  ScenarioRuleAdjustment,
  SimulationPatch,
} from '../domain/types'
import type { SyncKeyValueStore } from './kv'

export const SCENARIOS_KEY = 'sanquincena:scenarios'
export const MAX_SAVED_SCENARIOS = 3

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finite(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function optionalFinite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function isISODate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function optionalISODate(value: unknown): string | undefined {
  return isISODate(value) ? value : undefined
}

function optionalText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

function normalizeRuleAdjustments(
  raw: unknown,
): Record<string, ScenarioRuleAdjustment> | undefined {
  if (!isRecord(raw)) return undefined
  const result: Record<string, ScenarioRuleAdjustment> = {}
  for (const [ruleId, value] of Object.entries(raw)) {
    if (!isRecord(value)) continue
    const adjustment: ScenarioRuleAdjustment = {}
    if (typeof value.active === 'boolean') adjustment.active = value.active
    if (optionalFinite(value.amount) !== undefined) adjustment.amount = finite(value.amount)
    const endDateISO = optionalISODate(value.endDateISO)
    if (endDateISO !== undefined) adjustment.endDateISO = endDateISO
    if (Object.keys(adjustment).length > 0) result[ruleId] = adjustment
  }
  return Object.keys(result).length > 0 ? result : undefined
}

function normalizeNewDebt(raw: unknown): ScenarioNewDebt | undefined {
  if (!isRecord(raw)) return undefined
  const startDateISO = optionalISODate(raw.startDateISO)
  const principal = optionalFinite(raw.principal)
  const termMonths = optionalFinite(raw.termMonths)
  if (startDateISO === undefined || principal === undefined || termMonths === undefined) {
    return undefined
  }
  if (principal <= 0 || termMonths <= 0) return undefined
  return {
    name: optionalText(raw.name) ?? 'Compra financiada',
    principal,
    annualRateEA: Math.max(0, finite(raw.annualRateEA)),
    termMonths: Math.max(1, Math.round(termMonths)),
    startDateISO,
  }
}

function normalizePatch(raw: unknown): SimulationPatch | null {
  if (!isRecord(raw)) return null
  const patch: SimulationPatch = {
    enabled: true,
    extraMonthlyIncome: finite(raw.extraMonthlyIncome),
    extraMonthlyExpense: finite(raw.extraMonthlyExpense),
    oneTimeDeltaToday: finite(raw.oneTimeDeltaToday),
    extraDebtMonthlyPayment: finite(raw.extraDebtMonthlyPayment),
  }
  const rate = optionalFinite(raw.remuneratedRateOverrideEA)
  if (rate !== undefined && rate >= 0) patch.remuneratedRateOverrideEA = rate
  const oneTimeDateISO = optionalISODate(raw.oneTimeDeltaDateISO)
  if (oneTimeDateISO !== undefined) patch.oneTimeDeltaDateISO = oneTimeDateISO
  const monthlyStartISO = optionalISODate(raw.extraMonthlyStartISO)
  if (monthlyStartISO !== undefined) patch.extraMonthlyStartISO = monthlyStartISO
  const monthlyEndISO = optionalISODate(raw.extraMonthlyEndISO)
  if (monthlyEndISO !== undefined) patch.extraMonthlyEndISO = monthlyEndISO
  const oneTimeDebt = optionalFinite(raw.extraDebtOneTimePayment)
  if (oneTimeDebt !== undefined && oneTimeDebt > 0) {
    patch.extraDebtOneTimePayment = oneTimeDebt
  }
  const targetId = optionalText(raw.extraDebtTargetId)
  if (targetId !== undefined) patch.extraDebtTargetId = targetId
  const ruleAdjustments = normalizeRuleAdjustments(raw.ruleAdjustments)
  if (ruleAdjustments !== undefined) patch.ruleAdjustments = ruleAdjustments
  const newDebt = normalizeNewDebt(raw.newDebt)
  if (newDebt !== undefined) patch.newDebt = newDebt
  if (isRecord(raw.incomeDelay)) {
    const ruleId = optionalText(raw.incomeDelay.ruleId)
    const originalDateISO = optionalISODate(raw.incomeDelay.originalDateISO)
    const delayDays = optionalFinite(raw.incomeDelay.delayDays)
    if (ruleId !== undefined && originalDateISO !== undefined && delayDays !== undefined) {
      patch.incomeDelay = { ruleId, originalDateISO, delayDays: Math.trunc(delayDays) }
    }
  }
  return patch
}

function normalizeSaved(raw: unknown): SavedScenario | null {
  if (!isRecord(raw)) return null
  const id = optionalText(raw.id)
  const name = optionalText(raw.name)
  const patch = normalizePatch(raw.patch)
  if (id === undefined || name === undefined || patch === null) return null
  return {
    id,
    name,
    patch,
    createdAtISO: optionalISODate(raw.createdAtISO) ?? todayISODate(),
    updatedAtISO: optionalISODate(raw.updatedAtISO) ?? todayISODate(),
  }
}

export function loadScenarioLibrary(store: SyncKeyValueStore): ScenarioLibrary {
  const empty: ScenarioLibrary = { version: 1, active: null, saved: [] }
  const raw = store.getString(SCENARIOS_KEY)
  if (raw === undefined) return empty
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return empty
    const active = normalizePatch(parsed.active)
    const activeName = optionalText(parsed.activeName)
    const savedRaw = Array.isArray(parsed.saved) ? parsed.saved : []
    const saved = savedRaw
      .map(normalizeSaved)
      .filter((item): item is SavedScenario => item !== null)
      .slice(0, MAX_SAVED_SCENARIOS)
    return {
      version: 1,
      active,
      ...(activeName !== undefined ? { activeName } : {}),
      saved,
    }
  } catch {
    return empty
  }
}

export function saveScenarioLibrary(store: SyncKeyValueStore, library: ScenarioLibrary): void {
  const payload: ScenarioLibrary = {
    version: 1,
    active: library.active,
    ...(library.activeName !== undefined ? { activeName: library.activeName } : {}),
    saved: library.saved.slice(0, MAX_SAVED_SCENARIOS),
  }
  store.set(SCENARIOS_KEY, JSON.stringify(payload))
}

export function clearScenarioLibrary(store: SyncKeyValueStore): void {
  store.remove(SCENARIOS_KEY)
}
