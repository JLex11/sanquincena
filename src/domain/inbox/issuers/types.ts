import type { IssuerId, MessageEnvelope } from '../types'

export interface IssuerProfile {
  id: IssuerId
  label: string
  matches: (envelope: MessageEnvelope, folded: string) => boolean
}
