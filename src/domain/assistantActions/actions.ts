import type {
  AnswerEvent,
  AnswerFilter,
  AnswerReceivableRow,
  QuerySpec,
  ToolReview,
  ToolTopic,
} from '../chat/query/types'

export type ActionSideEffect = 'query' | 'navigation' | 'state' | 'money'

export interface ActionParamsMap {
  apply_suggestion: Partial<QuerySpec>
  open_filter: AnswerFilter
  mark_paid: AnswerEvent
  collect_receivable: AnswerReceivableRow
  undo_receivable: string
  pay_debt: { debtId: string; dateISO: string }
  undo_debt_payment: undefined
  open_inbox: undefined
  open_receipts: undefined
  open_receipt: string
  open_debts: undefined
  open_debt_plan: undefined
  open_receivables: undefined
  open_what_if: undefined
  open_plan: undefined
  open_pockets: undefined
  open_today: undefined
  open_tool: { topic: ToolTopic; review?: ToolReview }
  open_vehicle: undefined
  open_goals: undefined
  open_handoff_form: undefined
  confirm_transfer: undefined
}

export type ActionId = keyof ActionParamsMap

export interface ActionSpec {
  description: string
  sideEffect: ActionSideEffect
}

/**
 * Stable action contracts for the assistant surface. Declaring an action here
 * never authorizes it: session handlers still validate and execute effects.
 */
export const ACTIONS: { readonly [K in ActionId]: ActionSpec } = {
  apply_suggestion: {
    description: 'Aplicar un parche de consulta sugerido por la tarjeta.',
    sideEffect: 'query',
  },
  open_filter: {
    description: 'Abrir la línea temporal con el filtro de la respuesta.',
    sideEffect: 'navigation',
  },
  mark_paid: {
    description: 'Registrar o revertir el pago de una ocurrencia desde una tarjeta.',
    sideEffect: 'money',
  },
  collect_receivable: {
    description: 'Registrar el cobro de una cuenta por cobrar.',
    sideEffect: 'money',
  },
  undo_receivable: {
    description: 'Deshacer el cobro en línea de una cuenta por cobrar.',
    sideEffect: 'money',
  },
  pay_debt: {
    description: 'Registrar la cuota de una deuda.',
    sideEffect: 'money',
  },
  undo_debt_payment: {
    description: 'Deshacer el pago de cuota en línea.',
    sideEffect: 'money',
  },
  open_inbox: {
    description: 'Abrir la bandeja de mensajes pendientes.',
    sideEffect: 'navigation',
  },
  open_receipts: {
    description: 'Abrir la pantalla de comprobantes.',
    sideEffect: 'navigation',
  },
  open_receipt: {
    description: 'Abrir la revisión de un comprobante por id.',
    sideEffect: 'navigation',
  },
  open_debts: {
    description: 'Ver deudas y tarjetas en Plan.',
    sideEffect: 'navigation',
  },
  open_debt_plan: {
    description: 'Abrir el plan de pago de deudas.',
    sideEffect: 'navigation',
  },
  open_receivables: {
    description: 'Ver cuentas por cobrar en Plan.',
    sideEffect: 'navigation',
  },
  open_what_if: {
    description: 'Abrir el simulador de escenarios.',
    sideEffect: 'navigation',
  },
  open_plan: {
    description: 'Abrir la proyección en Plan.',
    sideEffect: 'navigation',
  },
  open_pockets: {
    description: 'Ver saldos y bolsillos en Plata.',
    sideEffect: 'navigation',
  },
  open_today: {
    description: 'Abrir la pantalla Hoy.',
    sideEffect: 'navigation',
  },
  open_tool: {
    description: 'Abrir la hoja o pantalla de un tema de herramienta.',
    sideEffect: 'navigation',
  },
  open_vehicle: {
    description: 'Abrir Mi moto.',
    sideEffect: 'navigation',
  },
  open_goals: {
    description: 'Abrir Metas.',
    sideEffect: 'navigation',
  },
  open_handoff_form: {
    description: 'Abrir el formulario que completa un handoff.',
    sideEffect: 'navigation',
  },
  confirm_transfer: {
    description: 'Confirmar una transferencia entre bolsillos desde el handoff.',
    sideEffect: 'money',
  },
}

export const ACTION_IDS = Object.keys(ACTIONS) as ActionId[]

/** Presentation can request navigation or a query. Handoffs own their form and confirmation. */
export const PRESENTATION_ACTION_IDS: readonly ActionId[] = ACTION_IDS.filter((id) => {
  const { sideEffect } = ACTIONS[id]
  return id !== 'open_handoff_form' && (sideEffect === 'query' || sideEffect === 'navigation')
})
