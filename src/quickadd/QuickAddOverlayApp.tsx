import { QuickAddOverlay } from 'app-quickaddoverlay'
import { createStackNavigator, NavigationContainer } from 'nitro-ui-navigation'
import {
  ScrollView,
  ScrollViewContent,
  TapGestureRecognizer,
  useRootContext,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../assets/icons'
import { AppKeyboardInsetProvider, Button } from '../components/ui'
import { AdaptiveLayoutProvider, useAdaptiveLayout } from '../components/ui/Adaptive'
import {
  QUICK_ADD_ACTIONS,
  type QuickAddActionId,
  QuickAddMenuSurface,
  QuickAddRow,
} from '../components/ui/QuickAddFab'
import { otherProfile, type ProfileId } from '../domain/profiles'
import type { RootStackParamList } from '../navigation/types'
import { DeudaFormSheet } from '../screens/debts/DeudaFormSheet'
import { PorCobrarFormSheet } from '../screens/debts/PorCobrarFormSheet'
import { MovimientoFormSheet } from '../screens/movements/MovimientoFormSheet'
import { TransferirBolsillosSheet } from '../screens/movements/TransferirBolsillosSheet'
import { FinancialStoreProvider } from '../state/FinancialStore'
import { useFinancialActions } from '../state/financialSelectors'
import {
  ProfileStoreProvider,
  useActiveProfileId,
  useProfileActions,
  useProfileLabel,
  useProfileRegistry,
} from '../state/ProfileStore'
import { createMMKVStore } from '../storage/kv'
import { createProfileScopedStore, DEFAULT_PROFILE_KNOWN_KEYS } from '../storage/profileRepository'
import { ApplyTheme } from '../theme/ApplyTheme'
import { radii, ThemeProfileProvider, useTheme } from '../theme/tokens'

type OverlayParamList = RootStackParamList & { QuickAddOverlayHome: undefined }

const Overlay = createStackNavigator<OverlayParamList>()

const sheetOptions = {
  headerShown: false,
  sheetGrabberVisible: true,
  sheetCornerRadius: radii['2xl'],
}

const CARD_WIDTH = 268
/** The bubble floats over other apps, so it hides almost all of the backdrop. */
const BUBBLE_SURFACE_ALPHA = 'F2'
const CORNER_SIZE = 56
const CORNER_RADIUS = CORNER_SIZE / 2

interface BubbleAnchor {
  x?: number
  y?: number
  size?: number
  screenWidth?: number
  screenHeight?: number
  edge?: 'left' | 'right'
}

interface QuickAddOverlayHomeProps {
  anchorRaw: string
  hidden: boolean
  exiting: boolean
  selectedProfile: ProfileId
  onToggleProfile: () => void
  onClose: () => void
  onSelect: (id: QuickAddActionId) => void
}

function QuickAddOverlayHome({
  anchorRaw,
  hidden,
  exiting,
  selectedProfile,
  onToggleProfile,
  onClose,
  onSelect,
}: QuickAddOverlayHomeProps) {
  const { colors, isDark, motion, spacing } = useTheme()
  const { hasBothProfiles } = useProfileRegistry()
  const activeProfileLabel = useProfileLabel(selectedProfile)
  const targetProfile = otherProfile(selectedProfile)
  const targetProfileLabel = useProfileLabel(targetProfile)
  const insets = useSafeAreaInsets()
  const rootContext = useRootContext()
  const [anchor] = useState<BubbleAnchor>(() => {
    try {
      return JSON.parse(anchorRaw) as BubbleAnchor
    } catch {
      return {}
    }
  })
  const [backdropTap] = useState(() => new TapGestureRecognizer())
  const backdropRecognizers = useMemo(() => [backdropTap], [backdropTap])
  const cardRef = useRef<ViewRef | null>(null)
  const scrimRef = useRef<ViewRef | null>(null)

  useEffect(() => {
    backdropTap.onTap = onClose
  }, [backdropTap, onClose])

  useEffect(() => {
    return () => backdropTap.dispose()
  }, [backdropTap])

  const { adaptive, usableWidth, usableHeight } = useAdaptiveLayout()
  const frame = rootContext.view.getFrame()
  // The anchor and the menu share the same edge-to-edge root coordinates.
  const rootWidth = frame.width || anchor.screenWidth || 0
  const rootHeight = frame.height || anchor.screenHeight || 0
  const anchorX = anchor.x ?? 0
  const anchorY = anchor.y ?? 0
  const hasAnchor = typeof anchor.x === 'number' && typeof anchor.y === 'number'
  const isRight = anchor.edge !== 'left'
  const opensBelow = hasAnchor && anchorY < rootHeight * 0.45
  const onTop = opensBelow
  const availableHeight = !hasAnchor
    ? usableHeight - spacing.pageMargin
    : onTop
      ? rootHeight - anchorY - insets.bottom
      : anchorY - insets.top
  const scrollMenu = adaptive || availableHeight < 448

  const cornerOffset = CORNER_RADIUS + spacing.sm
  const horizontal = hasAnchor
    ? isRight
      ? { right: Math.max(0, rootWidth - anchorX - cornerOffset) }
      : { left: Math.max(0, anchorX - cornerOffset) }
    : { right: spacing.pageMargin }
  const vertical = hasAnchor
    ? onTop
      ? { top: Math.max(0, anchorY - cornerOffset) }
      : { bottom: Math.max(0, rootHeight - anchorY - cornerOffset) }
    : { bottom: Math.max(insets.bottom, spacing.pageMargin) }

  const cornerLayout = {
    position: 'absolute' as const,
    width: CORNER_SIZE,
    height: CORNER_SIZE,
    right: isRight ? spacing.sm : undefined,
    left: isRight ? undefined : spacing.sm,
    top: onTop ? spacing.sm : undefined,
    bottom: onTop ? undefined : spacing.sm,
  }

  useLayoutEffect(() => {
    if (hidden) return
    const view = cardRef.current
    const scrim = scrimRef.current
    if (view) {
      view.opacity = 0
      view.setScale(0.9, 0.9, 1)
      view.setTranslation(isRight ? 10 : -10, onTop ? 16 : -16, 0)
      view
        .animateSpring(motion.surfaceEnter, 0.82, () => {
          view.setScale(1, 1, 1)
          view.setTranslation(0, 0, 0)
          view.opacity = 1
        })
        .startAnimation()
    }
    if (scrim) {
      scrim.opacity = 0
      scrim
        .animate(motion.surfaceEnter, motion.curve, () => {
          scrim.opacity = 1
        })
        .startAnimation()
    }
  }, [hidden, isRight, motion.curve, motion.surfaceEnter, onTop])

  useLayoutEffect(() => {
    if (hidden || !exiting) return
    const view = cardRef.current
    const scrim = scrimRef.current
    if (view) {
      view
        .animate(motion.surfaceExit, motion.curve, () => {
          view.setScale(0.94, 0.94, 1)
          view.setTranslation(isRight ? 10 : -10, onTop ? 16 : -16, 0)
          view.opacity = 0
        })
        .startAnimation()
    }
    if (scrim) {
      scrim
        .animate(motion.surfaceExit, motion.curve, () => {
          scrim.opacity = 0
        })
        .startAnimation()
    }
  }, [exiting, hidden, isRight, motion.curve, motion.surfaceExit, onTop])

  if (hidden) {
    // The form sheet is a native dialog; this scrim keeps the app behind it dimmed.
    return <View layout={{ flex: 1 }} style={{ background: isDark ? '#00000040' : '#00000018' }} />
  }

  return (
    <View layout={{ flex: 1 }}>
      <View
        ref={scrimRef}
        gestureRecognizers={backdropRecognizers}
        isUserInteractionEnabled
        layout={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
        style={{ background: isDark ? '#00000040' : '#00000018' }}
      />

      <QuickAddMenuSurface
        closeButtonSize={CORNER_SIZE}
        surfaceRef={cardRef}
        fill={scrollMenu}
        fallbackAlpha={BUBBLE_SURFACE_ALPHA}
        layout={{
          position: 'absolute',
          width: adaptive ? Math.min(CARD_WIDTH, usableWidth) : CARD_WIDTH,
          ...(adaptive
            ? {
                left: insets.left + Math.max(0, (usableWidth - CARD_WIDTH) / 2),
                top: insets.top + Math.max(0, (usableHeight - 448) / 2),
                height: Math.min(448, usableHeight),
              }
            : { ...horizontal, ...vertical, ...(scrollMenu ? { height: availableHeight } : {}) }),
        }}
      >
        {onTop ? <View layout={{ height: CORNER_SIZE, marginBottom: spacing.xs }} /> : null}

        {hasBothProfiles ? (
          <View layout={{ paddingHorizontal: spacing.xs, paddingBottom: spacing.xs }}>
            <Button
              title={`${activeProfileLabel} · Cambiar`}
              accessibilityLabel={`Perfil activo ${activeProfileLabel}. Toca para cambiar a ${targetProfileLabel}`}
              variant="tonal"
              size="sm"
              fullWidth
              leftIcon={
                <Icon
                  name={selectedProfile === 'business' ? 'briefcase' : 'user'}
                  resizeMode="contain"
                  layout={{ width: 16, height: 16 }}
                  style={{ tintColor: colors.onPrimaryContainer }}
                />
              }
              onPress={onToggleProfile}
            />
          </View>
        ) : null}

        <QuickAddRows scroll={scrollMenu}>
          {QUICK_ADD_ACTIONS.map((action, index) => (
            <QuickAddRow
              key={action.id}
              accessibilityIdentifier={`quick-add-${action.id}`}
              label={action.label}
              icon={action.icon}
              index={index}
              onPress={() => onSelect(action.id)}
            />
          ))}
        </QuickAddRows>
        {!onTop ? <View layout={{ height: CORNER_SIZE, marginTop: spacing.xs }} /> : null}

        <Button
          variant="subtle"
          accessibilityLabel="Cerrar menú de acciones"
          layout={cornerLayout}
          style={{
            background: colors.surfaceContainer,
            borderColor: colors.surfaceContainer,
          }}
          leftIcon={
            <Icon
              name="close"
              resizeMode="contain"
              layout={{ width: 20, height: 20 }}
              style={{ tintColor: colors.onSurface }}
            />
          }
          onPress={onClose}
        />
      </QuickAddMenuSurface>
    </View>
  )
}

function QuickAddRows({ scroll, children }: { scroll: boolean; children: React.ReactNode }) {
  const { spacing } = useTheme()
  if (!scroll) return <>{children}</>
  return (
    <ScrollView layout={{ flex: 1 }}>
      <ScrollViewContent layout={{ gap: spacing.xxs }}>{children}</ScrollViewContent>
    </ScrollView>
  )
}

type OverlayPhase = 'open' | 'closing' | 'choosing'

function QuickAddOverlayContent({
  control,
  anchorRaw,
  selectedProfile,
  onToggleProfile,
}: {
  control: QuickAddOverlay
  anchorRaw: string
  selectedProfile: ProfileId
  onToggleProfile: () => void
}) {
  const { motion } = useTheme()
  const { reloadFromStorage } = useFinancialActions()
  const { reloadProfileRegistry } = useProfileActions()
  useEffect(() => {
    control.setOnMainAppResumed(() => {
      reloadProfileRegistry()
      reloadFromStorage()
    })
    return () => control.clearOnMainAppResumed()
  }, [control, reloadFromStorage, reloadProfileRegistry])

  const openedFormRef = useRef(false)
  const finishedRef = useRef(false)
  const phaseRef = useRef<OverlayPhase>('open')
  const [phase, setPhase] = useState<OverlayPhase>('open')
  const [menuHidden, setMenuHidden] = useState(false)
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const actionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingActionRef = useRef<(() => void) | null>(null)

  const finishOnce = useCallback(() => {
    if (finishedRef.current) return
    finishedRef.current = true
    if (exitTimerRef.current !== null) {
      clearTimeout(exitTimerRef.current)
      exitTimerRef.current = null
    }
    if (actionTimerRef.current !== null) {
      clearTimeout(actionTimerRef.current)
      actionTimerRef.current = null
    }
    pendingActionRef.current = null
    control.finishOverlay()
  }, [control])

  const requestClose = useCallback(() => {
    if (phaseRef.current !== 'open') return
    phaseRef.current = 'closing'
    setPhase('closing')
    if (exitTimerRef.current !== null) clearTimeout(exitTimerRef.current)
    exitTimerRef.current = setTimeout(
      () => {
        exitTimerRef.current = null
        finishOnce()
      },
      motion.surfaceExit * 1000 + 30,
    )
  }, [finishOnce, motion.surfaceExit])

  const startAction = useCallback(
    (run: () => void) => {
      if (phaseRef.current !== 'open') return
      phaseRef.current = 'choosing'
      setPhase('choosing')
      pendingActionRef.current = run
      if (actionTimerRef.current !== null) clearTimeout(actionTimerRef.current)
      actionTimerRef.current = setTimeout(
        () => {
          actionTimerRef.current = null
          const action = pendingActionRef.current
          pendingActionRef.current = null
          if (!action) return
          setMenuHidden(true)
          action()
        },
        motion.surfaceExit * 1000 + 30,
      )
    },
    [motion.surfaceExit],
  )

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) clearTimeout(exitTimerRef.current)
      if (actionTimerRef.current !== null) clearTimeout(actionTimerRef.current)
    }
  }, [])

  return (
    <NavigationContainer
      onStateChange={(state) => {
        if (!state) return
        const hasForm = state.routes.some((route) => route.name !== 'QuickAddOverlayHome')
        if (hasForm) {
          openedFormRef.current = true
          return
        }
        if (openedFormRef.current) finishOnce()
      }}
    >
      <Overlay.Navigator screenOptions={{ headerShown: false }}>
        <Overlay.Screen name="QuickAddOverlayHome" options={{ onAndroidBackPress: requestClose }}>
          {({ navigation }) => (
            <QuickAddOverlayHome
              anchorRaw={anchorRaw}
              hidden={menuHidden}
              exiting={phase !== 'open'}
              selectedProfile={selectedProfile}
              onToggleProfile={onToggleProfile}
              onClose={requestClose}
              onSelect={(id) => {
                startAction(() => {
                  switch (id) {
                    case 'expense':
                    case 'income':
                      navigation.navigate('MovimientoFormSheet', { recordedKind: id })
                      break
                    case 'movement':
                      navigation.navigate('MovimientoFormSheet', {})
                      break
                    case 'debt':
                      navigation.navigate('DeudaFormSheet', {})
                      break
                    case 'receivable':
                      navigation.navigate('PorCobrarFormSheet', {})
                      break
                    case 'transfer':
                      navigation.navigate('TransferirBolsillosSheet')
                      break
                  }
                })
              }}
            />
          )}
        </Overlay.Screen>
        <Overlay.Screen
          name="MovimientoFormSheet"
          component={MovimientoFormSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Overlay.Screen
          name="DeudaFormSheet"
          component={DeudaFormSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Overlay.Screen
          name="PorCobrarFormSheet"
          component={PorCobrarFormSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Overlay.Screen
          name="TransferirBolsillosSheet"
          component={TransferirBolsillosSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
      </Overlay.Navigator>
    </NavigationContainer>
  )
}

function QuickAddOverlayScoped({
  control,
  anchorRaw,
  mainStore,
}: {
  control: QuickAddOverlay
  anchorRaw: string
  mainStore: ReturnType<typeof createMMKVStore>
}) {
  const activeProfile = useActiveProfileId()
  const [selectedProfile, setSelectedProfile] = useState<ProfileId>(activeProfile)
  useEffect(() => {
    setSelectedProfile(activeProfile)
  }, [activeProfile])
  const financialStore = useMemo(
    () => createProfileScopedStore(mainStore, selectedProfile, DEFAULT_PROFILE_KNOWN_KEYS),
    [mainStore, selectedProfile],
  )
  return (
    <ThemeProfileProvider profile={selectedProfile}>
      <FinancialStoreProvider
        key={selectedProfile}
        store={financialStore}
        computeProjections={false}
      >
        <AdaptiveLayoutProvider>
          <AppKeyboardInsetProvider>
            <ApplyTheme />
            <QuickAddOverlayContent
              control={control}
              anchorRaw={anchorRaw}
              selectedProfile={selectedProfile}
              onToggleProfile={() => setSelectedProfile((prev) => otherProfile(prev))}
            />
          </AppKeyboardInsetProvider>
        </AdaptiveLayoutProvider>
      </FinancialStoreProvider>
    </ThemeProfileProvider>
  )
}

export function QuickAddOverlayApp() {
  const control = useMemo(() => new QuickAddOverlay(), [])
  const anchorRaw = useMemo(() => control.getAnchor(), [control])
  const mainStore = useMemo(() => createMMKVStore('sanquincena.main'), [])

  useEffect(() => {
    control.notifyOverlayReady()
  }, [control])

  return (
    <ProfileStoreProvider store={mainStore}>
      <QuickAddOverlayScoped control={control} anchorRaw={anchorRaw} mainStore={mainStore} />
    </ProfileStoreProvider>
  )
}
