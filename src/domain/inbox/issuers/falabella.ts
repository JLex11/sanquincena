import { matchesIssuer } from './shared'
import type { IssuerProfile } from './types'

export const falabellaProfile: IssuerProfile = {
  id: 'falabella',
  label: 'Falabella',
  matches: (envelope, folded) => matchesIssuer(envelope, folded, [/\bfalabella\b/]),
}
