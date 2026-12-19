import { expect, test } from 'bun:test'
import { QUERY_SOURCES } from '../compoundTypes'
import { COMPOUND_BLOCKS, type PresentationSpec } from '../presentationSpec'
import { presentationSchema } from '../schema'

test('only compound layouts accept input references and pair them with known blocks', () => {
  const schema = presentationSchema()
  for (const {
    properties: { view, blocks },
  } of schema.oneOf) {
    if (view.const !== 'answer.compound') {
      expect(JSON.stringify(blocks)).not.toContain('"inputs"')
      expect(JSON.stringify(blocks)).not.toContain('compound.')
      continue
    }
    if (!('items' in blocks && 'oneOf' in blocks.items))
      throw new Error('Missing compound block schema')
    expect(blocks.minItems).toBe(1)
    expect(blocks.maxItems).toBe(COMPOUND_BLOCKS.length)
    expect(blocks.items.required).toEqual(['type', 'source', 'inputs'])
    expect(blocks.items.additionalProperties).toBe(false)
    expect(blocks.items.properties.inputs).toEqual({
      type: 'array',
      minItems: 1,
      maxItems: QUERY_SOURCES.length,
      uniqueItems: true,
      items: { enum: QUERY_SOURCES },
    })
    expect(
      blocks.items.oneOf.map(({ properties }) => ({
        type: properties.type.const,
        source: properties.source.const,
      })),
    ).toEqual([...COMPOUND_BLOCKS])
  }
})

test('a compound turn fixes the exact blocks and their ordered answer references', () => {
  const recipe: PresentationSpec = {
    version: 1,
    view: 'answer.compound',
    blocks: [
      { ...COMPOUND_BLOCKS[0], inputs: ['query.2'] },
      { ...COMPOUND_BLOCKS[2], inputs: ['query.2', 'query.1'] },
    ],
  }
  const scoped = presentationSchema(recipe)
  expect(scoped.properties.view.enum).toEqual(['answer.compound'])
  expect(scoped.oneOf[0]?.properties.blocks).toEqual({ const: recipe.blocks })
  expect(Object.keys(scoped['x-sources'])).toEqual(['compound.hero', 'compound.comparison'])
})
