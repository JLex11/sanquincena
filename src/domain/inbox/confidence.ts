import type { IssuerId } from './types'

export interface ConfidenceInput {
  issuerId: IssuerId
  hasCurrency: boolean
  hasAnchor: boolean
  amountAmbiguous: boolean
  directionExplicit: boolean
  hasMerchant: boolean
  dateSource: 'message' | 'received'
  hasLast4: boolean
  hasBalance: boolean
  hasReference: boolean
}

export type ConfidenceBand = 'high' | 'medium' | 'low'

export function scoreConfidence(input: ConfidenceInput): number {
  let score = input.issuerId === 'generic' ? 0.25 : 0.55
  if (input.hasAnchor) score += 0.15
  if (input.hasCurrency) score += 0.05
  if (input.directionExplicit) score += 0.1
  if (input.hasMerchant) score += 0.08
  if (input.dateSource === 'message') score += 0.05
  if (input.hasLast4) score += 0.04
  if (input.hasBalance) score += 0.03
  if (input.hasReference) score += 0.02
  if (input.amountAmbiguous) score -= 0.2
  if (!input.directionExplicit) score -= 0.2
  if (!input.hasMerchant) score -= 0.1
  if (input.dateSource === 'received') score -= 0.05
  return Math.min(0.98, Math.max(0.05, score))
}

export function confidenceBand(score: number): ConfidenceBand {
  if (score >= 0.8) return 'high'
  if (score >= 0.6) return 'medium'
  return 'low'
}
