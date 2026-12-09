import { Reminders } from 'app-reminders'
import { useNavigation } from 'nitro-ui-navigation'
import { useCallback, useEffect, useState } from 'react'
import type { ReminderAction } from '../domain/reminders'
import { markExplicitSubPageNavigation } from '../navigation/tabReset'
import type { RootStackParamList, StackNavigationProp } from '../navigation/types'
import { useReminderPlan, useTodayISO } from './financialSelectors'

const LINK_DELAY_MS = 180

/** Keeps the native alarm plan in sync and routes the notification deep link. */
export function ReminderSync() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const plan = useReminderPlan()
  const todayISO = useTodayISO()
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
          navigateNested('MainTabs', { screen: 'PlanTab', params: { screen: 'PlanHome' } })
          return
        }
        if (link === 'deudas') {
          markExplicitSubPageNavigation()
          navigateNested('MainTabs', {
            screen: 'PlanTab',
            params: { screen: 'DeudasHome' },
          })
          return
        }
        navigateNested('MainTabs', { screen: 'HoyTab', params: { screen: 'HoyHome' } })
      }, LINK_DELAY_MS)
    },
    [navigation],
  )

  const openAction = useCallback(
    (raw: string): boolean => {
      let action: ReminderAction
      try {
        action = JSON.parse(raw) as ReminderAction
      } catch {
        return false
      }
      if (action.type !== 'mark_paid' || typeof action.occurrenceKey !== 'string') return false
      if (action.occurrenceKey.length === 0) return false
      setTimeout(() => {
        navigation.navigate('MarcarPagoSheet', {
          occurrenceKey: action.occurrenceKey,
          fallbackTitle: typeof action.title === 'string' ? action.title : 'Pago',
          fallbackAmount: Number.isFinite(action.amount) ? action.amount : 0,
          fallbackDateISO:
            typeof action.dateISO === 'string' && action.dateISO.length > 0
              ? action.dateISO
              : todayISO,
        })
      }, LINK_DELAY_MS)
      return true
    },
    [navigation, todayISO],
  )

  const handleOpened = useCallback(() => {
    try {
      const rawAction = reminders.takeOpenedAction()
      if (rawAction.length > 0 && openAction(rawAction)) return
    } catch {
      // An older native build may not expose actions.
    }
    try {
      openLink(reminders.takeOpenedDeepLink())
    } catch {
      // Ignore a notification opened while the native module is unavailable.
    }
  }, [openAction, openLink, reminders])

  useEffect(() => {
    try {
      if (!reminders.isSupported()) return
      reminders.setOnReminderOpened(handleOpened)
      handleOpened()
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
  }, [handleOpened, reminders])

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
