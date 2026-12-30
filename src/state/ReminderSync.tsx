import { Reminders } from 'app-reminders'
import { useNavigation } from 'nitro-ui-navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReminderAction } from '../domain/reminders'
import { isVehicleDocumentKind } from '../domain/vehicleDocuments'
import { markExplicitSubPageNavigation, tabHomeTarget } from '../navigation/tabReset'
import type { RootStackParamList, StackNavigationProp } from '../navigation/types'
import { afterFirstPaint } from './afterFirstPaint'
import { useReminderPlan, useTodayISO } from './financialSelectors'
import {
  consumePendingPersonalReminder,
  setPendingPersonalReminder,
  useActiveProfileId,
  useProfileActions,
} from './ProfileStore'

const LINK_DELAY_MS = 180

/** Keeps the native alarm plan in sync and routes the notification deep link. */
export function ReminderSync() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const plan = useReminderPlan()
  const activeProfile = useActiveProfileId()
  const { switchProfile } = useProfileActions()
  const todayISO = useTodayISO()
  const [reminders] = useState(() => new Reminders())

  const openLink = useCallback(
    (link: string) => {
      if (link.length === 0) return
      if (activeProfile !== 'personal') {
        setPendingPersonalReminder({ kind: 'link', link })
        switchProfile('personal')
        return
      }
      const navigateNested = navigation.navigate as unknown as (
        name: string,
        params: unknown,
      ) => void
      setTimeout(() => {
        if (link === 'plan') {
          navigateNested('MainTabs', tabHomeTarget('PlanTab'))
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
        if (link === 'moto' || link.startsWith('moto:')) {
          markExplicitSubPageNavigation()
          const navigatePlan = (screen: string, params?: unknown) => {
            navigateNested('MainTabs', {
              screen: 'PlanTab',
              params: params !== undefined ? { screen, params } : { screen },
            })
          }
          if (link.startsWith('moto:doc:')) {
            const kind = link.slice('moto:doc:'.length)
            if (isVehicleDocumentKind(kind)) {
              navigatePlan('VehicleDocumentViewerSheet', { kind })
              return
            }
          }
          if (link.startsWith('moto:add:')) {
            const kind = link.slice('moto:add:'.length)
            if (isVehicleDocumentKind(kind)) {
              navigatePlan('VehicleDocumentCaptureSheet', { kind })
              return
            }
          }
          if (link.startsWith('moto:due:')) {
            const occurrenceKey = link.slice('moto:due:'.length)
            if (occurrenceKey !== '') {
              navigatePlan('MovimientoDetalle', { occurrenceKey })
              return
            }
          }
          navigatePlan('MiMotoHome')
          return
        }
        navigateNested('MainTabs', tabHomeTarget('HoyTab'))
      }, LINK_DELAY_MS)
    },
    [activeProfile, navigation, switchProfile],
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
      if (activeProfile !== 'personal') {
        setPendingPersonalReminder({ kind: 'action', raw })
        switchProfile('personal')
        return true
      }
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
    [activeProfile, navigation, switchProfile, todayISO],
  )

  const handleOpened = useCallback(() => {
    if (activeProfile === 'personal') {
      const pending = consumePendingPersonalReminder()
      if (pending) {
        if (pending.kind === 'action') openAction(pending.raw)
        else openLink(pending.link)
        return
      }
    }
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
  }, [activeProfile, openAction, openLink, reminders])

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

  const lastSentPlanRef = useRef<string | null>(null)
  const syncedOnceRef = useRef(false)
  useEffect(() => {
    if (activeProfile !== 'personal') return
    const syncPlan = () => {
      try {
        if (!reminders.isSupported()) return
        const key = plan.enabled ? JSON.stringify(plan.reminders) : ''
        // Dedupe by content: state commits that leave the plan untouched
        // must not re-cross the bridge (native cancelAll + reschedule).
        if (key === lastSentPlanRef.current) return
        if (!plan.enabled) {
          reminders.cancelAll()
        } else {
          reminders.sync(key)
        }
        lastSentPlanRef.current = key
      } catch {
        // A missing native build must not break the JS screen.
      }
    }
    if (syncedOnceRef.current) {
      syncPlan()
      return
    }
    // Defer the first native sync until after the first paint so it does
    // not compete with the frame that leaves the splash screen.
    return afterFirstPaint(() => {
      syncedOnceRef.current = true
      syncPlan()
    })
  }, [activeProfile, plan.enabled, plan.reminders, reminders])

  return null
}
