import { addDaysISO } from './format'
import {
  isPocketNameTaken,
  MAX_POCKET_NAME_LENGTH,
  nextPocketId,
  OPERATING_POCKET_ID,
  pocketBalance,
  validatePocketName,
} from './pockets'
import { createPocketTransfer } from './pocketTransfer'
import type { FinancialState, Goal, PocketId, TimelineEvent } from './types'
import { isProgrammedExpense, vehicleDues, vehicleSavingsItems } from './vehicleSavings'

type ActionResult = { ok: true; state: FinancialState } | { ok: false; error: string }
type GenerateId = (prefix: string) => string

/** A finished one-off keeps the link so undo can restore the same pocket. */
export function syncVehicleGoals(state: FinancialState, todayISO: string): FinancialState {
  if (!state.goals?.some((goal) => goal.vehicleRuleId && goal.status !== 'archived')) return state
  const vehicle = state.vehicles?.find((value) => !value.archived)
  let changed = false
  const goals = state.goals.map((goal): Goal => {
    if (!goal.vehicleRuleId || goal.status === 'archived') return goal
    const rule = state.rules.find(
      (value) =>
        value.id === goal.vehicleRuleId &&
        value.active &&
        value.vehicleId === vehicle?.id &&
        isProgrammedExpense(value),
    )
    const available = state.pockets.some(
      (p) => p.id === goal.pocketId && !p.archived && !p.system && p.id !== OPERATING_POCKET_ID,
    )
    const conflict = state.goals?.some(
      (other) =>
        other.id !== goal.id &&
        other.status === 'active' &&
        (other.pocketId === goal.pocketId || other.vehicleRuleId === goal.vehicleRuleId),
    )
    if (!available || conflict || !vehicle || !rule) {
      changed = true
      return { ...goal, status: 'archived', archivedAtISO: todayISO }
    }
    const item = vehicleDues({ ...state, vehicle, todayISO }, rule)[0]
    if (!item) {
      if (goal.status === 'done') return goal
      changed = true
      return { ...goal, status: 'done' }
    }
    const targetDateISO = addDaysISO(item.dueDateISO, -(rule.savingsLeadDays ?? 1))
    if (
      goal.status === 'active' &&
      goal.targetAmount === item.amount &&
      goal.targetDateISO === targetDateISO
    )
      return goal
    changed = true
    return { ...goal, status: 'active', targetAmount: item.amount, targetDateISO }
  })
  return changed ? { ...state, goals } : state
}

export function configureVehicleGoals(
  state: FinancialState,
  vehicleId: string,
  selections: { ruleId: string; goalId?: string; savingsLeadDays?: number }[],
  todayISO: string,
  generateId: GenerateId,
): ActionResult {
  const items = new Map(vehicleSavingsItems(state, todayISO).map((item) => [item.ruleId, item]))
  const pockets = [...state.pockets]
  const goals = [...(state.goals ?? [])]
  const rules = [...state.rules]
  if (!selections.length || new Set(selections.map((s) => s.ruleId)).size !== selections.length)
    return { ok: false, error: 'Elige al menos un gasto, sin repetirlo.' }
  for (const { ruleId, goalId, savingsLeadDays } of selections) {
    const index = rules.findIndex((r) => r.id === ruleId && r.vehicleId === vehicleId)
    const rule = rules[index]
    const item = items.get(ruleId)
    if (
      !rule ||
      !item ||
      goals.some((g) => g.status === 'active' && g.vehicleRuleId === ruleId && g.id !== goalId)
    )
      return { ok: false, error: 'Este gasto ya tiene una meta o dejó de estar disponible.' }
    const lead = savingsLeadDays ?? rule.savingsLeadDays ?? 1
    if (!Number.isInteger(lead) || lead < 1 || lead > 365)
      return { ok: false, error: 'Elige entre 1 y 365 días de anticipación.' }
    rules[index] = { ...rule, savingsLeadDays: lead }
    const target = {
      vehicleRuleId: ruleId,
      targetAmount: item.amount,
      targetDateISO: addDaysISO(item.dueDateISO, -lead),
    }
    if (goalId !== undefined) {
      const goalIndex = goals.findIndex((g) => g.id === goalId)
      const goal = goals[goalIndex]
      if (
        goal?.status !== 'active' ||
        (goal.vehicleRuleId && goal.vehicleRuleId !== ruleId) ||
        !pockets.some(
          (p) => p.id === goal.pocketId && !p.system && !p.archived && p.id !== OPERATING_POCKET_ID,
        ) ||
        goals.some((g) => g.id !== goalId && g.status === 'active' && g.pocketId === goal.pocketId)
      )
        return { ok: false, error: 'Elige una meta disponible con un bolsillo exclusivo.' }
      goals[goalIndex] = { ...goal, ...target }
    } else {
      const title = `Moto · ${item.title}`
      const base = `Meta: ${title}`
      let name = base.slice(0, MAX_POCKET_NAME_LENGTH).trim()
      for (let n = 2; isPocketNameTaken(pockets, name); n++) {
        const suffix = ` ${n}`
        name = base.slice(0, MAX_POCKET_NAME_LENGTH - suffix.length).trim() + suffix
      }
      const error = validatePocketName(name)
      if (error) return { ok: false, error }
      const pocketId = nextPocketId(pockets)
      pockets.push({ id: pocketId, name, balance: 0, rateEA: 0, createdAtISO: todayISO })
      goals.push({
        ...target,
        id: generateId('goal'),
        pocketId,
        title,
        status: 'active',
        createdAtISO: todayISO,
      })
    }
  }
  return { ok: true, state: { ...state, initialized: true, pockets, goals, rules } }
}

