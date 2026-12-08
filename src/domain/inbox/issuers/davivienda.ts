import { matchesIssuer } from './shared'
import type { IssuerProfile } from './types'

export const daviviendaProfile: IssuerProfile = {
  id: 'davivienda',
  label: 'Davivienda',
  matches: (envelope, folded) => matchesIssuer(envelope, folded, [/\bdavivienda\b/]),
}
