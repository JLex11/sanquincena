import type { SingleChatAnswer } from '../chat/query/types'
import {
  type CompoundModel,
  type CompoundValue,
  QUERY_SOURCES,
  type QuerySource,
} from './compoundTypes'
import { COMPOUND_BLOCKS, type PresentationBlock } from './presentationSpec'
import { queryFacts } from './queryFacts'
import type { ViewAnswerMap } from './viewAnswerMap'

type CompoundAnswer = ViewAnswerMap['answer.compound']
type CompoundSource = (typeof COMPOUND_BLOCKS)[number]['source']
type Composition = { model: CompoundModel; blocks: readonly PresentationBlock[] }

function role(answer: SingleChatAnswer) {
  return answer.kind === 'metric' ? (answer.detail?.kind ?? 'metric') : answer.kind
}

/** Only full paid totals of the same ledger window establish net cash flow. */
function cashFlow(answer: CompoundAnswer, indices: number[]): CompoundValue | undefined {
  if (indices.length !== 2) return
  const [left, right] = indices.map((index) => {
    const query = answer.queries?.[index]
    const result = answer.answers[index]
    if (
      query?.kind !== 'movements' ||
      (query.scope && query.scope !== 'paid') ||
      query.measure ||
      query.category ||
      query.pocketId ||
      result?.kind !== 'metric' ||
      result.scope !== 'paid' ||
      result.footnote ||
      result.filter.category ||
      result.filter.pocketId ||
      !result.filter.period
    )
      return undefined
    return result
  })
  if (
    !left ||
    !right ||
    !left.filter.kind ||
    !right.filter.kind ||
    left.filter.kind === right.filter.kind ||
    left.filter.period?.startISO !== right.filter.period?.startISO ||
    left.filter.period?.endISO !== right.filter.period?.endISO
  )
    return
  const amount =
    left.filter.kind === 'income' ? left.amount - right.amount : right.amount - left.amount
  return {
    label: 'Ingresos menos gastos',
    amount,
    tone: amount < 0 ? 'negative' : 'positive',
    caption: left.overline,
  }
}

