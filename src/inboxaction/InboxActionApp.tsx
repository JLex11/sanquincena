import { MessageInbox } from 'app-messageinbox'
import { useMemo, useState } from 'react'
import { AdaptiveLayoutProvider } from '../components/ui/Adaptive'
import { type InboxActionRequest, InboxActionSheet } from '../screens/inbox/InboxActionSheet'
import { FinancialStoreProvider } from '../state/FinancialStore'
import { InboxProvider } from '../state/InboxStore'
import { LocalModelProvider } from '../state/LocalModelStore'
import { ApplyTheme } from '../theme/ApplyTheme'

function parseRequest(control: MessageInbox): InboxActionRequest {
  try {
    const parsed: unknown = JSON.parse(control.getInboxActionRequest())
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    const record = parsed as Record<string, unknown>
    const itemId =
      typeof record.itemId === 'string' && record.itemId !== '' ? record.itemId : undefined
    const action =
      record.action === 'register' || record.action === 'ignore' ? record.action : undefined
    return {
      ...(itemId !== undefined ? { itemId } : {}),
      ...(action !== undefined ? { action } : {}),
    }
  } catch {
    return {}
  }
}

export function InboxActionApp() {
  const control = useMemo(() => new MessageInbox(), [])
  const [request] = useState<InboxActionRequest>(() => parseRequest(control))

  return (
    <FinancialStoreProvider computeProjections={false}>
      <LocalModelProvider>
        <InboxProvider>
          <ApplyTheme />
          <AdaptiveLayoutProvider>
            <InboxActionSheet control={control} request={request} />
          </AdaptiveLayoutProvider>
        </InboxProvider>
      </LocalModelProvider>
    </FinancialStoreProvider>
  )
}
