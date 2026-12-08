import { matchesIssuer } from './shared'
import type { IssuerProfile } from './types'

export const sistecreditoProfile: IssuerProfile = {
  id: 'sistecredito',
  label: 'Sistecrédito',
  matches: (envelope, folded) =>
    matchesIssuer(envelope, folded, [/\bsistecredito\b/, /\bsiste credito\b/]),
}
