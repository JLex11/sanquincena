import type { IssuerId, MessageEnvelope } from '../types'
import { bancolombiaProfile } from './bancolombia'
import { bogotaProfile } from './bogota'
import { daviplataProfile } from './daviplata'
import { daviviendaProfile } from './davivienda'
import { genericProfile } from './generic'
import { nequiProfile } from './nequi'
import { nuProfile } from './nu'
import { sistecreditoProfile } from './sistecredito'
import type { IssuerProfile } from './types'

/** Specific profiles first: the first match wins. */
const PROFILES: readonly IssuerProfile[] = [
  bancolombiaProfile,
  nequiProfile,
  nuProfile,
  daviplataProfile,
  daviviendaProfile,
  bogotaProfile,
  sistecreditoProfile,
]

export function detectIssuer(envelope: MessageEnvelope, folded: string): IssuerProfile {
  return PROFILES.find((profile) => profile.matches(envelope, folded)) ?? genericProfile
}

export const ISSUER_LABELS: Record<IssuerId, string> = {
  bancolombia: 'Bancolombia',
  nequi: 'Nequi',
  nu: 'Nu',
  daviplata: 'Daviplata',
  davivienda: 'Davivienda',
  bogota: 'Banco de Bogotá',
  sistecredito: 'Sistecrédito',
  generic: 'Banco',
}

export type { IssuerProfile } from './types'
export {
  bancolombiaProfile,
  bogotaProfile,
  daviplataProfile,
  daviviendaProfile,
  genericProfile,
  nequiProfile,
  nuProfile,
  sistecreditoProfile,
}