function plan(answer: CompoundAnswer): Composition {
  const items = answer.answers.map((result, index) => ({
    index,
    result,
    role: role(result),
    facts: queryFacts(result),
    movement: answer.queries?.[index]?.kind === 'movements' || role(result) === 'movements',
  }))
  const model: CompoundModel = {
    title: answer.title,
    metrics: [],
    comparison: [],
    rows: [],
    notes: [],
    details: [],
  }
  const inputs = new Map<CompoundSource, Set<QuerySource>>()
  function bind(source: CompoundSource, ...indices: number[]) {
    const refs = inputs.get(source) ?? new Set<QuerySource>()
    for (const index of indices) refs.add(QUERY_SOURCES[index]!)
    inputs.set(source, refs)
  }
  const available = items.find((item) => item.role === 'available')
  const balance = items.find((item) => item.role === 'balance')
  const debt = items.find((item) => item.role === 'debts')
  const receivable = items.find((item) => item.role === 'receivables')
  const values = items.filter((item) => item.facts.primary)
  const movements = values.filter((item) => item.movement && !answer.queries?.[item.index]?.measure)
  const pair = debt && receivable ? [debt, receivable] : []
  const comparison = movements.length >= 2 ? movements : pair
  const comparable = comparison.every(
    (item) => item.facts.primary && item.facts.primary.amount >= 0,
  )
    ? comparison
    : []
  const net = cashFlow(
    answer,
    movements.map((it) => it.index),
  )
  const hero =
    available ??
    items.find((item) => item.role === 'net_worth') ??
    (values.length === 1 ? values[0] : !net && comparison.length ? balance : undefined)
  if (hero?.facts.primary) {
    model.hero = hero.facts.primary
    bind('compound.hero', hero.index)
  } else if (net) {
    model.hero = net
    bind('compound.hero', ...movements.map((item) => item.index))
  }
  if (available && balance && items.length === 2) model.title = 'Saldo y disponible'
  else if (available && items.length === 2 && items.some((item) => item.role === 'events'))
    model.title = 'Disponible y movimientos'
  else if (
    items.length === 2 &&
    items.some((item) => item.role === 'net_worth') &&
    items.some((item) => item.role === 'income_split')
  )
    model.title = 'Patrimonio e ingresos'
  else if (pair.length === items.length) model.title = 'Deudas y cuentas por cobrar'
  else if (movements.length === items.length)
    model.title = net ? 'Ingresos y gastos' : 'Movimientos'
  else if (available && items.length === 2 && items.some((item) => item.role === 'briefing'))
    model.title = 'Gastos y disponible'

  for (const item of values) {
    if (item === hero) continue
    const value = item.facts.primary!
    if (comparable.includes(item)) {
      const income = item.result.kind === 'metric' && item.result.filter.kind === 'income'
      model.comparison.push({
        ...value,
        ...(income ? { tone: 'positive' as const } : {}),
        ...(model.hero === net && net ? { caption: undefined } : {}),
      })
      bind('compound.comparison', item.index)
    } else {
      model.metrics.push(value)
      bind('compound.metrics', item.index)
    }
  }
  // The allowance complements available funds, never an unrelated income or debt.
  const oneAvailable = items.filter((item) => item.role === 'available').length === 1
  if (available?.facts.secondary && oneAvailable) {
    model.metrics.push(available.facts.secondary)
    bind('compound.metrics', available.index)
  }
  for (const { index, role: kind, facts, result } of items) {
    if (facts.note) {
      if (!model.notes.some((n) => n.label === facts.note?.label && n.text === facts.note.text))
        model.notes.push(facts.note)
      bind('compound.notes', index)
    }
    if (facts.hasDetail && !(kind === 'available' && oneAvailable)) {
      const repeated = items.some(
        (other) => other.index !== index && other.facts.label === facts.label,
      )
      const uniqueTitle = items.every(
        (other) => other.index === index || other.result.title !== result.title,
      )
      const label = !repeated
        ? facts.label
        : uniqueTitle
          ? result.title.toLowerCase()
          : `${facts.label} (${index + 1})`
      model.details.push({ index, label })
      bind('compound.details', index)
    }
    if (available) {
      if (kind !== 'available' || !oneAvailable) continue
      for (const row of facts.rows) {
        if (
          row.label === 'Saldo actual' &&
          balance?.facts.primary?.amount === row.amount &&
          available.result.kind === 'metric' &&
          balance.result.kind === 'metric' &&
          available.result.filter.pocketId === balance.result.filter.pocketId
        )
          continue
        model.rows.push(row)
        bind('compound.rows', index)
      }
    } else if (kind === 'receivables' && pair.length && facts.rows[0]) {
      const first = facts.rows[0]
      model.rows.push({ ...first, label: `Por cobrar · ${first.label}` })
      bind('compound.rows', index)
    } else if (kind === 'events' && facts.rows.length) {
      model.rows.push(...facts.rows.slice(0, 2))
      bind('compound.rows', index)
    } else if (facts.secondary) {
      const repeat = items.some(
        (other) => other.index !== index && other.facts.secondary?.label === facts.secondary?.label,
      )
      const label = repeat
        ? `${facts.primary?.label ?? facts.label} · ${facts.secondary.label}`
        : facts.secondary.label
      model.rows.push({ ...facts.secondary, label })
      bind('compound.rows', index)
    }
  }
  const blocks: PresentationBlock[] = []
  for (const block of COMPOUND_BLOCKS) {
    const refs = inputs.get(block.source)
    if (refs) blocks.push({ ...block, inputs: [...refs] })
  }
  return { model, blocks }
}

// Preview, validation and native rendering consume the same frozen answer.
const compositions = new WeakMap<CompoundAnswer, Composition>()
export function composeCompound(answer: CompoundAnswer): Composition {
  const cached = compositions.get(answer)
  if (cached) return cached
  const composition = plan(answer)
  compositions.set(answer, composition)
  return composition
}
