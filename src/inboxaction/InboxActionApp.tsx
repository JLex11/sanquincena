import { MessageInbox } from 'app-messageinbox'
import { useMemo, useState } from 'react'
import { AdaptiveLayoutProvider } from '../components/ui/Adaptive'
import { type InboxActionRequest, InboxActionSheet } from '../screens/inbox/InboxActionSheet'
import { FinancialStoreProvider } from '../state/FinancialStore'
import { InboxProvider } from '../state/InboxStore'
import { ProfileStoreProvider, useActiveProfileId } from '../state/ProfileStore'
import { createMMKVStore } from '../storage/kv'
import { createProfileScopedStore, DEFAULT_PROFILE_KNOWN_KEYS } from '../storage/profileRepository'
import { ApplyTheme } from '../theme/ApplyTheme'
import { ThemeProfileProvider } from '../theme/tokens'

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

function InboxActionScoped({
  control,
  request,
  mainStore,
}: {
  control: MessageInbox
  request: InboxActionRequest
  mainStore: ReturnType<typeof createMMKVStore>
}) {
  const activeProfile = useActiveProfileId()
  const financialStore = useMemo(
    () => createProfileScopedStore(mainStore, activeProfile, DEFAULT_PROFILE_KNOWN_KEYS),
    [mainStore, activeProfile],
  )
  return (
    <ThemeProfileProvider profile={activeProfile}>
      <FinancialStoreProvider key={activeProfile} store={financialStore} computeProjections={false}>
        <InboxProvider>
          <ApplyTheme />
          <AdaptiveLayoutProvider>
            <InboxActionSheet control={control} request={request} />
          </AdaptiveLayoutProvider>
        </InboxProvider>
      </FinancialStoreProvider>
    </ThemeProfileProvider>
  )
}

export function InboxActionApp() {
  const control = useMemo(() => new MessageInbox(), [])
  const [request] = useState<InboxActionRequest>(() => parseRequest(control))
  const mainStore = useMemo(() => createMMKVStore('sanquincena.main'), [])

  return (
    <ProfileStoreProvider store={mainStore}>
      <InboxActionScoped control={control} request={request} mainStore={mainStore} />
    </ProfileStoreProvider>
  )
}
