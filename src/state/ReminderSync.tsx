import { Reminders } from 'app-reminders'
import { useNavigation } from 'nitro-ui-navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { buildBusinessPayrollReminders } from '../domain/businessPayroll/reminders'
import { buildCommitments } from '../domain/commitments'
import { resolvePayCycle } from '../domain/payCycle'
import { projectCashFlow } from '../domain/projection'
import {
  buildReminderPlan,
  mergeReminderPlans,
  type Reminder,
  type ReminderAction,
} from '../domain/reminders'
import { isVehicleDocumentKind } from '../domain/vehicleDocuments'
import { markExplicitSubPageNavigation, tabHomeTarget } from '../navigation/tabReset'
import type { RootStackParamList, StackNavigationProp } from '../navigation/types'
import { createProfileScopedStore } from '../storage/profileRepository'
import { loadFinancialState, loadPreferences, loadProfileName } from '../storage/repository'
import { afterFirstPaint } from './afterFirstPaint'
import {
  useFinancialPreferences,
  useFinancialState,
  useProfileName,
  useReminderPlan,
  useStateRevision,
  useTodayISO,
} from './financialSelectors'
import {
  consumePendingProfileReminder,
  setPendingProfileReminder,
  useProfileActions,
  useProfileBaseStore,
  useProfileRegistry,
} from './ProfileStore'

const LINK_DELAY_MS = 180

/** Keeps the native alarm plan in sync across both profiles and routes deep links. */
export function ReminderSync() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const plan = useReminderPlan()
  const state = useFinancialState()
  const preferences = useFinancialPreferences()
  const profileName = useProfileName()
  const stateRevision = useStateRevision()
  const { activeProfile, enabledProfiles } = useProfileRegistry()
  const baseStore = useProfileBaseStore()
  const { switchProfile } = useProfileActions()
  const todayISO = useTodayISO()
  const [reminders] = useState(() => new Reminders())

  const openLink = useCallback(
    (link: string) => {
      if (link.length === 0) return
      if (link === 'business:payroll') {
        if (activeProfile !== 'business') {
          setPendingProfileReminder({ targetProfile: 'business', kind: 'link', link })
          switchProfile('business')
          return
        }
        setTimeout(() => {
          navigation.navigate('CorridaNominaSheet')
        }, LINK_DELAY_MS)
        return
      }
      if (activeProfile !== 'personal') {
        setPendingProfileReminder({ targetProfile: 'personal', kind: 'link', link })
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
        setPendingProfileReminder({ targetProfile: 'personal', kind: 'action', raw })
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
    const pending = consumePendingProfileReminder(activeProfile)
    if (pending) {
      if (pending.kind === 'action') openAction(pending.raw)
      else openLink(pending.link)
      return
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

  const mergedPlan = useMemo(() => {
    if (stateRevision < 0) return { enabled: false, reminders: [] as Reminder[] }

    let personalEnabled = false
    let personalReminders: Reminder[] = []
    if (activeProfile === 'personal') {
      personalEnabled = plan.enabled
      personalReminders = plan.enabled ? plan.reminders : []
    } else if (enabledProfiles.includes('personal') && baseStore) {
      try {
        const scoped = createProfileScopedStore(baseStore, 'personal')
        const personalPrefs = loadPreferences(scoped)
        if (personalPrefs.remindersEnabled) {
          personalEnabled = true
          const personalState = loadFinancialState(scoped, todayISO)
          if (personalState.initialized) {
            const cycle = resolvePayCycle(personalState, personalPrefs.payCycleDays, todayISO)
            const projection = projectCashFlow(personalState, {
              startDateISO: todayISO,
              horizonDays: 35,
            })
            const commitments = buildCommitments(projection.timelineEvents, todayISO)
            personalReminders = buildReminderPlan({
              state: personalState,
              cycle,
              commitments,
              projection,
              todayISO,
              enabled: true,
              hideAmounts: personalPrefs.hideAmountsInNotifications ?? false,
            })
          }
        }
      } catch {
        // Best-effort read of the inactive profile.
      }
    }

    let businessEnabled = false
    let businessReminders: Reminder[] = []
    if (activeProfile === 'business') {
      businessEnabled = preferences.remindersEnabled ?? false
      if (businessEnabled) {
        businessReminders = buildBusinessPayrollReminders({
          state,
          todayISO,
          enabled: true,
          hideAmounts: preferences.hideAmountsInNotifications ?? false,
          businessName: profileName,
        })
      }
    } else if (enabledProfiles.includes('business') && baseStore) {
      try {
        const scoped = createProfileScopedStore(baseStore, 'business')
        const bizPrefs = loadPreferences(scoped)
        if (bizPrefs.remindersEnabled) {
          businessEnabled = true
          const bizState = loadFinancialState(scoped, todayISO)
          const bizName = loadProfileName(scoped)
          businessReminders = buildBusinessPayrollReminders({
            state: bizState,
            todayISO,
            enabled: true,
            hideAmounts: bizPrefs.hideAmountsInNotifications ?? false,
            businessName: bizName,
          })
        }
      } catch {
        // Best-effort read of the inactive profile.
      }
    }

    const enabled = personalEnabled || businessEnabled
    return {
      enabled,
      reminders: enabled ? mergeReminderPlans(personalReminders, businessReminders) : [],
    }
  }, [
    activeProfile,
    baseStore,
    enabledProfiles,
    plan.enabled,
    plan.reminders,
    preferences.hideAmountsInNotifications,
    preferences.remindersEnabled,
    profileName,
    state,
    stateRevision,
    todayISO,
  ])

  const lastSentPlanRef = useRef<string | null>(null)
  const syncedOnceRef = useRef(false)
  useEffect(() => {
    const syncPlan = () => {
      try {
        if (!reminders.isSupported()) return
        const key = mergedPlan.enabled ? JSON.stringify(mergedPlan.reminders) : ''
        // Dedupe by content: state commits that leave the merged plan untouched
        // must not re-cross the bridge (native cancelAll + reschedule).
        if (key === lastSentPlanRef.current) return
        if (!mergedPlan.enabled) {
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
  }, [mergedPlan.enabled, mergedPlan.reminders, reminders])

  return null
}
