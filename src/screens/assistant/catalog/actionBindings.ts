import type { ActionId, ActionParamsMap } from '../../../domain/assistantActions'
import type { AssistantNavigationAdapter } from './navigationAdapter'

/** Optional runtime handlers keyed by the formal action catalog. */
export type AssistantActionBindings = {
  readonly [K in ActionId]?: (params: ActionParamsMap[K]) => void
}

/** Resolution point for one action invocation; returns undefined when unbound. */
export function bindAssistantAction<K extends ActionId>(
  bindings: AssistantActionBindings,
  action: K,
  params: ActionParamsMap[K],
): (() => void) | undefined {
  const handler = bindings[action]
  if (handler === undefined) return undefined
  return () => handler(params)
}

/** Resolves a parametrized action handler for UI callbacks that pass their own params. */
export function assistantActionHandler<K extends ActionId>(
  bindings: AssistantActionBindings,
  action: K,
): ((params: ActionParamsMap[K]) => void) | undefined {
  const handler = bindings[action]
  if (handler === undefined) return undefined
  return (params) => handler(params)
}

/**
 * Navigation actions implemented by the UI adapter. Query and money actions
 * stay bound per turn by the real session handlers; declaring them here never
 * authorizes effects.
 */
export function createAssistantNavigationBindings(
  navigator: AssistantNavigationAdapter,
): AssistantActionBindings {
  return {
    open_filter: (filter) => navigator.go('timeline.filter', filter),
    open_inbox: () => navigator.go('inbox.sheet', undefined),
    open_receipts: () => navigator.go('receipts.comprobantes', undefined),
    open_receipt: (itemId) => navigator.go('receipt.review', itemId),
    open_debts: () => navigator.go('plan.debts', undefined),
    open_debt_plan: () => navigator.go('plan.debt_plan', undefined),
    open_receivables: () => navigator.go('plan.debts', undefined),
    open_what_if: () => navigator.go('plan.what_if', undefined),
    open_plan: () => navigator.go('plan.home', undefined),
    open_pockets: () => navigator.go('plata.movements', undefined),
    open_today: () => navigator.go('hoy.home', undefined),
    open_tool: ({ topic, review }) => navigator.openTool(topic, review),
    open_vehicle: () => navigator.go('plan.moto', undefined),
    open_goals: () => navigator.go('plan.goals', undefined),
  }
}
