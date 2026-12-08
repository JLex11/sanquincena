import { foldMessage } from '../fold'
import type { MessageEnvelope } from '../types'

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
  const hint = foldMessage(envelope.issuerHint ?? '')
  const title = foldMessage(envelope.title ?? '')
  return patterns.some(
    (pattern) => pattern.test(hint) || pattern.test(title) || pattern.test(folded),
  )
}
