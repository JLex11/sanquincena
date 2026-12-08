import { matchesIssuer } from './shared'
import type { IssuerProfile } from './types'

export const bbvaProfile: IssuerProfile = {
  id: 'bbva',
  label: 'BBVA',
  matches: (envelope, folded) => matchesIssuer(envelope, folded, [/\bbbva\b/]),
}
