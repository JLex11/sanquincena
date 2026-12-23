import { Platform } from 'nitro-ui-core'
import { isLiquidGlassSupported, LiquidGlassView } from 'nitro-ui-glass'
import { useNavigation } from 'nitro-ui-navigation'
import {
  type Animator,
  GestureRecognizerState,
  Image,
  PanGestureRecognizer,
  ScrollView,
  ScrollViewContent,
  TapGestureRecognizer,
  Text,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { ImageFactory, type Image as LoadedImage } from 'nitro-ui-renderer/hybrids'
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { captureBlurredBackdrop } from '../../native/backdropBlur'
import { createHapticRamp } from '../../native/hapticRamp'
import { hapticImpact, hapticSelection } from '../../native/haptics'
import { registerSidebarBackHandlers, setSidebarBackEnabled } from '../../native/sidebarBack'
import {
  SIDEBAR_DESTINATIONS,
  SIDEBAR_GESTURE_ROUTES,
  SIDEBAR_GROUPS,
  SIDEBAR_PROFILE,
  type SidebarDestination,
  type SidebarDestinationTarget,
  tabForRoute,
} from '../../navigation/sidebarDestinations'
import {
  consumeExplicitSubPageNavigation,
  isPeerPageRoute,
  markExplicitSubPageNavigation,
  shouldResetTabToHome,
  tabHomeTarget,
} from '../../navigation/tabReset'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import {
  useActiveVehicle,
  useBudgets,
  useFinancialPreferences,
  useFinancialState,
  usePayCycle,
  useProjection,
  useTodayISO,
} from '../../state/financialSelectors'
import { useInbox } from '../../state/InboxStore'
import { useReceipts } from '../../state/ReceiptStore'
import {
  resolveSidebarSummary,
  type SidebarPendingItem,
  type SidebarPendingKind,
  type SidebarSummary,
  type SidebarSummaryCacheEntry,
  type SidebarSummaryInputs,
} from '../../state/sidebarSummary'
import { spacing as spacingScale, useTheme } from '../../theme/tokens'
import { useAdaptiveLayout } from './Adaptive'
import { Badge } from './Badge'
import {
  isInSidebarGestureExclusion,
  movimientosCarouselExclusionBottom,
  SIDEBAR_COMMIT_PROGRESS,
  shouldBeginSidebarClose,
  shouldBeginSidebarOpen,
  sidebarClosePreviewTranslationX,
  sidebarCloseProgress,
  sidebarCloseRampProgress,
  sidebarCloseRampTuning,
  sidebarGestureStartY,
  sidebarOpenPanelFraction,
  sidebarOpenPreviewTranslationX,
  sidebarOpenProgress,
  sidebarOpenRampProgress,
  sidebarOpenRampTuning,
} from './sidebarGesture'
import { isPointInSidebarExclusion } from './sidebarGestureExclusion'
import { useAccessibility } from './useAccessibility'
import { usePressFeedback } from './usePressFeedback'

export interface AppSidebarContextValue {
  navigateTo: (target: SidebarDestinationTarget) => void
  /** Currently focused route reported by FloatingHeader screens. */
  activeRoute: string | null
  /** Whether the panel is currently open. */
  open: boolean
  openSidebar: (options?: { haptic?: boolean }) => void
  closeSidebar: (options?: { haptic?: boolean }) => void
  /** Called by `FloatingHeader` screens when they gain or lose focus. */
  reportFocusedRoute: (routeName: string) => void
  reportBlurredRoute: (routeName: string) => void
  /**
   * Registers the fallback Android back handler for `MainTabs` when the
   * sidebar is closed (e.g. returning to Hoy from secondary tabs). Sharing one
   * owner avoids the sidebar's cleanup wiping out the tab-level handler.
   */
  setFallbackBackHandler: (handler: (() => void) | undefined) => void
}

const AppSidebarContext = createContext<AppSidebarContextValue | null>(null)

/** Sidebar controls; null when the screen renders outside the provider. */
export function useAppSidebar(): AppSidebarContextValue | null {
  return useContext(AppSidebarContext)
}

const PENDING_ICON_BY_KIND: Record<SidebarPendingKind, IconName> = {
  overdue: 'alert',
  inbox: 'clipboard',
  receipts: 'camera',
  due_today: 'clock',
  closing: 'check',
  budgets: 'chart',
}

const RESUMEN_ICON_BY_ID: Record<'spend' | 'next' | 'payday', IconName> = {
  spend: 'wallet',
  next: 'repeat',
  payday: 'arrowUp',
}

// The warmup strip loads each row icon before the first sidebar open.
const SIDEBAR_ICON_NAMES = [
  ...new Set([
    ...SIDEBAR_DESTINATIONS.map((destination) => destination.icon),
    'car' as const,
    ...Object.values(RESUMEN_ICON_BY_ID),
    ...Object.values(PENDING_ICON_BY_KIND),
  ]),
]

// The panel spans the full width; this only covers the brief moment before
// the host view has been laid out and measured.
const FALLBACK_SIDEBAR_WIDTH = 400
const SIDEBAR_Z = 12
const OPEN_VELOCITY_X = 400
const CLOSE_VELOCITY_X = -400
// Subtle content zoom while the sidebar is open (ChatGPT-style).
const SUBTLE_CONTENT_ZOOM = 0.96
const UNMOUNT_GRACE_MS = 30
// Rows and section labels start deeper than the panel edge: the panel spans
// the full width, so a deeper inset brings the icon column and labels inside
// a right-handed thumb's reach. Rows stretch to the panel edges with the same
// inset on the trailing side so the whole line is tappable; tap-to-close stays
// on the panel's empty areas. Keep the row inset and the section labels aligned.
const SIDEBAR_ROW_INSET = spacingScale.xl + spacingScale.md
const SIDEBAR_ROW_HEIGHT = 48
const SIDEBAR_ROW_GAP = spacingScale.sm

interface AppSidebarProviderProps {
  children: ReactNode
}

/**
 * Owns the page sidebar shown above the tabs: panel, backdrop and the
 * swipe-right-to-open gesture. `FloatingHeader` screens report focus here so
 * the gesture only arms on tab roots;
 * detail screens keep the native back gesture untouched.
 */
export function AppSidebarProvider({ children }: AppSidebarProviderProps) {
  const { adaptive, navigationMode, width } = useAdaptiveLayout()
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { colors, motion, scheme, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()

  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [fallbackBackHandler, setFallbackBackHandlerState] = useState<(() => void) | undefined>(
    undefined,
  )
  const setFallbackBackHandler = useCallback((handler: (() => void) | undefined) => {
    setFallbackBackHandlerState(() => handler)
  }, [])
  // Once shown, the panel stays mounted (parked off-screen while closed) so
  // its icons remain loaded across opens; only the backdrop unmounts.
  const [panelWarmed, setPanelWarmed] = useState(false)
  const [iconsWarmed, setIconsWarmed] = useState(false)
  const [activeRoute, setActiveRoute] = useState<string | null>(null)
  // Bumped early in the enter spring (tap) or as the open drag crosses the
  // icon column (gesture): rows remount on-screen so their images load
  // (see enter effect and openPan.onPan).
  const [contentEpoch, setContentEpoch] = useState(0)
  const [backdropImage, setBackdropImage] = useState<LoadedImage | undefined>(undefined)
  const [openPan] = useState(() => new PanGestureRecognizer())
  const [closePan] = useState(() => new PanGestureRecognizer())
  const [tapClose] = useState(() => new TapGestureRecognizer())
  // Rising ticks that land a detent when either drag crosses the commit
  // threshold, so the hand feels the edge before the UI commits. The input is
  // normalized to 1 at the commit point; each gesture re-tunes the ladder to
  // the points it actually has left, so a short grab drops bands instead of
  // clumping them (see sidebarOpenRampTuning).
  const [openRamp] = useState(() => createHapticRamp({ threshold: 1, emit: hapticImpact }))
  const [closeRamp] = useState(() => createHapticRamp({ threshold: 1, emit: hapticImpact }))

  const openRef = useRef(open)
  openRef.current = open
  // Synchronous close latch: openRef only flips on the next render, so it
  // cannot stop a commit and a back press that land in the same frame.
  const closingRef = useRef(false)
  const activeRouteRef = useRef(activeRoute)
  activeRouteRef.current = activeRoute
  // Last route reported focused (not cleared on blur): transitions between
  // reports are how tab arrivals are detected — see reportFocusedRoute.
  const lastFocusedRouteRef = useRef<string | null>(null)
  const motionRef = useRef(motion)
  motionRef.current = motion
  const insetsTopRef = useRef(insets.top)
  insetsTopRef.current = insets.top
  // Live typography/spacing for gesture-zone math (the pocket carousel zone
  // scales with the device font size); refs so the recognizer callback,
  // registered once, always reads the current tokens.
  const typographyRef = useRef(typography)
  typographyRef.current = typography
  const spacingRef = useRef(spacing)
  spacingRef.current = spacing
  const panelRef = useRef<ViewRef | null>(null)
  const hostRef = useRef<ViewRef | null>(null)
  const backdropRef = useRef<ViewRef | null>(null)
  const widthRef = useRef(FALLBACK_SIDEBAR_WIDTH)
  const needsEnterResetRef = useRef(true)
  const pendingRef = useRef<(() => void) | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const enterTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const backdropTokenRef = useRef(0)
  const draggingRef = useRef(false)
  const lastDragEndAtRef = useRef(0)
  const dragStartXRef = useRef(0)
  const hasBeenVisibleRef = useRef(false)
  // Live surface animators (enter spring, spring-back) so a predictive-back
  // drive or a fresh pan grab can stop them instead of fighting the
  // imperative setTranslation/setScale calls.
  const panelAnimatorRef = useRef<Animator | null>(null)
  const hostAnimatorRef = useRef<Animator | null>(null)
  const backdropAnimatorRef = useRef<Animator | null>(null)
  // True while the system predictive-back gesture drives the close preview.
  // The panel's own close pan must stay out of the way then: the edge touch
  // reaches it as ACTION_CANCEL, whose spring-back would fight the drive.
  const predictiveActiveRef = useRef(false)
  const dragTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Sidebar summary inputs/cache live here, outside the remounted panel
  // content: `ScrollViewContent` remounts on every open via `contentEpoch`,
  // so any memo inside it would rebuild the summary per open. The bridge
  // below publishes the latest inputs; the cache serves repeat reads and
  // only rebuilds when an input identity changes (see sidebarSummary.ts).
  const summaryInputsRef = useRef<SidebarSummaryInputs | null>(null)
  const summaryCacheRef = useRef<SidebarSummaryCacheEntry | null>(null)
  const getSidebarSummary = useCallback((): SidebarSummary | null => {
    const inputs = summaryInputsRef.current
    if (inputs === null) return null
    return resolveSidebarSummary(summaryCacheRef, inputs)
  }, [])

  const openRecognizers = useMemo(() => [openPan], [openPan])
  // The tap-to-close recognizer only attaches once the panel is open:
  // attached mid-drag it claims the touch-up and cancels the pan.
  const closeRecognizers = useMemo(
    () => (open ? [closePan, tapClose] : [closePan]),
    [closePan, tapClose, open],
  )

  // Capture (and decode) the blurred backdrop for a fresh token; resolves
  // when done so callers can open only after the snapshot exists.
  const loadBackdropCapture = useCallback(async (token: number) => {
    try {
      const path = await captureBlurredBackdrop(22)
      if (!path || token !== backdropTokenRef.current) return
      const loaded = await ImageFactory.loadFromFileAsync(path).catch(() => undefined)
      if (loaded && token === backdropTokenRef.current) setBackdropImage(loaded)
    } catch {
      // Alpha backdrop remains as fallback.
    }
  }, [])

  const startBackdropCapture = useCallback(() => {
    if (isLiquidGlassSupported) return
    const token = ++backdropTokenRef.current
    setBackdropImage(undefined)
    void loadBackdropCapture(token)
  }, [loadBackdropCapture])

  const openSidebar = useCallback(
    (options?: { haptic?: boolean }) => {
      if (openRef.current) return
      closingRef.current = false
      // Fires at commit intent (header tap, or a drag released past the
      // threshold) before the backdrop snapshot delays the panel. A drag whose
      // ramp already landed the detent passes haptic:false so the two cues do
      // not supersede each other on Android.
      if (options?.haptic !== false) hapticImpact('light')
      if (isLiquidGlassSupported || draggingRef.current) {
        setOpen(true)
        return
      }
      // Snapshot first (the panel must not appear in it), then open. The tiny
      // JPEG decodes fast; the alpha tint underneath covers any gap.
      const token = ++backdropTokenRef.current
      setBackdropImage(undefined)
      void loadBackdropCapture(token).finally(() => {
        if (token === backdropTokenRef.current) setOpen(true)
      })
    },
    [loadBackdropCapture],
  )

  // Gesture drag start: mount the panel off-screen (positioned by the drag
  // layout effect) and capture in parallel — the panel is still invisible
  // when PixelCopy runs, so it never appears in its own snapshot.
  const beginDrag = useCallback(() => {
    if (draggingRef.current || openRef.current) return
    draggingRef.current = true
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    if (dragTimerRef.current) {
      clearTimeout(dragTimerRef.current)
      dragTimerRef.current = null
    }
    needsEnterResetRef.current = false
    startBackdropCapture()
    setMounted(true)
  }, [startBackdropCapture])
  const closeSidebar = useCallback((options?: { haptic?: boolean }) => {
    // Predictive-back commit and the back handler can land in the same
    // frame; only the first close owns the cue and the exit.
    if (!openRef.current || closingRef.current) return
    closingRef.current = true
    if (options?.haptic !== false) hapticSelection()
    backdropTokenRef.current++
    setOpen(false)
  }, [])

  /** Stops the tracked surface animators so imperative drives own the views. */
  const stopSurfaceAnimators = useCallback(() => {
    for (const ref of [panelAnimatorRef, hostAnimatorRef, backdropAnimatorRef]) {
      try {
        // withoutFinishing: freeze at the current state instead of jumping
        // to the animation's end state (matches DebtCardPager).
        ref.current?.stopAnimation(true)
      } catch {
        // Already released by the renderer.
      }
      ref.current = null
    }
  }, [])

  /**
   * Close-preview drive shared by the panel pan and the system predictive
   * back gesture: the panel peeks (max 25% of the width, eased) while the
   * host and backdrop un-zoom with the raw progress.
   */
  const applySidebarCloseProgress = useCallback((progress: number) => {
    const panel = panelRef.current
    if (!panel) return
    panel.setTranslation(sidebarClosePreviewTranslationX(progress, widthRef.current), 0, SIDEBAR_Z)
    const host = hostRef.current
    const backdrop = backdropRef.current
    if (host) {
      const scale = SUBTLE_CONTENT_ZOOM + (1 - SUBTLE_CONTENT_ZOOM) * progress
      host.setScale(scale, scale, 1)
      if (backdrop) backdrop.setScale(scale, scale, 1)
    }
  }, [])

  /**
   * Springs panel/host/backdrop back to the open rest state. Shared by the
   * close pan's release/cancel paths and a cancelled predictive gesture.
   */
  const springSidebarBack = useCallback(() => {
    // Never leave a previous spring fighting the views it also targets
    // (e.g. a late pan-cancel re-springing after a predictive cancel).
    stopSurfaceAnimators()
    const panel = panelRef.current
    const host = hostRef.current
    const backdrop = backdropRef.current
    const duration = motionRef.current.surfaceEnter
    if (panel) {
      panelAnimatorRef.current = panel.animateSpring(duration, 0.82, () => {
        panel.setTranslation(0, 0, SIDEBAR_Z)
      })
      panelAnimatorRef.current.startAnimation()
    }
    if (host) {
      hostAnimatorRef.current = host.animateSpring(duration, 0.82, () => {
        host.setScale(SUBTLE_CONTENT_ZOOM, SUBTLE_CONTENT_ZOOM, 1)
      })
      hostAnimatorRef.current.startAnimation()
    }
    if (backdrop) {
      backdropAnimatorRef.current = backdrop.animateSpring(duration, 0.82, () => {
        backdrop.setScale(SUBTLE_CONTENT_ZOOM, SUBTLE_CONTENT_ZOOM, 1)
      })
      backdropAnimatorRef.current.startAnimation()
    }
  }, [stopSurfaceAnimators])
  // Tap on the panel's empty areas (above the summary, below the rows)
  // closes the sidebar; row taps still navigate via their own recognizers.
  useEffect(() => {
    tapClose.onTap = () => {
      // A finger lifting after a drag reads as a tap to this recognizer;
      // never let it undo the drag that just happened.
      if (!openRef.current || draggingRef.current || Date.now() - lastDragEndAtRef.current < 350)
        return
      closeSidebar()
    }
  }, [tapClose, closeSidebar])

  const reportFocusedRoute = useCallback(
    (routeName: string) => {
      const previousRoute = lastFocusedRouteRef.current
      lastFocusedRouteRef.current = routeName
      setActiveRoute((prev) => (prev === routeName ? prev : routeName))
      // Tab switches preserve the destination tab stack, so arriving from
      // another tab can land on a sidebar peer sub-page (Linea temporal,
      // Deudas, Metas). Those read as peers of the tab roots: reset the tab
      // to its home unless this arrival explicitly targeted the sub-page.
      // Parent route state carries no child stack state in NitroUI, so the
      // transition is detected from these focus reports instead.
      const isCandidate =
        previousRoute !== null &&
        previousRoute !== routeName &&
        isPeerPageRoute(routeName) &&
        tabForRoute(previousRoute) !== undefined &&
        tabForRoute(previousRoute) !== tabForRoute(routeName)
      const explicit = isCandidate ? consumeExplicitSubPageNavigation() : false
      if (!shouldResetTabToHome(previousRoute, routeName, explicit)) return
      const focusedTab = tabForRoute(routeName)
      if (!focusedTab) return
      navigation.navigate('MainTabs', tabHomeTarget(focusedTab))
    },
    [navigation],
  )
  const reportBlurredRoute = useCallback((routeName: string) => {
    setActiveRoute((prev) => (prev === routeName ? null : prev))
  }, [])

  const navigateTo = useCallback(
    (target: SidebarDestinationTarget) => {
      switch (target.kind) {
        case 'tab':
          navigation.navigate('MainTabs', tabHomeTarget(target.tab))
          break
        case 'closing': {
          const closing = {
            screen: 'HoyTab' as const,
            params: {
              screen: 'CierreQuincenaSheet',
              initial: false,
              params: { periodKey: target.periodKey },
            },
          }
          navigation.navigate('MainTabs', closing)
          break
        }
        case 'movement':
        case 'nested': {
          markExplicitSubPageNavigation()
          const nested =
            target.kind === 'movement'
              ? {
                  screen: 'PlanTab' as const,
                  params: {
                    screen: 'MovimientoDetalle',
                    initial: false,
                    params: { occurrenceKey: target.key },
                  },
                }
              : {
                  screen: target.tab,
                  params: {
                    screen: target.screen,
                    initial: false,
                    pop: true,
                    params:
                      target.screen === 'LineaTemporalHome'
                        ? { ...target.params, linkId: `sidebar-${Date.now()}` }
                        : undefined,
                  },
                }
          navigation.navigate('MainTabs', nested)
          break
        }
        case 'root':
          navigation.navigate(target.route)
          break
      }
    },
    [navigation],
  )
  const contextValue = useMemo<AppSidebarContextValue>(
    () => ({
      open,
      activeRoute,
      openSidebar,
      closeSidebar,
      reportFocusedRoute,
      reportBlurredRoute,
      setFallbackBackHandler,
      navigateTo,
    }),
    [
      open,
      activeRoute,
      openSidebar,
      closeSidebar,
      reportFocusedRoute,
      reportBlurredRoute,
      setFallbackBackHandler,
      navigateTo,
    ],
  )
  const openTarget = useCallback(
    (target: SidebarDestinationTarget) => {
      if (Date.now() - lastDragEndAtRef.current < 350) return
      hapticSelection()
      pendingRef.current = () => navigateTo(target)
      setOpen(false)
    },
    [navigateTo],
  )
  useEffect(() => {
    if (navigationMode === 'sidebar' && open) closeSidebar({ haptic: false })
  }, [navigationMode, open, closeSidebar])

  // Keep the surface mounted while it animates out, then unmount it (and run
  // any pending navigation), mirroring PopupMenu.
  useEffect(() => {
    if (!open) return
    // A reopen discards any navigation deferred from the previous close.
    pendingRef.current = null
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    setMounted(true)
  }, [open])

  useEffect(() => {
    if (mounted) setPanelWarmed(true)
  }, [mounted])

  // A parked panel still fills the window. Its previous translation can expose
  // the trailing profile and gradient when the window grows after closing.
  useLayoutEffect(() => {
    if (width <= 0) return
    widthRef.current = width
    if (panelWarmed && !mounted) panelRef.current?.setTranslation(-width, 0, SIDEBAR_Z)
  }, [width, mounted, panelWarmed])

  // Once the panel has been shown its own rows load the icons, so the
  // warmup strip has done its job and can unmount.
  useEffect(() => {
    if (panelWarmed) setIconsWarmed(false)
  }, [panelWarmed])

  // Mount the hidden warmup strip after the first frame: its on-screen
  // images make the native loader decode every row icon into cache while
  // the user is still on the tab content. Unmount it once warmed (or when
  // the panel first opens) instead of keeping its views forever; iOS
  // resolves SF Symbols natively and needs no SVG warmup.
  useEffect(() => {
    if (Platform.OS === 'ios') return
    setIconsWarmed(true)
    const timer = setTimeout(() => setIconsWarmed(false), 1500)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
      if (enterTimerRef.current) clearTimeout(enterTimerRef.current)
      if (dragTimerRef.current) clearTimeout(dragTimerRef.current)
    }
  }, [])

  useLayoutEffect(() => {
    if (!mounted || !open) return
    const view = panelRef.current
    if (!view) return
    const measuredWidth = hostRef.current?.getFrame().width
    if (measuredWidth && measuredWidth > 0) widthRef.current = measuredWidth
    const backdrop = backdropRef.current
    const host = hostRef.current
    const freshMount = needsEnterResetRef.current
    hasBeenVisibleRef.current = true
    if (freshMount) {
      view.opacity = 0
      if (backdrop) backdrop.opacity = 0
      view.setTranslation(-widthRef.current, 0, SIDEBAR_Z)
      needsEnterResetRef.current = false
    }
    stopSurfaceAnimators()
    panelAnimatorRef.current = view.animateSpring(motion.surfaceEnter, 0.82, () => {
      view.setTranslation(0, 0, SIDEBAR_Z)
      view.opacity = 1
      if (backdrop) backdrop.opacity = 1
    })
    panelAnimatorRef.current.startAnimation()
    // Content zooms out subtly in sync with the panel (own animators). The
    // backdrop scales with it so the zoom stays visible over the opaque
    // blurred snapshot on Android.
    if (host) {
      hostAnimatorRef.current = host.animateSpring(motion.surfaceEnter, 0.82, () => {
        host.setScale(SUBTLE_CONTENT_ZOOM, SUBTLE_CONTENT_ZOOM, 1)
      })
      hostAnimatorRef.current.startAnimation()
    }
    if (backdrop) {
      backdropAnimatorRef.current = backdrop.animateSpring(motion.surfaceEnter, 0.82, () => {
        backdrop.setScale(SUBTLE_CONTENT_ZOOM, SUBTLE_CONTENT_ZOOM, 1)
      })
      backdropAnimatorRef.current.startAnimation()
    }
    // Images mounted off-screen never load and parked views lose their
    // drawables (VisibleImageView): moving the panel only sets translationX
    // on the RenderThread, with no layout pass to re-evaluate visibility.
    // Remounting the rows once the icon column has crossed on-screen makes
    // the fresh views attach visible and request their (cached) images.
    // Every open bumps at ~35% into the spring (front-loaded travel: the
    // panel is already ~93% across). A drag preview stops 10% short, so the
    // icon column is still (just) off-screen when the finger lifts; the
    // release spring crosses it, and this timer fires just past that crossing.
    if (enterTimerRef.current) {
      clearTimeout(enterTimerRef.current)
      enterTimerRef.current = null
    }
    enterTimerRef.current = setTimeout(
      () => {
        enterTimerRef.current = null
        setContentEpoch((epoch) => epoch + 1)
      },
      Math.round(motion.surfaceEnter * 350),
    )
  }, [mounted, open, motion.surfaceEnter, stopSurfaceAnimators])

  useLayoutEffect(() => {
    // While a drag has the panel mounted but not yet open, the drag itself
    // owns positioning — running the exit here would slide it out and
    // unmount it mid-gesture.
    if (!mounted || open || draggingRef.current) return
    const view = panelRef.current
    if (view) {
      const backdrop = backdropRef.current
      const host = hostRef.current
      view
        .animate(motion.surfaceExit, motion.curve, () => {
          view.setTranslation(-widthRef.current, 0, SIDEBAR_Z)
          if (backdrop) backdrop.opacity = 0
        })
        .startAnimation()
      if (host) {
        host
          .animate(motion.surfaceExit, motion.curve, () => {
            host.setScale(1, 1, 1)
          })
          .startAnimation()
      }
      if (backdrop) {
        backdrop
          .animate(motion.surfaceExit, motion.curve, () => {
            backdrop.setScale(1, 1, 1)
          })
          .startAnimation()
      }
    }
    closeTimerRef.current = setTimeout(
      () => {
        closeTimerRef.current = null
        setBackdropImage(undefined)
        setMounted(false)
        // Warm panels keep their decoded icons; only a panel that was
        // never visible still needs the reset on its next enter.
        needsEnterResetRef.current = !hasBeenVisibleRef.current
        const pending = pendingRef.current
        pendingRef.current = null
        pending?.()
      },
      motion.surfaceExit * 1000 + UNMOUNT_GRACE_MS,
    )
  }, [mounted, open, motion.curve, motion.surfaceExit])

  // While a gesture drag mounts the panel (not yet open), park it fully
  // off-screen before first paint; onPan then follows the finger from there.
  useLayoutEffect(() => {
    if (!mounted || open || !draggingRef.current) return
    const measuredWidth = hostRef.current?.getFrame().width
    if (measuredWidth && measuredWidth > 0) widthRef.current = measuredWidth
    const panel = panelRef.current
    if (panel) panel.setTranslation(-widthRef.current, 0, SIDEBAR_Z)
    const backdrop = backdropRef.current
    if (backdrop) backdrop.opacity = 0
  }, [mounted, open])

  // Android back closes the sidebar while it is up (mounted covers the exit
  // animation too, so a back press mid-exit cannot pop the stack underneath).
  // While open, the predictive-back bridge below is the primary path (it
  // wins dispatcher arbitration and forwards gesture progress); this handler
  // remains the fallback during the exit and where the bridge cannot run.
  // When closed, any tab-level fallback handler (e.g. returning to Hoy from
  // secondary tabs) takes over on the same MainTabs screen option.
  useLayoutEffect(() => {
    if (mounted) {
      navigation.setOptions({
        onAndroidBackPress: () => {
          // Consume without re-closing during the exit animation.
          if (openRef.current) closeSidebar()
        },
      })
    } else {
      navigation.setOptions({ onAndroidBackPress: fallbackBackHandler })
    }
    return () => navigation.setOptions({ onAndroidBackPress: undefined })
  }, [mounted, navigation, closeSidebar, fallbackBackHandler])

  // System predictive back (Android): while the sidebar is open, the native
  // bridge callback wins back arbitration over the navigation stacks and
  // forwards the edge gesture's progress here, so the panel follows the
  // finger (peek + content un-zoom) instead of staying put until commit.
  // Cancelling springs back; committing closes through the normal exit.
  useEffect(() => {
    registerSidebarBackHandlers({
      onProgress: (progress) => {
        if (!openRef.current) return
        if (!predictiveActiveRef.current) {
          predictiveActiveRef.current = true
          // Native progress is already normalized 0..1 to the commit point,
          // so the close ladder applies without point-based tuning.
          closeRamp.reset()
          stopSurfaceAnimators()
        }
        closeRamp.update(progress)
        applySidebarCloseProgress(progress)
      },
      onCancelled: () => {
        if (!predictiveActiveRef.current) return
        predictiveActiveRef.current = false
        closeRamp.reset()
        springSidebarBack()
      },
      onCommitted: () => {
        const fromGesture = predictiveActiveRef.current
        predictiveActiveRef.current = false
        if (!openRef.current) return
        // A committed gesture may skip the final frame; the ladder should
        // detent, not fall back to the generic close selection. A hardware
        // back press (no gesture) keeps the selection cue.
        if (fromGesture) closeRamp.update(1)
        const detented = closeRamp.didDetent()
        closeRamp.reset()
        closeSidebar({ haptic: !detented })
      },
    })
    return () => {
      predictiveActiveRef.current = false
      closeRamp.reset()
      setSidebarBackEnabled(false)
      registerSidebarBackHandlers(null)
    }
  }, [applySidebarCloseProgress, springSidebarBack, stopSurfaceAnimators, closeSidebar, closeRamp])

  useEffect(() => {
    setSidebarBackEnabled(open)
  }, [open])

  // Swipe right anywhere on a FloatingHeader screen opens the sidebar; swipe
  // left on the panel itself closes it, following the finger.
  useEffect(() => {
    // Progress math (edge-relative denominator, drag gain) lives in
    // sidebarGesture.ts so the thresholds stay unit-testable.
    const openProgress = (translationX: number) =>
      sidebarOpenProgress(translationX, dragStartXRef.current, widthRef.current)
    const closeProgress = (translationX: number) =>
      sidebarCloseProgress(translationX, dragStartXRef.current, widthRef.current)
    try {
      openPan.minimumNumberOfTouches = 1
      openPan.maximumNumberOfTouches = 1
      openPan.gestureRecognizerShouldBegin = (recognizer, view) => {
        if (openRef.current) return false
        const route = activeRouteRef.current
        if (!route || !SIDEBAR_GESTURE_ROUTES.includes(route)) return false
        // The ancestor recognizer wins over horizontal children, so let
        // them keep swipes that begin in their bounds. The zone test
        // runs on the reconstructed touch start: Android reports the
        // current MOVE location here, and its drift could carry a swipe
        // that began inside the zone past its top/bottom edge.
        const translation = recognizer.translation(view)
        const location = recognizer.locationInAttachedView()
        const startY = sidebarGestureStartY(location.y, translation.y)
        try {
          const hostFrame = view.getFrameInWindow()
          const windowStartX = hostFrame.x + (location.x - translation.x)
          const windowStartY = hostFrame.y + startY
          if (isPointInSidebarExclusion(windowStartX, windowStartY)) return false
        } catch {
          // Skip dynamic exclusion if the host frame is unavailable.
        }
        const contentTop = insetsTopRef.current + 64
        const carouselBottom = movimientosCarouselExclusionBottom(
          typographyRef.current,
          spacingRef.current,
        )
        if (isInSidebarGestureExclusion(route, startY, contentTop, carouselBottom)) return false
        const velocity = recognizer.velocity(view)
        return shouldBeginSidebarOpen(translation.x, translation.y, velocity.x, velocity.y)
      }
      const cancelDrag = () => {
        lastDragEndAtRef.current = Date.now()
        const panel = panelRef.current
        const backdrop = backdropRef.current
        const host = hostRef.current
        const { curve, surfaceExit } = motionRef.current
        if (panel) {
          panel
            .animate(surfaceExit, curve, () => {
              panel.setTranslation(-widthRef.current, 0, SIDEBAR_Z)
              if (backdrop) backdrop.opacity = 0
            })
            .startAnimation()
        }
        if (host) {
          host
            .animate(surfaceExit, curve, () => {
              host.setScale(1, 1, 1)
            })
            .startAnimation()
        }
        if (backdrop) {
          backdrop
            .animate(surfaceExit, curve, () => {
              backdrop.setScale(1, 1, 1)
            })
            .startAnimation()
        }
        if (dragTimerRef.current) clearTimeout(dragTimerRef.current)
        dragTimerRef.current = setTimeout(
          () => {
            dragTimerRef.current = null
            draggingRef.current = false
            needsEnterResetRef.current = !hasBeenVisibleRef.current
            setBackdropImage(undefined)
            setMounted(false)
          },
          surfaceExit * 1000 + UNMOUNT_GRACE_MS,
        )
      }
      openPan.onPan = (recognizer, view) => {
        if (openRef.current) return
        const translation = recognizer.translation(view)
        if (
          recognizer.state === GestureRecognizerState.Began ||
          recognizer.state === GestureRecognizerState.Changed
        ) {
          if (recognizer.state === GestureRecognizerState.Began) {
            // Exact touch-down x: the pan only wakes after touchSlop, so the
            // location alone is already offset. Arm only on Began (the
            // recognizer never reaches Changed without it): a cancel's unmount
            // timer may flip draggingRef mid-gesture, and that must not
            // re-arm the ramp under the finger.
            dragStartXRef.current = recognizer.locationInAttachedView().x - translation.x
            openRamp.reset(sidebarOpenRampTuning(dragStartXRef.current, widthRef.current))
          }
          if (!draggingRef.current) beginDrag()
          const panel = panelRef.current
          if (!panel) return
          const width = widthRef.current
          const progress = openProgress(translation.x)
          // Ticks only when a band is crossed (never per frame); the detent
          // lands when the finger reaches the commit point.
          openRamp.update(sidebarOpenRampProgress(translation.x, dragStartXRef.current, width))
          // Ease-out mirror of the close preview: the panel leads the finger
          // and decelerates into a cap 10% short of fully open, so the last
          // stretch feels like a magnetic limit and the release spring covers
          // the rest. The open drag maps finger travel 1:1 so that cap lands
          // exactly when the finger reaches the edge. Backdrop opacity and
          // content scale follow the same fraction so the three surfaces agree.
          const fraction = sidebarOpenPanelFraction(progress)
          panel.setTranslation(sidebarOpenPreviewTranslationX(progress, width), 0, SIDEBAR_Z)
          const backdrop = backdropRef.current
          if (backdrop) backdrop.opacity = fraction
          const scale = 1 - (1 - SUBTLE_CONTENT_ZOOM) * fraction
          view.setScale(scale, scale, 1)
          if (backdrop) backdrop.setScale(scale, scale, 1)
          return
        }
        if (recognizer.state === GestureRecognizerState.Ended) {
          lastDragEndAtRef.current = Date.now()
          const velocity = recognizer.velocity(view)
          const finalProgress = openProgress(translation.x)
          // The release frame may be the one that crosses the commit point.
          openRamp.update(
            sidebarOpenRampProgress(translation.x, dragStartXRef.current, widthRef.current),
          )
          // The detent already confirmed the crossing; only flings that commit
          // on velocity alone need the release cue. Never carry the latch into
          // the next gesture (a recognizer can begin on Changed after a cancel
          // and skip the Began reset).
          const detented = openRamp.didDetent()
          openRamp.reset()
          if (
            detented ||
            finalProgress >= SIDEBAR_COMMIT_PROGRESS ||
            velocity.x > OPEN_VELOCITY_X
          ) {
            openSidebar({ haptic: !detented })
            draggingRef.current = false
          } else {
            cancelDrag()
          }
          return
        }
        if (
          recognizer.state === GestureRecognizerState.Cancelled ||
          recognizer.state === GestureRecognizerState.Failed
        ) {
          openRamp.reset()
          cancelDrag()
        }
      }
    } catch {
      // The renderer can release the recognizer between creation and setup.
    }
    try {
      closePan.minimumNumberOfTouches = 1
      closePan.maximumNumberOfTouches = 1
      closePan.gestureRecognizerShouldBegin = (recognizer, view) => {
        if (!openRef.current) return false
        const translation = recognizer.translation(view)
        const velocity = recognizer.velocity(view)
        return shouldBeginSidebarClose(translation.x, translation.y, velocity.x, velocity.y)
      }
      closePan.onPan = (recognizer, view) => {
        const panel = panelRef.current
        if (!panel) return
        // The system predictive-back drive owns the panel while its gesture
        // is in flight; this pan only sees the edge touch as a cancel. Drop
        // any latch so the next close starts clean.
        if (predictiveActiveRef.current) {
          closeRamp.reset()
          return
        }
        const translation = recognizer.translation(view)
        if (
          recognizer.state === GestureRecognizerState.Began ||
          recognizer.state === GestureRecognizerState.Changed
        ) {
          if (recognizer.state === GestureRecognizerState.Began) {
            // Exact touch-down x (see the open pan) plus tuning for this
            // grab's travel to the commit point.
            dragStartXRef.current = recognizer.locationInAttachedView().x - translation.x
            closeRamp.reset(sidebarCloseRampTuning(dragStartXRef.current, widthRef.current))
            stopSurfaceAnimators()
          }
          // Preview drive (peek max 25% eased, content follows raw progress);
          // shared with the system predictive-back path above. The ramp ticks
          // over a window of at most SIDEBAR_HAPTIC_RAMP_TRAVEL points and
          // detents exactly at the commit point.
          const progress = closeProgress(translation.x)
          closeRamp.update(
            sidebarCloseRampProgress(translation.x, dragStartXRef.current, widthRef.current),
          )
          applySidebarCloseProgress(progress)
          return
        }
        if (recognizer.state === GestureRecognizerState.Ended) {
          lastDragEndAtRef.current = Date.now()
          const velocity = recognizer.velocity(view)
          const finalProgress = closeProgress(translation.x)
          // The release frame may be the one that crosses the commit point.
          closeRamp.update(
            sidebarCloseRampProgress(translation.x, dragStartXRef.current, widthRef.current),
          )
          const detented = closeRamp.didDetent()
          closeRamp.reset()
          if (
            detented ||
            finalProgress >= SIDEBAR_COMMIT_PROGRESS ||
            velocity.x < CLOSE_VELOCITY_X
          ) {
            closeSidebar({ haptic: !detented })
          } else {
            springSidebarBack()
          }
          return
        }
        if (
          recognizer.state === GestureRecognizerState.Cancelled ||
          recognizer.state === GestureRecognizerState.Failed
        ) {
          lastDragEndAtRef.current = Date.now()
          closeRamp.reset()
          springSidebarBack()
        }
      }
    } catch {
      // The renderer can release the recognizer between creation and setup.
    }
    return () => {
      try {
        openPan.dispose()
      } catch {
        // Already released by the renderer.
      }
      try {
        closePan.dispose()
      } catch {
        // Already released by the renderer.
      }
      try {
        tapClose.dispose()
      } catch {
        // Already released by the renderer.
      }
    }
  }, [
    openPan,
    closePan,
    openRamp,
    openSidebar,
    tapClose,
    closeRamp,
    beginDrag,
    closeSidebar,
    applySidebarCloseProgress,
    springSidebarBack,
    stopSurfaceAnimators,
  ])

  const summary = mounted ? getSidebarSummary() : null
  const pending =
    summary?.pendingItems.filter((item) => item.kind !== 'inbox' && item.kind !== 'receipts') ?? []

  return (
    <AppSidebarContext.Provider value={contextValue}>
      <SidebarSummaryBridge inputsRef={summaryInputsRef} />
      {/* Icon warmup strip: mounted on-screen under the host (the opaque
          tab screens cover it) so every row icon loads into the image
          cache at startup; the first sidebar open then hits cache. */}
      {iconsWarmed && Platform.OS !== 'ios' ? (
        <View
          isUserInteractionEnabled={false}
          layout={{ position: 'absolute', top: 0, left: 0, flexDirection: 'row' }}
        >
          {SIDEBAR_ICON_NAMES.map((name) => (
            <Icon key={name} name={name} resizeMode="contain" layout={{ width: 26, height: 26 }} />
          ))}
        </View>
      ) : null}
      <View
        ref={hostRef}
        gestureRecognizers={adaptive ? undefined : openRecognizers}
        layout={{ flex: 1 }}
      >
        {children}
      </View>
      {/* Static full-screen backdrop: it never moves, so the blur/tint is
          rasterised once and only its opacity animates (compositor-only
          cost). The panel slides above it. */}
      {mounted ? (
        isLiquidGlassSupported ? (
          <View
            ref={backdropRef}
            isUserInteractionEnabled={false}
            // Oversized by 24dp per side: at the 0.96 zoom the scaled
            // backdrop still covers every edge (no uncovered strip).
            layout={{ position: 'absolute', top: -24, bottom: -24, left: -24, right: -24 }}
          >
            <LiquidGlassView
              layout={{ flex: 1 }}
              colorScheme={scheme}
              tintColor={`${colors.surface}99`}
            />
          </View>
        ) : (
          <View
            ref={backdropRef}
            isUserInteractionEnabled={false}
            layout={{ position: 'absolute', top: -24, bottom: -24, left: -24, right: -24 }}
            style={{ background: `${colors.background}F2` }}
          >
            {backdropImage ? (
              <View layout={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}>
                <Image image={backdropImage} resizeMode="cover" layout={{ flex: 1 }} />
              </View>
            ) : null}
          </View>
        )
      ) : null}
      {mounted || panelWarmed ? (
        <View
          ref={panelRef}
          gestureRecognizers={closeRecognizers}
          isUserInteractionEnabled={open}
          layout={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            right: 0,
          }}
        >
          <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false}>
            <ScrollViewContent
              key={contentEpoch}
              layout={{
                paddingTop:
                  insets.top + (adaptive ? spacing.lg : 2 * (SIDEBAR_ROW_HEIGHT + SIDEBAR_ROW_GAP)),
                paddingBottom: insets.bottom + SIDEBAR_ROW_HEIGHT + 2 * spacing.lg,
                paddingLeft: spacing.xs + (adaptive ? insets.left : 0),
                paddingRight: spacing.xs + (adaptive ? insets.right : 0),
                gap: SIDEBAR_ROW_GAP,
              }}
            >
              {summary ? <SidebarSummarySection summary={summary} onNavigate={openTarget} /> : null}
              {SIDEBAR_GROUPS.map((group) => (
                <View key={group.title} layout={{ gap: SIDEBAR_ROW_GAP }}>
                  <SidebarHeading title={group.title} />
                  {group.destinations.map((destination) => (
                    <SidebarRow
                      key={destination.id}
                      destination={destination}
                      count={
                        destination.id === 'inbox'
                          ? summaryInputsRef.current?.inboxPendingCount
                          : destination.id === 'receipts'
                            ? summaryInputsRef.current?.receiptsOpenCount
                            : undefined
                      }
                      onPress={() => openTarget(destination.target)}
                    />
                  ))}
                </View>
              ))}
              {pending.length > 0 ? <SidebarHeading title="Pendientes" /> : null}
              {pending.map((item) => (
                <SidebarPendingRow
                  key={item.id}
                  item={item}
                  onPress={() => openTarget(item.target)}
                />
              ))}
            </ScrollViewContent>
          </ScrollView>
          <View
            isUserInteractionEnabled={false}
            layout={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: insets.bottom + SIDEBAR_ROW_HEIGHT + 2 * spacing.xl,
            }}
            style={{
              background: {
                type: 'linear-gradient',
                colors: [
                  `${colors.backgroundFade}00`,
                  `${colors.backgroundFade}99`,
                  `${colors.backgroundFade}E6`,
                ],
                locations: [0, 0.62, 1],
                start: { x: 0.5, y: 0 },
                end: { x: 0.5, y: 1 },
              },
            }}
          />
          <View
            layout={{
              position: 'absolute',
              right: insets.right + spacing.pageMargin,
              bottom: insets.bottom + spacing.lg,
            }}
          >
            <SidebarRow
              destination={SIDEBAR_PROFILE}
              onPress={() => openTarget(SIDEBAR_PROFILE.target)}
            />
          </View>
        </View>
      ) : null}
    </AppSidebarContext.Provider>
  )
}

