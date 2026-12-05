import type { IssuerProfile } from './types'

export const bancolombiaProfile: IssuerProfile = {
  id: 'bancolombia',
  label: 'Bancolombia',
  matches: (envelope, folded) => {
    const hint = envelope.issuerHint?.toLowerCase() ?? ''
    const title = envelope.title?.toLowerCase() ?? ''
    return (
      hint.includes('bancolombia') ||
      title.includes('bancolombia') ||
      folded.startsWith('bancolombia:') ||
      folded.includes('bancolombia:')
    )
  },
}