export function contributeToVehicleGoals(
  state: FinancialState,
  items: { goalId: string; amount: number }[],
  todayISO: string,
  generateId: GenerateId,
): ActionResult {
  if (!items.length || new Set(items.map((item) => item.goalId)).size !== items.length)
    return { ok: false, error: 'Elige las metas que quieres financiar, sin repetirlas.' }
  let next = state
  for (const { goalId, amount } of items) {
    const goal = state.goals?.find(
      (g) => g.id === goalId && g.status === 'active' && g.vehicleRuleId,
    )
    if (!goal || !Number.isSafeInteger(amount) || amount <= 0)
      return { ok: false, error: 'Revisa la meta y el monto del aporte.' }
    const result = createPocketTransfer(
      next,
      { from: OPERATING_POCKET_ID, to: goal.pocketId, amount, note: `Meta: ${goal.title}` },
      generateId('tr'),
      todayISO,
    )
    if (!result.ok) return result
    next = result.state
  }
  return { ok: true, state: next }
}

export interface VehiclePaymentChoice {
  pocketId: PocketId
  topUp: number
}

export function vehiclePaymentSource(
  state: FinancialState,
  key: string,
  amount: number,
  useOperating = false,
) {
  const goal = state.goals?.find(
    (g) => g.status === 'active' && g.vehicleRuleId === key.slice(0, -11),
  )
  if (!goal) return undefined
  const frozen = state.paidOccurrenceSnapshots?.[key]?.pocketId
  const pocketId = frozen ?? (useOperating ? OPERATING_POCKET_ID : goal.pocketId)
  const topUp =
    pocketId === goal.pocketId ? Math.max(0, Math.ceil(amount - pocketBalance(state, pocketId))) : 0
  return { pocketId, topUp, locked: frozen !== undefined }
}

/** A top-up and its payment are committed together, only after explicit confirmation. */
export function prepareVehiclePayment(
  state: FinancialState,
  event: TimelineEvent,
  amount: number,
  choice: VehiclePaymentChoice | undefined,
  todayISO: string,
  generateId: GenerateId,
): { ok: true; state: FinancialState; event: TimelineEvent } | { ok: false; error: string } {
  const source = vehiclePaymentSource(
    state,
    event.key,
    amount,
    choice?.pocketId === OPERATING_POCKET_ID,
  )
  if (choice && (!source || source.pocketId !== choice.pocketId || source.topUp !== choice.topUp))
    return { ok: false, error: 'El saldo o la meta cambiaron. Revisa el pago.' }
  if (!source || (!choice && source.topUp > 0)) return { ok: true, state, event }
  let next = state
  if (source.topUp > 0) {
    const result = createPocketTransfer(
      state,
      {
        from: OPERATING_POCKET_ID,
        to: source.pocketId,
        amount: source.topUp,
        note: `Completar ahorro · ${event.title}`,
      },
      generateId('tr'),
      todayISO,
    )
    if (!result.ok) return result
    next = result.state
  }
  return { ok: true, state: next, event: { ...event, pocketId: source.pocketId } }
}
