import type { Pocket, PocketId } from '../../domain/types'
import type { ThemePalette } from '../../theme/tokens'

/** Use the complete pocket order so spending a balance or archiving a pocket never recolors its neighbours. */
export function pocketColor(colors: ThemePalette, pockets: readonly Pocket[], id: PocketId) {
  const palette = [
    colors.primary,
    colors.warning,
    colors.accent,
    colors.outline,
    colors.secondary,
    colors.tertiary,
  ]
  const index = pockets.findIndex((pocket) => pocket.id === id)
  return palette[Math.max(0, index) % palette.length]!
}
