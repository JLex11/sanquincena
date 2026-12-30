import type { AnswerFilter, ToolReview } from '../chat/query/types'
import type {
  DebtHandoffPrefill,
  ReceivableHandoffPrefill,
  TransferHandoffPrefill,
} from '../chat/types'

export interface DestinationParamsMap {
  'timeline.filter': AnswerFilter
  'inbox.sheet': undefined
  'receipts.comprobantes': undefined
  'receipt.review': string
  'plan.debts': undefined
  'plan.debt_plan': undefined
  'plan.what_if': undefined
  'plan.home': undefined
  'plan.credit_simulator': undefined
  'plan.floor': undefined
  'plan.moto': undefined
  'plan.goals': undefined
  'plan.business_payroll': undefined
  'plata.movements': undefined
  'plata.control': undefined
  'plata.subscriptions': undefined
  'hoy.home': undefined
  'tool.goal_form': Extract<ToolReview, { kind: 'goal' }>
  'tool.allocation_form': Extract<ToolReview, { kind: 'allocation' }> | undefined
  'tool.net_salary': undefined
  'tool.overtime': undefined
  'tool.settlement': undefined
  'tool.vacation': undefined
  'tool.benefits': undefined
  'sheet.debt_form': { prefill?: DebtHandoffPrefill }
  'sheet.receivable_form': { prefill?: ReceivableHandoffPrefill }
  'sheet.transfer_pockets': { prefill: TransferHandoffPrefill }
}

export type DestinationId = keyof DestinationParamsMap

export interface DestinationSpec {
  description: string
  kind: 'filter' | 'sheet' | 'tabRoute' | 'rootScreen'
}

/** Logical navigation destinations. The UI adapter maps them to NitroUI routes. */
export const DESTINATIONS: { readonly [K in DestinationId]: DestinationSpec } = {
  'timeline.filter': {
    description: 'Línea temporal con filtro de respuesta.',
    kind: 'filter',
  },
  'inbox.sheet': { description: 'Hoja de bandeja de mensajes.', kind: 'sheet' },
  'receipts.comprobantes': {
    description: 'Pantalla de comprobantes.',
    kind: 'rootScreen',
  },
  'receipt.review': {
    description: 'Hoja de revisión de un comprobante.',
    kind: 'sheet',
  },
  'plan.debts': { description: 'Deudas y tarjetas en Plan.', kind: 'tabRoute' },
  'plan.debt_plan': { description: 'Plan de pago de deudas.', kind: 'tabRoute' },
  'plan.what_if': { description: 'Simulador de escenarios.', kind: 'tabRoute' },
  'plan.home': { description: 'Inicio de Plan.', kind: 'tabRoute' },
  'plan.credit_simulator': {
    description: 'Simulador de crédito.',
    kind: 'tabRoute',
  },
  'plan.floor': { description: 'Edición del piso de liquidez.', kind: 'tabRoute' },
  'plan.moto': { description: 'Mi moto.', kind: 'tabRoute' },
  'plan.goals': { description: 'Metas.', kind: 'tabRoute' },
  'plan.business_payroll': { description: 'Nómina y equipo en Plan.', kind: 'tabRoute' },
  'plata.movements': {
    description: 'Movimientos y bolsillos en Plata.',
    kind: 'tabRoute',
  },
  'plata.control': { description: 'Control en Plata.', kind: 'tabRoute' },
  'plata.subscriptions': { description: 'Calendario de suscripciones en Plata.', kind: 'tabRoute' },
  'hoy.home': { description: 'Inicio de Hoy.', kind: 'tabRoute' },
  'tool.goal_form': {
    description: 'Formulario de meta con revisión.',
    kind: 'sheet',
  },
  'tool.allocation_form': {
    description: 'Hoja de reparto de prima.',
    kind: 'sheet',
  },
  'tool.net_salary': { description: 'Hoja de salario neto.', kind: 'sheet' },
  'tool.overtime': { description: 'Hoja de horas extra.', kind: 'sheet' },
  'tool.settlement': { description: 'Hoja de liquidación.', kind: 'sheet' },
  'tool.vacation': { description: 'Hoja de vacaciones.', kind: 'sheet' },
  'tool.benefits': {
    description: 'Pantalla de prestaciones.',
    kind: 'rootScreen',
  },
  'sheet.debt_form': { description: 'Formulario de deuda.', kind: 'sheet' },
  'sheet.receivable_form': {
    description: 'Formulario de cuenta por cobrar.',
    kind: 'sheet',
  },
  'sheet.transfer_pockets': {
    description: 'Formulario de transferencia entre bolsillos.',
    kind: 'sheet',
  },
}

export const DESTINATION_IDS = Object.keys(DESTINATIONS) as DestinationId[]
