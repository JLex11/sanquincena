import type { Debt, DebtColorPreset } from './types'

/**
 * Visual presets for the wallet-style debt card. The user only picks a
 * preset id; the card background (gradient + contour lines) is derived
 * from it in the UI layer. All presets are dark/saturated so white text
 * stays legible in both light and dark app themes.
 */
export interface DebtCardPreset {
  readonly id: DebtColorPreset
  readonly label: string
  /** Gradient start (top-left). */
  readonly base: string
  /** Gradient end (bottom-right). */
  readonly deep: string
  /** Foreground color for text/icons drawn over the gradient. */
  readonly onColor: string
}

export const DEBT_CARD_PRESETS: readonly DebtCardPreset[] = [
  { id: 'violeta', label: 'Violeta', base: '#4C1D95', deep: '#2E1065', onColor: '#FFFFFF' },
  { id: 'azul_noche', label: 'Azul noche', base: '#1E40AF', deep: '#172554', onColor: '#FFFFFF' },
  { id: 'pino', label: 'Verde pino', base: '#065F46', deep: '#022C22', onColor: '#FFFFFF' },
  { id: 'terracota', label: 'Terracota', base: '#9A3412', deep: '#431407', onColor: '#FFFFFF' },
  { id: 'grafito', label: 'Grafito', base: '#374151', deep: '#111827', onColor: '#FFFFFF' },
  { id: 'teal', label: 'Azul petróleo', base: '#0F766E', deep: '#042F2E', onColor: '#FFFFFF' },
] as const

const PRESET_BY_ID: ReadonlyMap<DebtColorPreset, DebtCardPreset> = new Map(
  DEBT_CARD_PRESETS.map((preset) => [preset.id, preset]),
)

export const DEFAULT_DEBT_CARD_PRESET_ID: DebtColorPreset = 'violeta'

export function isDebtCardPreset(value: unknown): value is DebtColorPreset {
  return typeof value === 'string' && PRESET_BY_ID.has(value as DebtColorPreset)
}

/** Rotating default preset for debts that never picked one (by list index). */
export function debtCardPresetForIndex(index: number): DebtCardPreset {
  const count = DEBT_CARD_PRESETS.length
  const wrapped = ((Math.trunc(index) % count) + count) % count
  return DEBT_CARD_PRESETS[wrapped]!
}

/**
 * Resolves the effective preset id for a debt: the persisted pick wins,
 * then the by-index rotation, then the hard default.
 */
export function resolveDebtCardPresetId(
  debt: Pick<Debt, 'colorPreset'>,
  index?: number,
): DebtColorPreset {
  if (isDebtCardPreset(debt.colorPreset)) return debt.colorPreset
  if (index !== undefined) return debtCardPresetForIndex(index).id
  return DEFAULT_DEBT_CARD_PRESET_ID
}

export function resolveDebtCardPreset(
  debt: Pick<Debt, 'colorPreset'>,
  index?: number,
): DebtCardPreset {
  return PRESET_BY_ID.get(resolveDebtCardPresetId(debt, index)) ?? DEBT_CARD_PRESETS[0]!
}
