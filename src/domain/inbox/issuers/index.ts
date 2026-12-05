import type { MessageEnvelope } from '../types'
import { bancolombiaProfile } from './bancolombia'
import { genericProfile } from './generic'
import type { IssuerProfile } from './types'

const PROFILES: readonly IssuerProfile[] = [bancolombiaProfile]

export function detectIssuer(envelope: MessageEnvelope, folded: string): IssuerProfile {
  return PROFILES.find((profile) => profile.matches(envelope, folded)) ?? genericProfile
}

export type { IssuerProfile } from './types'
export { bancolombiaProfile, genericProfile }
