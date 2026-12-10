import { matchesIssuer } from './shared'
import type { IssuerProfile } from './types'

// Case-insensitive because the native hint is the raw app label ("Google
// Wallet") while titles and bodies arrive folded to lowercase.
export const googleWalletProfile: IssuerProfile = {
  id: 'google_wallet',
  label: 'Google Wallet',
  matches: (envelope, folded) =>
    matchesIssuer(envelope, folded, [
      /\bgoogle wallet\b/i,
      /\bgoogle pay\b/i,
      /\bgpay\b/i,
      /\bwallet\b/i,
    ]),
}
