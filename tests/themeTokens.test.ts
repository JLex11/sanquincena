import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const TOKENS_SOURCE = readFileSync(resolve(import.meta.dir, '../src/theme/tokens.ts'), 'utf8')
const BADGE_SOURCE = readFileSync(
  resolve(import.meta.dir, '../src/components/ui/Badge.tsx'),
  'utf8',
)

describe('profile-aware theme palettes', () => {
  test('personal keeps emerald primary and matching positive tokens', () => {
    expect(TOKENS_SOURCE).toContain("primary: '#006950'")
    expect(TOKENS_SOURCE).toContain("positive: '#006950'")
    expect(TOKENS_SOURCE).toContain("primary: '#19C37D'")
    expect(TOKENS_SOURCE).toContain("positive: '#19C37D'")
  })

  test('business defines terracotta palettes and distinct warning containers', () => {
    expect(TOKENS_SOURCE).toContain('export const businessLightPalette: ThemePalette = {')
    expect(TOKENS_SOURCE).toContain("primary: '#B84A14'")
    expect(TOKENS_SOURCE).toContain("primaryContainer: '#FDEEE6'")
    expect(TOKENS_SOURCE).toContain("warningContainer: '#FEF9C3'")

    expect(TOKENS_SOURCE).toContain('export const businessDarkPalette: ThemePalette = {')
    expect(TOKENS_SOURCE).toContain("primary: '#F5945C'")
    expect(TOKENS_SOURCE).toContain("primaryContainer: '#3A2216'")
    expect(TOKENS_SOURCE).toContain("warningContainer: '#36300E'")
  })

  test('theme cache and Badge style cache stay isolated per profile and background', () => {
    expect(TOKENS_SOURCE).toContain('${profile}:${scheme}:${fontScale}:${reducedMotion ?')
    expect(TOKENS_SOURCE).toContain('export function ThemeProfileProvider(')
    expect(BADGE_SOURCE).toContain("case 'positive':")
    expect(BADGE_SOURCE).toContain('const key = `${scheme}:${tone}:${background}`')
  })
})
