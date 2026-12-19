import {
  ACTION_IDS,
  ACTIONS,
  type ActionId,
  type ActionParamsMap,
} from '../../../domain/assistantActions'
import { hasPayableDebtBalance } from '../../../domain/assistantViews'
import type { ChatAnswer, QueryKind, QuerySpec, ToolReview } from '../../../domain/chat/query/types'
import type { AnswerHandlers } from '../components/answer/types'
import {
  type AssistantActionBindings,
  assistantActionHandler,
  bindAssistantAction,
} from './actionBindings'
import { findToolTopic } from './toolTopics'

/** Session-owned invalidation keys for answers backed by derived snapshots. */
export type SessionInvalidationKey = 'triage'

const NO_INVALIDATIONS: readonly SessionInvalidationKey[] = []
const TRIAGE_INVALIDATIONS: readonly SessionInvalidationKey[] = ['triage']

/** Closed query-kind table: new kind must declare its session dependencies. */
const QUERY_INVALIDATION_KEYS: {
  readonly [K in QueryKind]: readonly SessionInvalidationKey[]
} = {
  compound: NO_INVALIDATIONS,
  tool: NO_INVALIDATIONS,
  movements: NO_INVALIDATIONS,
  breakdown: NO_INVALIDATIONS,
  trend: NO_INVALIDATIONS,
  events: NO_INVALIDATIONS,
  yields: NO_INVALIDATIONS,
  balance: NO_INVALIDATIONS,
  safe_to_spend: NO_INVALIDATIONS,
  projection: NO_INVALIDATIONS,
  upcoming: NO_INVALIDATIONS,
  debts: NO_INVALIDATIONS,
  receivables: NO_INVALIDATIONS,
  briefing: NO_INVALIDATIONS,
  what_if: NO_INVALIDATIONS,
  goals: NO_INVALIDATIONS,
  vehicle: NO_INVALIDATIONS,
  payroll: NO_INVALIDATIONS,
  budgets: NO_INVALIDATIONS,
  inbox: TRIAGE_INVALIDATIONS,
  receipts: TRIAGE_INVALIDATIONS,
  affordability: NO_INVALIDATIONS,
  net_worth: NO_INVALIDATIONS,
  rate_comparison: NO_INVALIDATIONS,
  income_split: NO_INVALIDATIONS,
}

export function queryInvalidationKeys(query: QuerySpec): readonly SessionInvalidationKey[] {
  if (query.kind === 'compound' && query.queries?.some(queryDependsOnTriage)) {
    return TRIAGE_INVALIDATIONS
  }
  return QUERY_INVALIDATION_KEYS[query.kind] ?? NO_INVALIDATIONS
}

export function queryDependsOnTriage(query: QuerySpec): boolean {
  return queryInvalidationKeys(query).includes('triage')
}

/** Query kinds whose cards do not offer the timeline detail shortcut. */
export function canOpenAnswerFilter(query?: Pick<QuerySpec, 'kind'>): boolean {
  if (!query) return true
  return (
    query.kind !== 'compound' &&
    query.kind !== 'goals' &&
    query.kind !== 'vehicle' &&
    query.kind !== 'tool'
  )
}

export interface AnswerCardState {
  inlinePaidKeys?: AnswerHandlers['inlinePaidKeys']
  inlineCollections?: AnswerHandlers['inlineCollections']
  inlineDebtPayment?: AnswerHandlers['inlineDebtPayment']
}

interface AnswerLifecycle {
  query?: Pick<QuerySpec, 'kind'>
  readOnly?: boolean
  historical?: boolean
  stale?: boolean
  preview?: boolean
}

function allowsAction(id: ActionId, context: AnswerLifecycle): boolean {
  if (context.historical) return false
  if (id === 'open_filter') return canOpenAnswerFilter(context.query)
  if (context.readOnly) return false
  if (context.preview) return id === 'apply_suggestion'
  if (context.stale) {
    if (id === 'open_tool') return false
    const effect = ACTIONS[id].sideEffect
    if (effect === 'money' || effect === 'state') {
      return id === 'undo_debt_payment' || id === 'undo_receivable'
    }
  }
  return true
}

function sessionBindings(
  bindings: AssistantActionBindings,
  context: AnswerLifecycle,
): AssistantActionBindings {
  if (
    !context.historical &&
    !context.readOnly &&
    !context.preview &&
    !context.stale &&
    canOpenAnswerFilter(context.query)
  )
    return bindings
  return Object.fromEntries(
    ACTION_IDS.filter((id) => bindings[id] !== undefined && allowsAction(id, context)).map((id) => [
      id,
      bindings[id],
    ]),
  )
}

