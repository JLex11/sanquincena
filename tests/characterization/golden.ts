import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const GOLDENS_DIR = join(import.meta.dir, 'goldens')

export function readGolden(file: string): unknown {
  const raw = readFileSync(join(GOLDENS_DIR, file), 'utf8')
  return JSON.parse(raw) as unknown
}

/**
 * Recursively sorts object keys. Arrays keep their order (timeline events,
 * points, rows), which is the part of the contract that matters. Object key
 * insertion order is not observable behaviour, and some storage paths rebuild
 * the same state with a different key order.
 */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(source).sort()) {
      if (source[key] !== undefined) out[key] = sortKeys(source[key])
    }
    return out
  }
  return value
}

function stableJson(value: unknown): string {
  return JSON.stringify(sortKeys(value))
}

/** Compares canonical outputs and reports the first differing offset. */
export function assertMatchesGolden(actual: unknown, golden: unknown, label: string): void {
  const actualText = stableJson(actual)
  const expectedText = stableJson(golden)
  if (actualText === expectedText) return
  const limit = Math.min(actualText.length, expectedText.length)
  let index = 0
  while (index < limit && actualText.charCodeAt(index) === expectedText.charCodeAt(index)) {
    index += 1
  }
  const start = Math.max(0, index - 140)
  const context = (value: string) => value.slice(start, index + 220)
  throw new Error(
    label +
      ': golden mismatch at offset ' +
      index +
      '.\n' +
      'expected: ...' +
      context(expectedText) +
      '...\n' +
      'actual:   ...' +
      context(actualText) +
      '...',
  )
}
