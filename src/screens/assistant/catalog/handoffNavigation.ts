import { resolveHandoff } from '../../../domain/assistantViews'
import type { ChatHandoff } from '../../../domain/chat/types'
import type { AssistantNavigationAdapter } from './navigationAdapter'

/** Executes the catalogued form destination for a handoff. Unknown intents are ignored. */
export function openHandoffForm(
  navigator: AssistantNavigationAdapter,
  handoff: ChatHandoff,
): boolean {
  const resolved = resolveHandoff(handoff)
  if (resolved === undefined) return false
  switch (resolved.id) {
    case 'handoff.create_debt':
      navigator.go('sheet.debt_form', { prefill: resolved.handoff.prefill })
      return true
    case 'handoff.create_receivable':
      navigator.go('sheet.receivable_form', { prefill: resolved.handoff.prefill })
      return true
    case 'handoff.transfer_pockets':
      navigator.go('sheet.transfer_pockets', { prefill: resolved.handoff.prefill })
      return true
  }
}
