import { matchesIssuer } from './shared'
import type { IssuerProfile } from './types'

export const daviplataProfile: IssuerProfile = {
  id: 'daviplata',
  label: 'Daviplata',
  matches: (envelope, folded) => matchesIssuer(envelope, folded, [/\bdaviplata\b/]),
}
