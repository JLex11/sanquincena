import { composeCompound } from './compound'
import type { PresentationBlock, PresentationSpec } from './presentationSpec'
import { VIEW_RECIPES, type ViewRecipe } from './recipes'
import type { MetricAnswerData, ResolvedAnswerView } from './viewAnswerMap'

export interface PresentationCapabilities {
  readOnly?: boolean
  suggestions?: boolean
  filter?: boolean
}

const native = [{ type: 'specialized', source: 'answer.native' }] as const
const caption = { type: 'insight', source: 'metric.caption' } as const
export const fixedLayouts = {
  native,
  balance: [
    { type: 'financialHero', source: 'balance.selection' },
    { type: 'shareBar', source: 'balance.distribution' },
    { type: 'breakdownList', source: 'balance.pockets' },
  ],
  netWorth: [
    { type: 'metricGrid', source: 'netWorth.metrics' },
    { type: 'financialHero', source: 'netWorth.total' },
    caption,
  ],
  income: [
    { type: 'financialHero', source: 'income.monthly' },
    { type: 'shareBar', source: 'income.distribution' },
    { type: 'breakdownList', source: 'income.rows' },
    { type: 'surplus', source: 'income.surplus' },
  ],
  rates: [{ type: 'comparison', source: 'rates.rows' }, caption],
} as const satisfies Record<
  Exclude<ViewRecipe['layout'], 'metric' | 'simulation' | 'compound'>,
  readonly PresentationBlock[]
>

/** Without a turn, emit every candidate for the schema. At runtime only bind available data. */
export function metricBlocks(
  recipe: ViewRecipe,
  answer?: MetricAnswerData,
  capabilities: PresentationCapabilities = {},
): PresentationBlock[] {
  const blocks: PresentationBlock[] = [{ type: 'financialHero', source: 'metric.summary' }]
  const kind = recipe.metricDetail
  const detail = answer?.detail
  const rows = detail && 'rows' in detail && detail.kind !== 'rate_comparison' ? detail.rows : []
  if (kind === 'briefing') blocks.push({ type: 'pace', source: 'briefing.pace' })
  else if (kind && kind !== 'simulation' && (!answer || rows.length)) {
    const grid =
      (kind === 'tool' || kind === 'vehicle' || kind === 'goals') &&
      (!answer ||
        ((rows.length === 2 || rows.length === 4) &&
          rows.every((row) => !row.caption && row.label.length <= 24)))
    blocks.push({ type: grid ? 'metricGrid' : 'breakdownList', source: 'metric.rows' })
  }
  if (!answer || answer.secondary) blocks.push({ type: 'secondary', source: 'metric.secondary' })
  if (!answer || answer.footnote) blocks.push({ type: 'insight', source: 'metric.footnote' })
  const hasSuggestion =
    answer &&
    (answer.secondary ||
      answer.scope === 'all' ||
      answer.scope === 'registered' ||
      (answer.scope && answer.filter.period))
  if (
    !answer ||
    (!capabilities.readOnly && capabilities.suggestions && hasSuggestion) ||
    (capabilities.filter && (!kind || kind === 'movements'))
  ) {
    blocks.push({ type: 'actionGroup', source: 'metric.actions' })
  }
  return blocks
}

function composeBlocks(
  view: ResolvedAnswerView,
  capabilities: PresentationCapabilities,
): readonly PresentationBlock[] {
  const recipe = VIEW_RECIPES[view.id]
  const { layout } = recipe
  const { answer } = view
  if (answer.kind === 'compound') return composeCompound(answer).blocks
  if (answer.kind !== 'metric') return native
  const { detail } = answer
  switch (layout) {
    case 'compound':
      throw new Error('Una métrica no puede usar la receta compuesta.')
    case 'balance':
      return !capabilities.readOnly &&
        detail?.kind === 'balance' &&
        detail.rows.length > 1 &&
        answer.amount > 0 &&
        detail.rows.every((row) => row.amount >= 0)
        ? fixedLayouts.balance
        : metricBlocks(recipe, answer, capabilities)
    case 'simulation':
      return !capabilities.readOnly && detail?.kind === 'simulation' && detail.params
        ? native
        : metricBlocks(recipe, answer, capabilities)
    case 'metric':
      return metricBlocks(recipe, answer, capabilities)
    default:
      return fixedLayouts[layout]
  }
}

function exactObject(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  )
}

export function blockChoices(block: PresentationBlock): readonly PresentationBlock[] {
  return block.source === 'metric.rows' && block.type === 'metricGrid'
    ? [block, { type: 'breakdownList', source: 'metric.rows' }]
    : [block]
}

/** A compact composition may omit decoration and shortcuts, never financial context. */
export function isOptionalBlock(block: PresentationBlock): boolean {
  return block.type === 'shareBar' || block.type === 'actionGroup'
}

/** Only allow sources resolved for this answer and session. */
export function validatePresentation(
  value: unknown,
  recipe: PresentationSpec,
): value is PresentationSpec {
  if (
    !exactObject(value, ['version', 'view', 'blocks']) ||
    value.version !== 1 ||
    value.view !== recipe.view ||
    !Array.isArray(value.blocks) ||
    !value.blocks.length ||
    value.blocks.length > recipe.blocks.length
  )
    return false
  if (recipe.view === 'answer.compound') {
    if (value.blocks.length !== recipe.blocks.length) return false
    for (const [index, block] of value.blocks.entries()) {
      const expected = recipe.blocks[index]!
      if (
        !exactObject(block, ['type', 'source', 'inputs']) ||
        block.type !== expected.type ||
        block.source !== expected.source ||
        !Array.isArray(block.inputs) ||
        !expected.inputs ||
        block.inputs.length !== expected.inputs.length
      )
        return false
      const inputs = block.inputs
      if (!expected.inputs.every((source, i) => source === inputs[i])) return false
    }
    return true
  }
  const remaining = new Map(recipe.blocks.map((block) => [block.source, block]))
  for (const [index, block] of value.blocks.entries()) {
    if (!exactObject(block, ['type', 'source'])) return false
    const source = block.source as PresentationBlock['source']
    const expected = remaining.get(source)
    if (!expected || !blockChoices(expected).some((choice) => choice.type === block.type))
      return false
    if (source === 'balance.selection' && index !== 0) return false
    if (expected.type === 'actionGroup' && index !== value.blocks.length - 1) return false
    remaining.delete(source)
  }
  return [...remaining.values()].every(isOptionalBlock)
}

export function resolvePresentation(
  view: ResolvedAnswerView,
  capabilities: PresentationCapabilities = {},
  proposal?: unknown,
): PresentationSpec {
  const recipe: PresentationSpec = {
    version: 1,
    view: view.id,
    blocks: composeBlocks(view, capabilities),
  }
  return proposal !== undefined && validatePresentation(proposal, recipe) ? proposal : recipe
}
