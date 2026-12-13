import {
  DEFAULT_REMUNERATED_POCKET_ID,
  normalizePocketName,
  OPERATING_POCKET_ID,
} from '../../domain/pockets'
import type { Pocket } from '../../domain/types'

export function pocketCardTitle(pocket: Pocket, visiblePockets: readonly Pocket[]): string {
  let short: string
  if (pocket.id === OPERATING_POCKET_ID && pocket.name === 'Cuenta operativa') {
    short = 'Operativa'
  } else if (pocket.id === DEFAULT_REMUNERATED_POCKET_ID && pocket.name === 'Bolsillo remunerado') {
    short = 'Remunerado'
  } else {
    return pocket.name
  }

  // A custom pocket may already own the proposed short name.
  const key = normalizePocketName(short)
  return visiblePockets.some((other) => normalizePocketName(other.name) === key)
    ? pocket.name
    : short
}
