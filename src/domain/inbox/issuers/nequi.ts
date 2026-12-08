import { matchesIssuer } from './shared'
import type { IssuerProfile } from './types'

export const nequiProfile: IssuerProfile = {
  id: 'nequi',
  label: 'Nequi',
  matches: (envelope, folded) => matchesIssuer(envelope, folded, [/\bnequi\b/]),
}