/**
 * Publishes the latest summary inputs into the provider ref. Kept as its
 * own subscribed component so `AppSidebarProvider` itself does not
 * re-render on every financial state change — only this leaf does, and it
 * renders nothing. This hard-couples the provider to `FinancialStoreProvider`,
 * `InboxProvider` and `ReceiptProvider` (the selectors throw without
 * them); the only mount site, in `RootNavigator`, is always inside all
 * three. Publishing only refreshes the ref object — the derivations run
 * lazily in `resolveSidebarSummary` when the mounted section reads them.
 */
function SidebarSummaryBridge({
  inputsRef,
  permanent = false,
}: {
  inputsRef: { current: SidebarSummaryInputs | null }
  permanent?: boolean
}) {
  const sidebar = useAppSidebar()
  const cache = useRef<SidebarSummaryCacheEntry | null>(null)
  const state = useFinancialState()
  const projection = useProjection()
  const cycle = usePayCycle()
  const todayISO = useTodayISO()
  const preferences = useFinancialPreferences()
  const budgets = useBudgets()
  const inbox = useInbox()
  const receipts = useReceipts()
  inputsRef.current = state.initialized
    ? {
        state,
        events: projection.timelineEvents,
        cycle,
        todayISO,
        budgets,
        closingsSeen: preferences.closingsSeen,
        inboxPendingCount: inbox.pendingCount,
        receiptsOpenCount: receipts.openCount,
      }
    : null
  if (!permanent || !sidebar) return null
  const inputs = inputsRef.current
  const pending = inputs
    ? resolveSidebarSummary(cache, inputs).pendingItems.filter(
        (item) => item.kind !== 'inbox' && item.kind !== 'receipts',
      )
    : []
  return (
    <AppSidebarContext.Provider value={{ ...sidebar, open: true }}>
      {SIDEBAR_GROUPS.map((group) => (
        <View key={group.title}>
          <SidebarHeading title={group.title} permanent />
          {group.destinations.map((destination) => (
            <SidebarRow
              permanent
              key={destination.id}
              destination={destination}
              count={
                destination.id === 'inbox'
                  ? inbox.pendingCount
                  : destination.id === 'receipts'
                    ? receipts.openCount
                    : 0
              }
              onPress={() => {
                hapticSelection()
                sidebar.navigateTo(destination.target)
              }}
            />
          ))}
        </View>
      ))}
      {pending.length > 0 ? <SidebarHeading title="Pendientes" permanent /> : null}
      {pending.map((item) => (
        <SidebarPendingRow
          permanent
          key={item.id}
          item={item}
          onPress={() => {
            hapticSelection()
            sidebar.navigateTo(item.target)
          }}
        />
      ))}
    </AppSidebarContext.Provider>
  )
}

