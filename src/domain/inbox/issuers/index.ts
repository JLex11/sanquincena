import type { IssuerId, MessageEnvelope } from '../types'
import { bancolombiaProfile } from './bancolombia'
import { bbvaProfile } from './bbva'
import { bogotaProfile } from './bogota'
import { colpatriaProfile } from './colpatria'
import { daviplataProfile } from './daviplata'
import { daviviendaProfile } from './davivienda'
import { falabellaProfile } from './falabella'
import { genericProfile } from './generic'
import { googleWalletProfile } from './googleWallet'
import { nequiProfile } from './nequi'
import { nuProfile } from './nu'
import { foldIssuerEnvelope } from './shared'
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
  bbvaProfile,
  colpatriaProfile,
  falabellaProfile,
  sistecreditoProfile,
  // Wallet is a payment proxy, not the account holder: it goes last so a bank
  // message that merely mentions Wallet keeps the bank's profile.
  googleWalletProfile,
]

export function detectIssuer(envelope: MessageEnvelope, folded: string): IssuerProfile {
  // Fold issuerHint/title once for every profile instead of once per profile.
  foldIssuerEnvelope(envelope)
  return PROFILES.find((profile) => profile.matches(envelope, folded)) ?? genericProfile
}

export const ISSUER_LABELS: Record<IssuerId, string> = {
  bancolombia: 'Bancolombia',
  nequi: 'Nequi',
  nu: 'Nu',
  daviplata: 'Daviplata',
  davivienda: 'Davivienda',
  bogota: 'Banco de Bogotá',
  bbva: 'BBVA',
  colpatria: 'Scotiabank Colpatria',
  falabella: 'Falabella',
  sistecredito: 'Sistecrédito',
  google_wallet: 'Google Wallet',
  generic: 'Banco',
}

export type { IssuerProfile } from './types'
export {
  bancolombiaProfile,
  bbvaProfile,
  bogotaProfile,
  colpatriaProfile,
  daviplataProfile,
  daviviendaProfile,
  falabellaProfile,
  genericProfile,
  googleWalletProfile,
  nequiProfile,
  nuProfile,
  sistecreditoProfile,
}