/**
 * Central lifecycle gate for answer-card handlers. Actions come from the
 * catalog bindings; read-only archived turns keep only the timeline shortcut
 * and inline state stays with the session.
 */
export function answerCardHandlers(
  bindings: AssistantActionBindings,
  state: AnswerCardState,
  options: AnswerLifecycle,
): AnswerHandlers {
  if (options.query?.kind === 'compound') return {}
  const actions = sessionBindings(bindings, options)
  const onOpenFilter = assistantActionHandler(actions, 'open_filter')
  if (options.readOnly || options.historical) {
    return onOpenFilter !== undefined ? { onOpenFilter } : {}
  }
  const onSuggestion = assistantActionHandler(actions, 'apply_suggestion')
  const onMarkPaid = assistantActionHandler(actions, 'mark_paid')
  // The session toggles payment and undo through one binding. A stale card may
  // only reverse a receipt attached to this turn, never start another payment.
  const undoEvent =
    options.stale && !options.preview && state.inlinePaidKeys
      ? assistantActionHandler(bindings, 'mark_paid')
      : undefined
  const onCollectReceivable = assistantActionHandler(actions, 'collect_receivable')
  const onUndoReceivable = assistantActionHandler(actions, 'undo_receivable')
  const onPayDebt = assistantActionHandler(actions, 'pay_debt')
  const onUndoDebtPayment = assistantActionHandler(actions, 'undo_debt_payment')
  const onOpenInbox = assistantActionHandler(actions, 'open_inbox')
  const onOpenReceipts = assistantActionHandler(actions, 'open_receipts')
  const onOpenReceipt = assistantActionHandler(actions, 'open_receipt')
  return {
    ...(onSuggestion !== undefined ? { onSuggestion } : {}),
    ...(onOpenFilter !== undefined ? { onOpenFilter } : {}),
    ...(onMarkPaid !== undefined ? { onMarkPaid } : {}),
    ...(undoEvent
      ? {
          onUndoEventPaid: (event) => {
            if (event.recordStatus === 'paid' && state.inlinePaidKeys?.[event.key]) undoEvent(event)
          },
        }
      : {}),
    ...(state.inlinePaidKeys !== undefined ? { inlinePaidKeys: state.inlinePaidKeys } : {}),
    ...(onCollectReceivable !== undefined ? { onCollectReceivable } : {}),
    ...(state.inlineCollections !== undefined
      ? { inlineCollections: state.inlineCollections }
      : {}),
    ...(onUndoReceivable !== undefined ? { onUndoReceivable } : {}),
    ...(onPayDebt !== undefined
      ? { onPayDebt: (debtId: string, dateISO: string) => onPayDebt({ debtId, dateISO }) }
      : {}),
    ...(state.inlineDebtPayment !== undefined
      ? { inlineDebtPayment: state.inlineDebtPayment }
      : {}),
    ...(onUndoDebtPayment !== undefined
      ? { onUndoDebtPayment: () => onUndoDebtPayment(undefined) }
      : {}),
    ...(onOpenInbox !== undefined ? { onOpenInbox: () => onOpenInbox(undefined) } : {}),
    ...(onOpenReceipts !== undefined ? { onOpenReceipts: () => onOpenReceipts(undefined) } : {}),
    ...(onOpenReceipt !== undefined ? { onOpenReceipt } : {}),
  }
}

export type AnswerLinkActionId =
  | 'open_tool'
  | 'open_vehicle'
  | 'open_goals'
  | 'open_debts'
  | 'open_debt_plan'
  | 'open_receivables'
  | 'open_what_if'
  | 'open_plan'
  | 'open_pockets'
  | 'open_today'

export interface AnswerLinkSpec {
  action: AnswerLinkActionId
  title: string
  accessibilityLabel?: string
  layout?: 'start'
  onPress: () => void
}

export type AnswerLinkNode =
  | { kind: 'button'; key: string; link: AnswerLinkSpec }
  | { kind: 'row'; key: string; links: readonly AnswerLinkSpec[] }

export interface AnswerLinkContext extends AnswerLifecycle {
  answer: ChatAnswer
  query: QuerySpec
  actions: AssistantActionBindings
}

function linkFor<K extends AnswerLinkActionId>(
  actions: AssistantActionBindings,
  action: K,
  params: ActionParamsMap[K],
  title: string,
  options: { accessibilityLabel?: string; layout?: 'start' } = {},
): AnswerLinkSpec | undefined {
  const onPress = bindAssistantAction(actions, action, params)
  if (onPress === undefined) return undefined
  return {
    action,
    title,
    onPress,
    ...(options.accessibilityLabel !== undefined
      ? { accessibilityLabel: options.accessibilityLabel }
      : {}),
    ...(options.layout !== undefined ? { layout: options.layout } : {}),
  }
}