export function PermanentSidebarLinks() {
  const inputsRef = useRef<SidebarSummaryInputs | null>(null)
  return <SidebarSummaryBridge inputsRef={inputsRef} permanent />
}

export function PermanentSidebarProfile() {
  const sidebar = useAppSidebar()
  if (!sidebar) return null
  return (
    <SidebarRow
      permanent
      destination={SIDEBAR_PROFILE}
      onPress={() => {
        hapticSelection()
        sidebar.navigateTo(SIDEBAR_PROFILE.target)
      }}
    />
  )
}

function SidebarHeading({ title, permanent = false }: { title: string; permanent?: boolean }) {
  const { colors, spacing, typography } = useTheme()
  return (
    <View
      layout={{
        marginHorizontal: permanent ? spacing.lg : SIDEBAR_ROW_INSET,
        marginTop: spacing.md,
        gap: spacing.md,
        paddingBottom: spacing.xs,
      }}
    >
      <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
      <Text {...typography.labelMd} color={colors.onSurfaceVariant}>
        {title}
      </Text>
    </View>
  )
}

function SidebarSummarySection({
  summary,
  onNavigate,
}: {
  summary: SidebarSummary
  onNavigate: (target: SidebarDestinationTarget) => void
}) {
  const { colors } = useTheme()
  const { safe, nextCommitment: next, payday } = summary
  const paydayAmount = payday.amount > 0 ? ` · ${formatCOP(payday.amount)}` : ''
  const lines: {
    id: 'spend' | 'next' | 'payday'
    text: string
    target: SidebarDestinationTarget
  }[] = [
    {
      id: 'spend',
      text:
        safe.source === 'estimated'
          ? `Saldo actual · ${formatCOP(safe.totalBalance)}`
          : safe.status === 'short'
            ? `Te faltan ${formatCOP(Math.abs(safe.available))} para cubrir tus pagos`
            : safe.daysUntilNextPayday <= 1
              ? `Disponible para hoy · ${formatCOP(safe.available)}`
              : `Puedes gastar ${formatCOP(Math.max(0, safe.perDay))} al día`,
      target: { kind: 'tab', tab: 'HoyTab' },
    },
  ]
  if (next !== null) {
    lines.push({
      id: 'next',
      text: `Próximo: ${next.title} · ${formatCOP(next.amount)} · ${formatSpanishDate(next.dateISO, 'short')}`,
      target: { kind: 'movement', key: next.key },
    })
  }
  if (safe.source !== 'estimated')
    lines.push({
      id: 'payday',
      text:
        payday.daysUntil <= 0
          ? `Hoy te pagan${paydayAmount}`
          : `Te pagan en ${payday.daysUntil}${payday.daysUntil === 1 ? ' día' : ' días'}${paydayAmount}`,
      target: { kind: 'tab', tab: 'HoyTab' },
    })
  const spendTint =
    safe.source === 'estimated'
      ? safe.totalBalance < 0
        ? colors.error
        : colors.primary
      : safe.status === 'short'
        ? colors.error
        : safe.status === 'tight'
          ? colors.warning
          : colors.primary
  return (
    <View layout={{ gap: SIDEBAR_ROW_GAP }}>
      {lines.map((line) => (
        <SidebarResumenRow
          key={line.id}
          icon={RESUMEN_ICON_BY_ID[line.id]}
          text={line.text}
          emphasis={line.id === 'spend'}
          tint={line.id === 'spend' ? spendTint : colors.onSurfaceVariant}
          alert={line.id === 'spend' && safe.status === 'short'}
          onPress={() => onNavigate(line.target)}
        />
      ))}
    </View>
  )
}

