import { QuickAddOverlay } from 'app-quickaddoverlay'
import { createStackNavigator, NavigationContainer } from 'nitro-ui-navigation'
import {
  Image,
  TapGestureRecognizer,
  useRootContext,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ApplyTheme } from '../App'
import { icons } from '../assets/icons'
import { AppKeyboardInsetProvider, Button } from '../components/ui'
import { QUICK_ADD_ACTIONS, type QuickAddActionId, QuickAddRow } from '../components/ui/QuickAddFab'
import type { RootStackParamList } from '../navigation/types'
import { DeudaFormSheet } from '../screens/debts/DeudaFormSheet'
import { PorCobrarFormSheet } from '../screens/debts/PorCobrarFormSheet'
import { MovimientoFormSheet } from '../screens/movements/MovimientoFormSheet'
import { TransferirBolsillosSheet } from '../screens/movements/TransferirBolsillosSheet'
import { FinancialStoreProvider } from '../state/FinancialStore'
import { RecurrenceProvider } from '../state/RecurrenceStore'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../theme/tokens'

type OverlayParamList = RootStackParamList & { QuickAddOverlayHome: undefined }

const Overlay = createStackNavigator<OverlayParamList>()

const sheetOptions = {
  headerShown: false,
  sheetAllowedDetents: [0.9, 1],
  sheetInitialDetentIndex: 'last' as const,
  sheetGrabberVisible: true,
}

const CARD_WIDTH = 268
const CORNER_SIZE = 56
const CORNER_RADIUS = CORNER_SIZE / 2
const CARD_INSET = 8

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
  onClose: () => void
  onSelect: (id: QuickAddActionId) => void
}

function QuickAddOverlayHome({ anchorRaw, hidden, onClose, onSelect }: QuickAddOverlayHomeProps) {
  const { colors, isDark, motion, radii, spacing } = useTheme()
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

  const horizontal = hasAnchor
    ? isRight
      ? { right: Math.max(CARD_INSET, rootWidth - (anchorX + CORNER_RADIUS + CARD_INSET)) }
      : { left: Math.max(CARD_INSET, anchorX - CORNER_RADIUS - CARD_INSET) }
    : { right: spacing.pageMargin }
  const vertical = hasAnchor
    ? onTop
      ? { top: Math.max(CARD_INSET, anchorY - CORNER_RADIUS - CARD_INSET) }
      : { bottom: Math.max(CARD_INSET, rootHeight - (anchorY + CORNER_RADIUS + CARD_INSET)) }
    : { bottom: Math.max(insets.bottom, spacing.pageMargin) }

  const cornerLayout = {
    position: 'absolute' as const,
    width: CORNER_SIZE,
    height: CORNER_SIZE,
    // Absolute children lay out inside the card's padding, which already pro-
    // vides the 8 dp inset from the visible edge.
    right: isRight ? 0 : undefined,
    left: isRight ? undefined : 0,
    top: onTop ? 0 : undefined,
    bottom: onTop ? undefined : 0,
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

      <View
        ref={cardRef}
        isUserInteractionEnabled
        layout={{
          position: 'absolute',
          width: CARD_WIDTH,
          padding: spacing.sm,
          gap: 2,
          ...horizontal,
          ...vertical,
          ...hairlineBorderLayout(1),
        }}
        style={{
          background: colors.surface,
          cornerRadius: radii['2xl'],
          ...hairlineBorderStyle(colors, colors.outlineVariant),
        }}
      >
        {onTop ? <View layout={{ height: CORNER_SIZE, marginBottom: spacing.xs }} /> : null}

        {QUICK_ADD_ACTIONS.map((action, index) => (
          <QuickAddRow
            key={action.id}
            label={action.label}
            icon={action.icon}
            index={index}
            onPress={() => onSelect(action.id)}
          />
        ))}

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
            <Image
              image={icons.close}
              resizeMode="contain"
              layout={{ width: 20, height: 20 }}
              style={{ tintColor: colors.onSurface }}
            />
          }
          onPress={onClose}
        />
      </View>
    </View>
  )
}

export function QuickAddOverlayApp() {
  const control = useMemo(() => new QuickAddOverlay(), [])
  const anchorRaw = useMemo(() => control.getAnchor(), [control])
  const openedFormRef = useRef(false)
  const [menuHidden, setMenuHidden] = useState(false)

  useEffect(() => {
    control.notifyOverlayReady()
  }, [control])

  return (
    <FinancialStoreProvider>
      <RecurrenceProvider>
        <AppKeyboardInsetProvider>
          <ApplyTheme />
          <NavigationContainer
            onStateChange={(state) => {
              if (!state) return
              const hasForm = state.routes.some((route) => route.name !== 'QuickAddOverlayHome')
              if (hasForm) {
                openedFormRef.current = true
                return
              }
              if (openedFormRef.current) control.finishOverlay()
            }}
          >
            <Overlay.Navigator screenOptions={{ headerShown: false }}>
              <Overlay.Screen
                name="QuickAddOverlayHome"
                options={{ onAndroidBackPress: () => control.finishOverlay() }}
              >
                {({ navigation }) => (
                  <QuickAddOverlayHome
                    anchorRaw={anchorRaw}
                    hidden={menuHidden}
                    onClose={() => control.finishOverlay()}
                    onSelect={(id) => {
                      setMenuHidden(true)
                      switch (id) {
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
        </AppKeyboardInsetProvider>
      </RecurrenceProvider>
    </FinancialStoreProvider>
  )
}
