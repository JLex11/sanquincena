import type { IssuerProfile } from './types'

export const genericProfile: IssuerProfile = {
  id: 'generic',
  label: 'Banco',
  matches: () => true,
}
