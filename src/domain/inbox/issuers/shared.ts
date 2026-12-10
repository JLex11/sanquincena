import { foldMessage } from '../fold'
import type { MessageEnvelope } from '../types'

interface FoldedEnvelope {
  issuerHint: string
  title: string
  hint: string
  foldedTitle: string
}

/**
 * detectIssuer runs every profile against the same envelope, so the hint and
 * title are folded once and reused. The raw strings are part of the cache key,
 * so a mutated envelope can never serve stale folds.
 */
const foldedEnvelopeCache = new WeakMap<MessageEnvelope, FoldedEnvelope>()

export function foldIssuerEnvelope(envelope: MessageEnvelope): FoldedEnvelope {
  const issuerHint = envelope.issuerHint ?? ''
  const title = envelope.title ?? ''
  const cached = foldedEnvelopeCache.get(envelope)
  if (cached !== undefined && cached.issuerHint === issuerHint && cached.title === title) {
    return cached
  }
  const folded: FoldedEnvelope = {
    issuerHint,
    title,
    hint: foldMessage(issuerHint),
    foldedTitle: foldMessage(title),
  }
  foldedEnvelopeCache.set(envelope, folded)
  return folded
}

/**
 * Matches an issuer by the native app label, the notification title or the
 * message body. Patterns run against folded text, so accents and casing do not
 * matter. Keep patterns non-global: issuer detection runs on every message.
 */
export function matchesIssuer(
  envelope: MessageEnvelope,
  folded: string,
  patterns: readonly RegExp[],
): boolean {
  const { hint, foldedTitle } = foldIssuerEnvelope(envelope)
  return patterns.some(
    (pattern) => pattern.test(hint) || pattern.test(foldedTitle) || pattern.test(folded),
  )
}
