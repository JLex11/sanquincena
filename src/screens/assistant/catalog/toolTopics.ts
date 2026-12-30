import type { ToolTopic } from '../../../domain/chat/query/types'

/** Destinations reachable from a tool topic without a review payload. */
export type ToolTopicDestination =
  | 'plan.debts'
  | 'plan.debt_plan'
  | 'plan.what_if'
  | 'plan.credit_simulator'
  | 'plan.floor'
  | 'plan.goals'
  | 'plan.business_payroll'
  | 'plata.movements'
  | 'plata.subscriptions'
  | 'hoy.home'
  | 'tool.allocation_form'
  | 'tool.net_salary'
  | 'tool.overtime'
  | 'tool.settlement'
  | 'tool.vacation'
  | 'tool.benefits'

export interface ToolTopicSpec {
  /** Button title for the tool action of this topic. */
  title: string
  destination: ToolTopicDestination
}

/**
 * Presentation catalog for the 18 tool topics. Labels keep the existing
 * Spanish copy; destinations point to logical navigation targets where the
 * UI adapter maps them to NitroUI routes.
 */
export const TOOL_TOPICS: { readonly [K in ToolTopic]: ToolTopicSpec } = {
  overtime: { title: 'Calcular horas extra', destination: 'tool.overtime' },
  net_salary: { title: 'Ver salario neto', destination: 'tool.net_salary' },
  settlement: { title: 'Calcular liquidación', destination: 'tool.settlement' },
  vacation: { title: 'Ver vacaciones', destination: 'tool.vacation' },
  severance: { title: 'Ver prestaciones', destination: 'tool.benefits' },
  severance_interest: { title: 'Ver prestaciones', destination: 'tool.benefits' },
  goal_create: { title: 'Ver metas', destination: 'plan.goals' },
  goal_edit: { title: 'Ver metas', destination: 'plan.goals' },
  allocation: { title: 'Repartir ingreso', destination: 'tool.allocation_form' },
  card: { title: 'Ver deudas y tarjetas', destination: 'plan.debts' },
  prepayment: { title: 'Ver deudas', destination: 'plan.debts' },
  debt_plan: { title: 'Ver plan de pago', destination: 'plan.debt_plan' },
  credit: { title: 'Simular crédito', destination: 'plan.credit_simulator' },
  scenario: { title: 'Abrir simulador', destination: 'plan.what_if' },
  closing: { title: 'Ir a Hoy', destination: 'hoy.home' },
  floor: { title: 'Revisar colchón', destination: 'plan.floor' },
  subscriptions: { title: 'Ver suscripciones', destination: 'plata.subscriptions' },
  recurring: { title: 'Ver ingresos y gastos', destination: 'plata.movements' },
  business_summary: { title: 'Ir a Hoy', destination: 'hoy.home' },
  business_payroll: { title: 'Ver nómina y equipo', destination: 'plan.business_payroll' },
}

/** Runtime lookup for persisted or future topics outside the closed union. */
export function findToolTopic(topic: string): ToolTopicSpec | undefined {
  if (!Object.hasOwn(TOOL_TOPICS, topic)) return undefined
  return TOOL_TOPICS[topic as ToolTopic]
}