function SidebarResumenRow({
  icon,
  text,
  emphasis,
  tint,
  alert,
  onPress,
}: {
  icon: IconName
  text: string
  emphasis: boolean
  tint: string
  alert: boolean
  onPress: () => void
}) {
  const { colors, spacing, typography } = useTheme()
  const sidebarOpen = useAppSidebar()?.open ?? true
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress, pressedScale: 0.985 })
  useAccessibility(viewRef, text, 'button', sidebarOpen, false, onPress)
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        alignSelf: 'stretch',
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.lg,
        minHeight: 44,
        paddingLeft: SIDEBAR_ROW_INSET,
        paddingRight: SIDEBAR_ROW_INSET,
        paddingVertical: spacing.xs,
      }}
    >
      <Icon
        name={icon}
        resizeMode="contain"
        layout={{ width: 26, height: 26 }}
        style={{ tintColor: tint }}
      />
      <Text
        layout={{ flex: 1 }}
        color={alert ? colors.error : emphasis ? colors.onSurface : colors.onSurfaceVariant}
        fontSize={emphasis ? typography.titleMd.fontSize : typography.bodyMd.fontSize}
        lineHeight={emphasis ? typography.titleMd.lineHeight : typography.bodyMd.lineHeight}
        fontWeight={emphasis ? 'semibold' : typography.bodyMd.fontWeight}
      >
        {text}
      </Text>
    </View>
  )
}

