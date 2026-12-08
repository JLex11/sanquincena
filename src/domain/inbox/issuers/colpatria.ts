import { matchesIssuer } from './shared'
import type { IssuerProfile } from './types'

export const colpatriaProfile: IssuerProfile = {
  id: 'colpatria',
  label: 'Scotiabank Colpatria',
  matches: (envelope, folded) =>
    matchesIssuer(envelope, folded, [/\bcolpatria\b/, /\bscotiabank\b/, /\bsoy scotia\b/]),
}
