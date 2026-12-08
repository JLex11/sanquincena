import { matchesIssuer } from './shared'
import type { IssuerProfile } from './types'

export const nuProfile: IssuerProfile = {
  id: 'nu',
  label: 'Nu',
  matches: (envelope, folded) => matchesIssuer(envelope, folded, [/\bnubank\b/, /\bnu\b/]),
}
