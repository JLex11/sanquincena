import type { ResolvedPayCycle } from '../../payCycle'
import type { ProfileId } from '../../profiles'
import type { FinancialState, ProjectionResult } from '../../types'
import { detectForeignCurrency } from '../foreignCurrency'
import { buildBusinessAnswer, detectBusinessTopic } from './businessTool'
import { buildFinanceAnswer, detectFinanceTopic } from './financeTool'
import { buildInsightsAnswer, detectInsightsTopic } from './insightsTool'
import { buildLaborAnswer, detectLaborTopic } from './laborTool'
import { buildPlanningAnswer } from './planningTool'
import type { ChatAnswer, QuerySpec, ToolTopic } from './types'

function detectTopic(text: string, raw: string, activeProfile?: ProfileId): ToolTopic | undefined {
  if (/^(?:no |nunca |cancela |olvida |ignora )/.test(text)) return
  if (
    /^(?:quiero|necesito|me gustaria) ahorrar .+ para /.test(text) &&
    !/\b(?:bolsillo|cada|mensual|quincenal)\b/.test(text)
  )
    return 'goal_create'
  if (
    /^(?:(?:como|quiero|ayudame a|puedes|como puedo) )?(?:repartir|reparte|reparto|distribuir|distribuye|distribuyo)\b/.test(
      text,
    ) ||
    (/\b(?:repartir|reparte|reparto|distribuir|distribuye|distribuyo|dividir|divide|asignar|asigna|asigno)\b/.test(
      text,
    ) &&
      /\b(?:prima|ingreso|bono|extra|bonificacion|dinero|plata|deuda|meta)\b/.test(text))
  )
    return 'allocation'
  if (/\bmeta\b/.test(text)) {
    if (
      /\b(?:crea|crear|creame|abre|abrir|anade|agrega|establece|configura)\b.*\bmeta\b|\bnueva meta\b/.test(
        text,
      )
    )
      return 'goal_create'
    if (
      /\b(?:modifica|modificar|edita|editar|actualiza|actualizar|cambia|cambiar|renombra|renombrar|ajusta|sube|aumenta|reduce|aplaza|mueve)\b.*\bmeta\b/.test(
        text,
      )
    )
      return 'goal_edit'
    return
  }
  // Statements of past payments or receipts must stay on the registration path.
  if (
    /^(?:hoy |ayer |ya )?(?:pague|abone|recibi|compre|gaste|transferi|registre|ingrese|me (?:pagaron|consignaron|llego)|registra|anota|agrega|crea|transfiere|paga)\b/.test(
      text,
    ) &&
    !/[¿?]/.test(raw)
  )
    return
  const asking =
    /[¿?]/.test(raw) ||
    /^(?:y )?(?:como|cuando|cuant[oa]s?|cual(?:es)?|qu[eé]|tengo|hay|estoy|voy|si|por que|dime|muestra(?:me)?|ver|quiero|necesito|simul(?:a|ar|acion)|compara(?:r|cion)?|calcula(?:r|me)?|proyecta|prioriza|analiza|estima|revisa|resumen|lista|plan de pago)\b/.test(
      text,
    )
  if (
    !asking &&
    /\d|\b(?:mil|millones?|millon|pesos)\b/.test(text) &&
    !/^(?:plan de pago|compara|simula|proyeccion|valor de|calculo de|cuota de)\b/.test(text)
  )
    return
  return (
    (activeProfile === 'business' ? detectBusinessTopic(text) : undefined) ??
    detectLaborTopic(text) ??
    detectFinanceTopic(text) ??
    detectInsightsTopic(text)
  )
}

export function parseToolQuery(
  text: string,
  raw: string,
  options?: { activeProfile?: ProfileId },
): QuerySpec | undefined {
  const topic = detectTopic(text, raw, options?.activeProfile)
  return topic ? { kind: 'tool', topic, toolText: raw } : undefined
}

export function buildToolAnswer(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
  projection: ProjectionResult,
  cycle: ResolvedPayCycle,
): ChatAnswer {
  if (!spec.toolText || !spec.topic)
    return {
      kind: 'clarify',
      title: 'Falta la consulta',
      body: 'Escribe de nuevo tu pregunta.',
      suggestions: [],
    }
  if (detectForeignCurrency(spec.toolText))
    return {
      kind: 'clarify',
      title: 'Otra moneda',
      body: 'Para este cálculo, expresa los importes en pesos colombianos.',
      suggestions: [],
    }
  switch (spec.topic) {
    case 'goal_create':
    case 'goal_edit':
    case 'allocation':
      return buildPlanningAnswer(spec, state, todayISO)
    case 'subscriptions':
    case 'recurring':
    case 'closing':
    case 'floor':
      return buildInsightsAnswer(spec, state, todayISO, projection, cycle)
    case 'credit':
    case 'card':
    case 'debt_plan':
    case 'scenario':
    case 'prepayment':
      return buildFinanceAnswer(spec, state, todayISO, projection, cycle)
    case 'business_summary':
    case 'business_payroll':
      return buildBusinessAnswer(spec, state, todayISO, cycle)
    default:
      return buildLaborAnswer(spec, state, todayISO)
  }
}
