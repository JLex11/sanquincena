/**
 * Catálogo de consultas de inicio del asistente. Cada entrada tiene un id
 * estable independiente de la navegación y un prompt que el parser reconoce.
 */
export interface AssistantStarter {
  id: string
  prompt: string
}

export const assistantStarters = {
  vehicle: {
    id: 'starter.vehicle',
    prompt: '¿Cuánto aparto para mi moto?',
  },
  goals: {
    id: 'starter.goals',
    prompt: '¿Cómo alcanzar mis metas antes?',
  },
  spend: {
    id: 'starter.spend',
    prompt: '¿Cuánto puedo gastar ahora?',
  },
  upcoming: {
    id: 'starter.upcoming',
    prompt: '¿Qué pagos tengo pendientes?',
  },
  expenses: {
    id: 'starter.expenses',
    prompt: '¿Cuánto gasté este mes?',
  },
  debts: {
    id: 'starter.debts',
    prompt: '¿Cuánto debo?',
  },
  receivables: {
    id: 'starter.receivables',
    prompt: '¿Cuánto me deben?',
  },
} as const satisfies Record<string, AssistantStarter>

export type AssistantStarterKey = keyof typeof assistantStarters