function SidebarPendingRow({
  item,
  onPress,
  permanent = false,
}: {
  item: SidebarPendingItem
  onPress: () => void
  permanent?: boolean
}) {
  const { colors, spacing, typography } = useTheme()
  const sidebarOpen = useAppSidebar()?.open ?? true
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress, pressedScale: 0.985 })
  useAccessibility(
    viewRef,
    `${item.title}. ${item.subtitle}`,
    'button',
    sidebarOpen,
    false,
    onPress,
  )
  const alert = item.kind === 'overdue'
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        alignSelf: 'stretch',
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.lg,
        minHeight: 56,
        paddingHorizontal: permanent ? spacing.lg : SIDEBAR_ROW_INSET,
        paddingVertical: spacing.md,
      }}
    >
      <Icon
        name={PENDING_ICON_BY_KIND[item.kind]}
        resizeMode="contain"
        layout={permanent ? { width: 22, height: 22 } : { width: 26, height: 26 }}
        style={{ tintColor: alert ? colors.error : colors.onSurfaceVariant }}
      />
      <View layout={{ gap: spacing.xs, flexShrink: 1 }}>
        <Text
          color={alert ? colors.error : colors.onSurface}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
          fontWeight="semibold"
        >
          {item.title}
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
        >
          {item.subtitle}
        </Text>
      </View>
    </View>
  )
}

