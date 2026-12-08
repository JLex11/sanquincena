import { Reminders } from 'app-reminders'
import { useNavigation } from 'nitro-ui-navigation'
import { useCallback, useEffect, useState } from 'react'
import type { RootStackParamList, StackNavigationProp } from '../navigation/types'
import { useReminderPlan } from './financialSelectors'

const LINK_DELAY_MS = 180

/** Keeps the native alarm plan in sync and routes the notification deep link. */
export function ReminderSync() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const plan = useReminderPlan()
  const [reminders] = useState(() => new Reminders())

  const openLink = useCallback(
    (link: string) => {
      if (link.length === 0) return
      const navigateNested = navigation.navigate as unknown as (
        name: string,
        params: unknown,
      ) => void
      setTimeout(() => {
        if (link === 'plan') {
          navigateNested('MainTabs', { screen: 'PlanTab' })
          return
        }
        if (link === 'deudas') {
          navigateNested('MainTabs', {
            screen: 'PlanTab',
            params: { screen: 'DeudasHome' },
          })
          return
        }
        navigateNested('MainTabs', { screen: 'HoyTab' })
      }, LINK_DELAY_MS)
    },
    [navigation],
  )

  useEffect(() => {
    try {
      if (!reminders.isSupported()) return
      reminders.setOnReminderOpened(() => {
        try {
          openLink(reminders.takeOpenedDeepLink())
        } catch {
          // Ignore a notification opened while the native module is unavailable.
        }
      })
      openLink(reminders.takeOpenedDeepLink())
      return () => {
        try {
          reminders.clearOnReminderOpened()
        } catch {
          // Nothing to clear.
        }
      }
    } catch {
      return
    }
  }, [openLink, reminders])

  useEffect(() => {
    try {
      if (!reminders.isSupported()) return
      if (!plan.enabled) {
        reminders.cancelAll()
        return
      }
      reminders.sync(JSON.stringify(plan.reminders))
    } catch {
      // A missing native build must not break the JS screen.
    }
  }, [plan.enabled, plan.reminders, reminders])

  return null
}
