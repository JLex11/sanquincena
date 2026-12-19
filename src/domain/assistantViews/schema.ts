import { ACTIONS, PRESENTATION_ACTION_IDS } from '../assistantActions/actions'
import { QUERY_SOURCES } from './compoundTypes'
import { blockChoices, fixedLayouts, isOptionalBlock, metricBlocks } from './presentation'
import {
  COMPOUND_BLOCKS,
  DATA_SOURCES,
  type PresentationBlock,
  type PresentationSpec,
} from './presentationSpec'
import { VIEW_IDS, VIEW_RECIPES } from './recipes'
import type { ViewId } from './viewAnswerMap'

function blockArray(
  blocks: readonly PresentationBlock[],
  required = blocks.filter((b) => !isOptionalBlock(b)),
) {
  const choices = blocks.flatMap(blockChoices)
  const action = blocks.find((b) => b.type === 'actionGroup')
  return {
    type: 'array',
    minItems: required.length,
    maxItems: blocks.length,
    items: { enum: choices },
    uniqueItems: true,
    ...(blocks.some((b) => b.source === 'balance.selection')
      ? { prefixItems: [{ const: blocks[0] }] }
      : {}),
    allOf: [
      ...required.map((block) => ({ contains: { enum: blockChoices(block) } })),
      // Grid and list are alternatives for the same data, even in the generic schema.
      ...blocks
        .filter((b) => blockChoices(b).length > 1)
        .map((b) => ({
          contains: { enum: blockChoices(b) },
          minContains: 0,
          maxContains: 1,
        })),
      ...(action
        ? Array.from({ length: blocks.length - 1 }, (_, index) => ({
            not: {
              minItems: index + 2,
              prefixItems: [...Array(index).fill(true), { const: action }],
            },
          }))
        : []),
    ],
  }
}

function compoundBlocks() {
  const sources = COMPOUND_BLOCKS.map((block) => block.source)
  // Each adjacent pair must advance in catalog order. This allows omissions,
  // but never repeats a source, even when the two inputs arrays differ.
  const pairs = sources
    .slice(0, -1)
    .map((source, index) => [
      { properties: { source: { const: source } } },
      { properties: { source: { enum: sources.slice(index + 1) } } },
    ])
  return {
    type: 'array',
    minItems: 1,
    maxItems: sources.length,
    items: {
      type: 'object',
      additionalProperties: false,
      required: ['type', 'source', 'inputs'],
      properties: {
        type: { type: 'string' },
        source: { type: 'string' },
        inputs: {
          type: 'array',
          minItems: 1,
          maxItems: QUERY_SOURCES.length,
          uniqueItems: true,
          items: { enum: QUERY_SOURCES },
        },
      },
      oneOf: COMPOUND_BLOCKS.map(({ type, source }) => ({
        properties: { type: { const: type }, source: { const: source } },
      })),
    },
    allOf: pairs.map((_, index) => ({
      anyOf: [
        { maxItems: index + 1 },
        ...pairs.map((pair) => ({ prefixItems: [...Array(index).fill(true), ...pair] })),
      ],
    })),
  }
}

function possibleBlocks(id: ViewId) {
  const { layout } = VIEW_RECIPES[id]
  if (layout === 'compound') return compoundBlocks()
  if (layout !== 'metric' && layout !== 'balance' && layout !== 'simulation') {
    return blockArray(fixedLayouts[layout])
  }
  const blocks = metricBlocks(VIEW_RECIPES[id])
  const standard = blockArray(
    blocks,
    blocks.filter((b) => b.type === 'financialHero' || b.type === 'pace'),
  )
  return layout === 'metric'
    ? standard
    : {
        oneOf: [
          standard,
          blockArray(layout === 'balance' ? fixedLayouts.balance : fixedLayouts.native),
        ],
      }
}

/** Without an answer the schema describes all layouts. A resolved recipe narrows it to the turn. */
export function presentationSchema(recipe?: PresentationSpec) {
  const ids = recipe ? [recipe.view] : VIEW_IDS
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'SanQuincena PresentationSpec v1',
    type: 'object',
    additionalProperties: false,
    required: ['version', 'view', 'blocks'],
    properties: { version: { const: 1 }, view: { enum: ids }, blocks: { type: 'array' } },
    oneOf: ids.map((id) => ({
      description: VIEW_RECIPES[id].description,
      properties: {
        view: { const: id },
        blocks: !recipe
          ? possibleBlocks(id)
          : id === 'answer.compound'
            ? { const: recipe.blocks }
            : blockArray(recipe.blocks),
      },
    })),
    'x-sources': recipe
      ? Object.fromEntries(recipe.blocks.map((b) => [b.source, DATA_SOURCES[b.source]]))
      : DATA_SOURCES,
    ...(!recipe
      ? {
          'x-session-actions': Object.fromEntries(
            PRESENTATION_ACTION_IDS.map((id) => [id, ACTIONS[id]]),
          ),
        }
      : {}),
  }
}
