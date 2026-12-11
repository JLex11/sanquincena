import { describe, expect, test } from 'bun:test'
import {
  DEBT_CARD_PRESETS,
  debtCardPresetForIndex,
  isDebtCardPreset,
  resolveDebtCardPreset,
  resolveDebtCardPresetId,
} from '../debtCardPresets'

function hexToRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16)
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff]
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const scaled = channel / 255
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

function contrastRatio(a: string, b: string): number {
  const [lighter, darker] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x)
  return (lighter! + 0.05) / (darker! + 0.05)
}

describe('debtCardPresets', () => {
  test('six unique dark presets with Spanish labels', () => {
    expect(DEBT_CARD_PRESETS).toHaveLength(6)
    expect(new Set(DEBT_CARD_PRESETS.map((preset) => preset.id)).size).toBe(6)
    for (const preset of DEBT_CARD_PRESETS) {
      expect(preset.label.length).toBeGreaterThan(0)
      expect(preset.onColor).toBe('#FFFFFF')
    }
  })

  test('every gradient stop keeps white text at WCAG AA contrast', () => {
    for (const preset of DEBT_CARD_PRESETS) {
      expect(contrastRatio(preset.base, '#FFFFFF')).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(preset.deep, '#FFFFFF')).toBeGreaterThanOrEqual(4.5)
    }
  })

  test('isDebtCardPreset only accepts known ids', () => {
    expect(isDebtCardPreset('violeta')).toBe(true)
    expect(isDebtCardPreset('teal')).toBe(true)
    expect(isDebtCardPreset('salvia')).toBe(false)
    expect(isDebtCardPreset(undefined)).toBe(false)
    expect(isDebtCardPreset(3)).toBe(false)
  })

  test('by-index resolution rotates and wraps, including negatives', () => {
    expect(debtCardPresetForIndex(0).id).toBe(DEBT_CARD_PRESETS[0]!.id)
    expect(debtCardPresetForIndex(5).id).toBe(DEBT_CARD_PRESETS[5]!.id)
    expect(debtCardPresetForIndex(6).id).toBe(DEBT_CARD_PRESETS[0]!.id)
    expect(debtCardPresetForIndex(-1).id).toBe(DEBT_CARD_PRESETS[5]!.id)
  })

  test('persisted preset wins; legacy debts fall back to index, then default', () => {
    expect(resolveDebtCardPresetId({ colorPreset: 'pino' }, 3)).toBe('pino')
    expect(resolveDebtCardPresetId({}, 2)).toBe(DEBT_CARD_PRESETS[2]!.id)
    expect(resolveDebtCardPresetId({})).toBe('violeta')
    expect(
      resolveDebtCardPresetId({ colorPreset: 'inexistente' as never }, 4),
    ).toBe(DEBT_CARD_PRESETS[4]!.id)
    expect(resolveDebtCardPreset({ colorPreset: 'grafito' }).id).toBe('grafito')
  })
})
