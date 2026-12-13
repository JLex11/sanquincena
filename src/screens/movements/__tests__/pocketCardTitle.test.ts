import { expect, test } from 'bun:test'
import { createDefaultPockets } from '../../../domain/pockets'
import { pocketCardTitle } from '../pocketCardTitle'

const pockets = createDefaultPockets('2026-12-13')

test('shortens only the original titles and keeps the full pocket names', () => {
  expect(pockets.map((pocket) => pocketCardTitle(pocket, pockets))).toEqual([
    'Operativa',
    'Remunerado',
  ])
  expect(pockets.map((pocket) => pocket.name)).toEqual(['Cuenta operativa', 'Bolsillo remunerado'])
})

test('preserves renamed pockets and personal pockets with default-looking names', () => {
  for (const pocket of pockets) {
    const renamed = { ...pocket, name: 'Vacaciones de fin de año' }
    const custom = { ...pocket, id: 'personal' }
    expect(pocketCardTitle(renamed, [renamed])).toBe(renamed.name)
    expect(pocketCardTitle(custom, [custom])).toBe(custom.name)
  }
})

test('keeps the full title when shortening would hide the difference between accounts', () => {
  const defaults = createDefaultPockets('2026-12-13')
  const custom = { ...defaults[1]!, id: 'personal', name: 'remunerado' }
  const visible = [...defaults, custom]
  expect(visible.map((pocket) => pocketCardTitle(pocket, visible))).toEqual([
    'Operativa',
    'Bolsillo remunerado',
    'remunerado',
  ])
})
