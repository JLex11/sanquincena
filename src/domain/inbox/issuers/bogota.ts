import { matchesIssuer } from './shared'
import type { IssuerProfile } from './types'

export const bogotaProfile: IssuerProfile = {
  id: 'bogota',
  label: 'Banco de Bogotá',
  matches: (envelope, folded) =>
    matchesIssuer(envelope, folded, [
      /\bbanco de bogota\b/,
      /\bbancodebogota\b/,
      /\bbanco bogota\b/,
    ]),
}
