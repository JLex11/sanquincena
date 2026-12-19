import type { ActionId, DestinationId } from '../assistantActions'
import type { ChatHandoff } from '../chat/types'

export type HandoffRecipeId =
  | 'handoff.create_debt'
  | 'handoff.create_receivable'
  | 'handoff.transfer_pockets'

export type HandoffIntent = ChatHandoff['intent']

export interface HandoffRecipeSpec {
  intent: HandoffIntent
  description: string
  formDestination: DestinationId
  confirmAction?: ActionId
}

export const HANDOFF_RECIPES: { readonly [K in HandoffRecipeId]: HandoffRecipeSpec } = {
  'handoff.create_debt': {
    intent: 'create_debt',
    description: 'Prefill del formulario de nueva deuda.',
    formDestination: 'sheet.debt_form',
  },
  'handoff.create_receivable': {
    intent: 'create_receivable',
    description: 'Prefill del formulario de cuenta por cobrar.',
    formDestination: 'sheet.receivable_form',
  },
  'handoff.transfer_pockets': {
    intent: 'transfer_pockets',
    description: 'Prefill de transferencia entre bolsillos.',
    formDestination: 'sheet.transfer_pockets',
    confirmAction: 'confirm_transfer',
  },
}

export const HANDOFF_RECIPE_ID_BY_INTENT: { readonly [K in HandoffIntent]: HandoffRecipeId } = {
  create_debt: 'handoff.create_debt',
  create_receivable: 'handoff.create_receivable',
  transfer_pockets: 'handoff.transfer_pockets',
}

export type HandoffByRecipe = {
  'handoff.create_debt': Extract<ChatHandoff, { intent: 'create_debt' }>
  'handoff.create_receivable': Extract<ChatHandoff, { intent: 'create_receivable' }>
  'handoff.transfer_pockets': Extract<ChatHandoff, { intent: 'transfer_pockets' }>
}

export type ResolvedHandoff = {
  [K in HandoffRecipeId]: { id: K; handoff: HandoffByRecipe[K] }
}[HandoffRecipeId]

export function resolveHandoff(handoff: ChatHandoff): ResolvedHandoff | undefined {
  switch (handoff.intent) {
    case 'create_debt':
      return { id: 'handoff.create_debt', handoff }
    case 'create_receivable':
      return { id: 'handoff.create_receivable', handoff }
    case 'transfer_pockets':
      return { id: 'handoff.transfer_pockets', handoff }
    default:
      return undefined
  }
}