function defined<T>(values: readonly (T | undefined)[]): T[] {
  return values.filter((value): value is T => value !== undefined)
}

function toolLink(context: AnswerLinkContext): AnswerLinkSpec | undefined {
  const { answer, query, actions } = context
  const topic = query.topic
  if (topic === undefined) return undefined
  const review: ToolReview | undefined =
    answer.kind === 'metric' || answer.kind === 'clarify' ? answer.review : undefined
  const title =
    review?.kind === 'goal'
      ? review.goalId
        ? 'Revisar cambios'
        : 'Revisar nueva meta'
      : review?.kind === 'allocation'
        ? 'Revisar reparto'
        : findToolTopic(topic)?.title
  if (title === undefined) return undefined
  return linkFor(actions, 'open_tool', { topic, review }, title)
}

function singleNode(key: string, link: AnswerLinkSpec | undefined): AnswerLinkNode[] {
  return link === undefined ? [] : [{ kind: 'button', key, link }]
}

/**
 * Ordered post-card links for an answer turn. Ownership lives with the UI:
 * labels, accessibility, grouping and the lifecycle gate (read-only,
 * historical, stale tool action, topic, and present handlers).
 */
export function answerLinkNodes(context: AnswerLinkContext): AnswerLinkNode[] {
  const { answer, query } = context
  if (query.kind === 'compound') return []
  const actions = sessionBindings(context.actions, context)

  const nodes: AnswerLinkNode[] = []
  const topic = query.topic

  nodes.push(...singleNode('tool', toolLink({ ...context, actions })))

  if (query.kind === 'vehicle') {
    nodes.push(...singleNode('savings', linkFor(actions, 'open_vehicle', undefined, 'Ver Mi moto')))
  } else if (query.kind === 'goals') {
    nodes.push(...singleNode('savings', linkFor(actions, 'open_goals', undefined, 'Ver metas')))
  }

  if (!topic && answer.kind === 'debts') {
    const links = defined([
      linkFor(actions, 'open_debts', undefined, 'Ver deudas', {
        accessibilityLabel: 'Ver deudas y tarjetas',
      }),
      hasPayableDebtBalance(answer)
        ? linkFor(actions, 'open_debt_plan', undefined, 'Abrir plan de pago', {
            accessibilityLabel: 'Abrir plan de pago de deudas',
          })
        : undefined,
    ])
    if (links.length > 0) nodes.push({ kind: 'row', key: 'debts', links })
  }

  if (!topic && answer.kind === 'receivables') {
    nodes.push(
      ...singleNode(
        'receivables',
        linkFor(actions, 'open_receivables', undefined, 'Ver por cobrar', {
          accessibilityLabel: 'Ver cuentas por cobrar',
          layout: 'start',
        }),
      ),
    )
  }

  if (!topic && answer.kind === 'projection') {
    const links = defined([
      linkFor(actions, 'open_what_if', undefined, 'Simular un cambio', {
        accessibilityLabel: 'Simular un cambio en el saldo proyectado',
      }),
      linkFor(actions, 'open_plan', undefined, 'Ver en Plan', {
        accessibilityLabel: 'Ver proyección en Plan',
      }),
    ])
    if (links.length > 0) nodes.push({ kind: 'row', key: 'projection', links })
  }

  if (!topic && answer.kind === 'metric' && answer.detail?.kind === 'balance') {
    nodes.push(
      ...singleNode(
        'balance',
        linkFor(actions, 'open_pockets', undefined, 'Ver bolsillos', {
          accessibilityLabel: 'Ver saldos y bolsillos en Plata',
          layout: 'start',
        }),
      ),
    )
  }

  if (!topic && answer.kind === 'metric' && answer.detail?.kind === 'available') {
    nodes.push(
      ...singleNode(
        'available',
        linkFor(actions, 'open_today', undefined, 'Ir a Hoy', {
          accessibilityLabel: 'Ver disponible en Hoy',
          layout: 'start',
        }),
      ),
    )
  }

  if (!topic && answer.kind === 'metric' && answer.detail?.kind === 'briefing') {
    nodes.push(
      ...singleNode(
        'briefing',
        linkFor(actions, 'open_today', undefined, 'Ir a Hoy', {
          accessibilityLabel: 'Ver resumen del período en Hoy',
          layout: 'start',
        }),
      ),
    )
  }

  if (!topic && answer.kind === 'metric' && answer.detail?.kind === 'simulation') {
    nodes.push(
      ...singleNode(
        'simulation',
        linkFor(actions, 'open_what_if', undefined, 'Abrir simulador', {
          accessibilityLabel: 'Abrir simulador de escenarios',
          layout: 'start',
        }),
      ),
    )
  }

  return nodes
}