interface SidebarRowProps {
  permanent?: boolean
  destination: SidebarDestination
  count?: number
  onPress: () => void
}

function SidebarRow({ destination, count = 0, onPress, permanent = false }: SidebarRowProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const activeVehicle = useActiveVehicle()
  const isProfile = destination.id === SIDEBAR_PROFILE.id
  const isVehicle = destination.id === 'moto'
  const label = isVehicle
    ? activeVehicle
      ? activeVehicle.kind === 'carro'
        ? 'Mi carro'
        : 'Mi moto'
      : 'Mi vehículo'
    : destination.label
  const icon = isVehicle && activeVehicle?.kind === 'carro' ? 'car' : destination.icon
  const sidebar = useAppSidebar()
  const sidebarOpen = sidebar?.open ?? true
  const selected = sidebar?.activeRoute != null && sidebar.activeRoute === destination.activeRoute
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress,
    pressedScale: 0.985,
  })
  useAccessibility(
    viewRef,
    `${label}${count > 0 ? `, ${count} por revisar` : ''}${selected ? ', seleccionada' : ''}`,
    'button',
    permanent || sidebarOpen,
    false,
    onPress,
  )
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        // Full-width rows so the whole line is tappable; the profile pill
        // keeps its intrinsic width. The inset keeps icons/labels aligned.
        alignSelf: isProfile && !permanent ? 'flex-start' : 'stretch',
        flexDirection: 'row',
        alignItems: 'center',
        gap: isProfile && !permanent ? spacing.sm : spacing.lg,
        minHeight: permanent ? 44 : SIDEBAR_ROW_HEIGHT,
        paddingLeft: permanent || isProfile ? spacing.lg : SIDEBAR_ROW_INSET,
        paddingRight: permanent || isProfile ? spacing.lg : SIDEBAR_ROW_INSET,
        paddingVertical: spacing.sm,
      }}
      style={
        isProfile
          ? { background: colors.primaryContainer, cornerRadius: radii.full }
          : selected
            ? { background: colors.surfaceContainerHigh, cornerRadius: radii.lg }
            : undefined
      }
    >
      <Icon
        name={icon}
        filled={selected}
        resizeMode="contain"
        layout={permanent ? { width: 22, height: 22 } : { width: 26, height: 26 }}
        style={{ tintColor: isProfile ? colors.onPrimaryContainer : colors.primary }}
      />
      <Text
        layout={count > 0 ? { flex: 1 } : { flexShrink: 1 }}
        color={isProfile ? colors.onPrimaryContainer : colors.onSurface}
        fontSize={permanent ? typography.titleMd.fontSize : typography.bodyLg.fontSize}
        lineHeight={permanent ? typography.titleMd.lineHeight : typography.bodyLg.lineHeight}
        fontWeight="medium"
      >
        {label}
      </Text>
      {count > 0 ? (
        <Badge
          tone="primary"
          size="sm"
          label={String(count)}
          layout={{ minWidth: 36, alignSelf: 'center', alignItems: 'center', flexShrink: 0 }}
        />
      ) : null}
    </View>
  )
}
