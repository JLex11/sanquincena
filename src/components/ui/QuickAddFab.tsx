import { Platform } from 'nitro-ui-core'
import { isLiquidGlassSupported, LiquidGlassView } from 'nitro-ui-glass'
import { useNavigation } from 'nitro-ui-navigation'
import {
  ScrollView,
  ScrollViewContent,
  TapGestureRecognizer,
  Text,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import {
  Fragment,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { attachLiveBlur } from '../../native/backdropBlur'
import { hapticImpact } from '../../native/haptics'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import {
  hairlineBorderLayout,
  hairlineBorderStyle,
  type LayoutProps,
  useTheme,
} from '../../theme/tokens'
import { useAdaptiveLayout } from './Adaptive'
import { Button } from './Button'
import { getFloatingBottomContentOffset, TAB_BAR_HEIGHT } from './FloatingHeader'
import { useAccessibility } from './useAccessibility'
import { usePressFeedback } from './usePressFeedback'

export const QUICK_ADD_FAB_SIZE = 56
export const QUICK_ADD_CONTENT_INSET = QUICK_ADD_FAB_SIZE + 12

export type QuickAddActionId =
  | 'expense'
  | 'income'
  | 'movement'
  | 'debt'
  | 'receivable'
  | 'transfer'
  | 'receipt'

export interface QuickAddActionDefinition {
  id: QuickAddActionId
  label: string
  icon: IconName
}

const expense = { id: 'expense', label: 'Gasté', icon: 'shoppingBag' } as const
const income = { id: 'income', label: 'Recibí', icon: 'wallet' } as const
const movement = { id: 'movement', label: 'Programar', icon: 'calendar' } as const
const debt = { id: 'debt', label: 'Nueva deuda', icon: 'debts' } as const
const receivable = { id: 'receivable', label: 'Me deben', icon: 'receivable' } as const
const transfer = { id: 'transfer', label: 'Registrar transferencia', icon: 'transfer' } as const

export const QUICK_ADD_ACTIONS = [expense, income, transfer, movement, debt, receivable] as const

export const QUICK_ADD_FAB_ACTIONS = [
  expense,
  income,
  { id: 'receipt', label: 'Escanear comprobante', icon: 'camera' },
  transfer,
  movement,
] as const satisfies ReadonlyArray<QuickAddActionDefinition>

interface QuickAddRowProps {
  label: string
  icon: IconName
  index: number
  onPress: () => void
  accessibilityIdentifier?: string
}

const ROW_ENTRANCE_STAGGER = 0.018
const MENU_WIDTH = 288

const MENU_GLASS_TINT = '99'
const MENU_BLUR_TINT = 'B8'
const MENU_FALLBACK_ALPHA = 'E6'
const TRANSPARENT_ALPHA = '00'
const MENU_BLUR_RADIUS = 18

interface QuickAddMenuSurfaceProps {
  surfaceRef: RefObject<ViewRef | null>
  layout: LayoutProps
  /** Fills an explicit-height surface so its scroll content can flex. */
  fill?: boolean
  /** Content behind the menu; Android samples it for the live blur. */
  blurSourceRef?: RefObject<ViewRef | null>
  /** Alpha suffix for the opaque-ish fallback surface, e.g. 'E6' or 'F2'. */
  fallbackAlpha?: string
  children: ReactNode
}

/**
 * Surface shared by the FAB menu and the Android bubble menu. The caller
 * owns the animated ViewRef; this only paints the material behind the rows
 * and keeps the hairline geometry identical in both branches.
 */
export function QuickAddMenuSurface({
  surfaceRef,
  layout,
  fill = false,
  blurSourceRef,
  fallbackAlpha = MENU_FALLBACK_ALPHA,
  children,
}: QuickAddMenuSurfaceProps) {
  const { colors, isDark, radii, scheme, spacing } = useTheme()
  const glass = isLiquidGlassSupported
  const cornerRadius = radii['2xl']
  const blurTargetRef = useRef<ViewRef | null>(null)
  const androidBlur = Platform.OS === 'android' && !glass && blurSourceRef !== undefined
  const backgroundLayout = {
    position: 'absolute' as const,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  }

  useLayoutEffect(() => {
    if (!androidBlur || !blurSourceRef) return
    const source = blurSourceRef.current
    const target = blurTargetRef.current
    if (!source || !target) return
    return attachLiveBlur(source, target, MENU_BLUR_RADIUS, cornerRadius, isDark)
  }, [androidBlur, blurSourceRef, cornerRadius, isDark])

  return (
    <View ref={surfaceRef} isUserInteractionEnabled layout={layout}>
      {glass ? (
        <LiquidGlassView
          effect="regular"
          interactive={false}
          animated={false}
          colorScheme={scheme}
          tintColor={`${colors.surface}${MENU_GLASS_TINT}`}
          isUserInteractionEnabled={false}
          layout={backgroundLayout}
          style={{ cornerRadius }}
        />
      ) : (
        <>
          <View
            isUserInteractionEnabled={false}
            layout={backgroundLayout}
            style={{
              background: `${colors.surface}${fallbackAlpha}`,
              cornerRadius,
            }}
          />
          {androidBlur ? (
            <>
              <View
                ref={blurTargetRef}
                isUserInteractionEnabled={false}
                layout={backgroundLayout}
              />
              <View
                isUserInteractionEnabled={false}
                layout={backgroundLayout}
                style={{
                  background: `${colors.surface}${MENU_BLUR_TINT}`,
                  cornerRadius,
                }}
              />
            </>
          ) : null}
        </>
      )}
      <View
        layout={{
          ...(fill ? { flex: 1 } : {}),
          padding: spacing.sm,
          gap: spacing.xxs,
          ...hairlineBorderLayout(1),
        }}
        style={{
          cornerRadius,
          ...hairlineBorderStyle(
            colors,
            glass ? `${colors.outlineVariant}${TRANSPARENT_ALPHA}` : colors.outlineVariant,
          ),
        }}
      >
        {children}
      </View>
    </View>
  )
}

export function QuickAddRow({
  label,
  icon,
  index,
  onPress,
  accessibilityIdentifier,
}: QuickAddRowProps) {
  const { colors, motion, radii, spacing, typography } = useTheme()
  const { viewRef: rowRef, gestureRecognizers } = usePressFeedback({
    onPress,
    pressedScale: 0.985,
  })
  useAccessibility(rowRef, label, 'button', true, false, onPress, accessibilityIdentifier)

  useLayoutEffect(() => {
    const view = rowRef.current
    if (!view) return
    view.opacity = 0
    view.setTranslation(0, 6, 0)
    view
      .animate(motion.surfaceEnter, motion.curve, () => {
        view.opacity = 1
        view.setTranslation(0, 0, 0)
      })
      .startAnimation(index * ROW_ENTRANCE_STAGGER)
  }, [index, motion.curve, motion.surfaceEnter, rowRef])

  return (
    <View
      ref={rowRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        paddingHorizontal: spacing.sm,
        paddingVertical: 10,
      }}
      style={{ cornerRadius: radii.md }}
    >
      <View
        layout={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}
        style={{ background: colors.surfaceContainer, cornerRadius: radii.full }}
      >
        <Icon
          name={icon}
          resizeMode="contain"
          layout={{ width: 18, height: 18 }}
          style={{ tintColor: colors.onSurface }}
        />
      </View>
      <Text
        color={colors.onSurface}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        fontWeight={typography.titleMd.fontWeight}
        layout={{ flexShrink: 1 }}
        numberOfLines={2}
      >
        {label}
      </Text>
    </View>
  )
}

/** Floating quick-add entry point shared by the main tabs. */
export function QuickAddFab({
  docked = false,
  renderRail,
  blurSourceRef,
}: {
  docked?: boolean
  renderRail?: (trigger: ReactNode) => ReactNode
  /** Content behind the menu; enables the Android live blur. */
  blurSourceRef?: RefObject<ViewRef | null>
}) {
  const layout = useAdaptiveLayout()
  const { colors, isDark, motion, spacing } = useTheme()
  const insets = useSafeAreaInsets()
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const menuRef = useRef<ViewRef | null>(null)
  const scrimRef = useRef<ViewRef | null>(null)
  const iconRef = useRef<ViewRef | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [backdropTap] = useState(() => new TapGestureRecognizer())
  const backdropRecognizers = useMemo(() => [backdropTap], [backdropTap])

  useEffect(() => {
    backdropTap.onTap = () => setOpen(false)
  }, [backdropTap])

  useEffect(() => {
    return () => {
      backdropTap.dispose()
    }
  }, [backdropTap])

  useEffect(() => {
    const unsubscribe = navigation.addListener('blur', () => setOpen(false))
    return unsubscribe
  }, [navigation])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
    }
  }, [])

  useLayoutEffect(() => {
    if (!mounted || !open) return
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    const view = menuRef.current
    const scrim = scrimRef.current
    if (view) {
      view.setScale(0.88, 0.88, 1)
      view.setTranslation(docked ? 0 : 18, 34, 0)
      view.opacity = 0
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
  }, [docked, mounted, open, motion.curve, motion.surfaceEnter])

  useLayoutEffect(() => {
    if (!mounted || open) return
    const view = menuRef.current
    const scrim = scrimRef.current
    if (view) {
      view
        .animate(motion.surfaceExit, motion.curve, () => {
          view.setScale(0.94, 0.94, 1)
          view.setTranslation(docked ? 0 : 12, 24, 0)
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
    closeTimerRef.current = setTimeout(
      () => {
        closeTimerRef.current = null
        setMounted(false)
      },
      motion.surfaceExit * 1000 + 30,
    )
  }, [docked, mounted, open, motion.curve, motion.surfaceExit])

  useLayoutEffect(() => {
    const view = iconRef.current
    if (!view) return
    const target = open ? 45 : 0
    if (view.rotation === target) return
    view
      .animate(open ? motion.surfaceEnter : motion.surfaceExit, motion.curve, () => {
        view.setRotation(target)
      })
      .startAnimation()
  }, [open, motion.curve, motion.surfaceEnter, motion.surfaceExit])

  const toggleMenu = () => {
    if (open) {
      setOpen(false)
      return
    }
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    setMounted(true)
    setOpen(true)
    hapticImpact('light')
  }

  const handleAction = (id: (typeof QUICK_ADD_FAB_ACTIONS)[number]['id']) => {
    setOpen(false)
    switch (id) {
      case 'expense':
      case 'income':
        return navigation.navigate('MovimientoFormSheet', { recordedKind: id })
      case 'movement':
        return navigation.navigate('MovimientoFormSheet', {})
      case 'receipt':
        return navigation.navigate('EscanearComprobante')
      case 'transfer':
        return navigation.navigate('TransferirBolsillosSheet')
    }
  }

  const size = renderRail ? 44 : docked ? 50 : QUICK_ADD_FAB_SIZE
  const fabBottom = docked
    ? insets.bottom + (TAB_BAR_HEIGHT - size) / 2
    : getFloatingBottomContentOffset(insets.bottom, layout.adaptive) - spacing.lg
  const rows = QUICK_ADD_FAB_ACTIONS.map((action, index) => (
    <Fragment key={action.id}>
      {action.id === 'movement' ? (
        <View
          layout={{ height: 1, marginHorizontal: spacing.sm, marginVertical: spacing.xs }}
          style={{ background: colors.outlineVariant }}
        />
      ) : null}
      <QuickAddRow
        accessibilityIdentifier={`quick-add-${action.id}`}
        label={action.label}
        icon={action.icon}
        index={index}
        onPress={() => handleAction(action.id)}
      />
    </Fragment>
  ))
  const railSpace = layout.usableHeight - spacing.md
  const menuHeight = Math.max(44, Math.min(railSpace, 332))
  const compactHeight = layout.usableHeight - fabBottom
  const scrollMenu = !!renderRail || compactHeight < menuHeight + size + spacing.md
  const menuWidth = Math.min(MENU_WIDTH, layout.usableWidth - spacing.md)

  return (
    <>
      {renderRail?.(
        <Button
          title={layout.navigationMode === 'sidebar' ? 'Registrar' : undefined}
          accessibilityLabel={open ? 'Cerrar menú de acciones' : 'Abrir acciones rápidas'}
          accessibilityIdentifier="quick-add-fab"
          onPress={toggleMenu}
          layout={{ height: size, paddingHorizontal: 0 }}
          leftIcon={
            <View ref={iconRef}>
              <Icon
                name="plus"
                resizeMode="contain"
                layout={{ width: 22, height: 22 }}
                style={{ tintColor: colors.onPrimary }}
              />
            </View>
          }
        />,
      )}
      {mounted ? (
        <View
          ref={scrimRef}
          gestureRecognizers={backdropRecognizers}
          isUserInteractionEnabled
          layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          style={{
            background: isDark ? '#00000040' : '#00000018',
          }}
        />
      ) : null}

      {mounted ? (
        <QuickAddMenuSurface
          surfaceRef={menuRef}
          fill={scrollMenu}
          blurSourceRef={blurSourceRef}
          layout={{
            position: 'absolute',
            ...(renderRail
              ? {
                  left:
                    insets.left +
                    Math.min(
                      layout.navigationWidth + spacing.sm,
                      layout.usableWidth - menuWidth - spacing.sm,
                    ),
                  top: insets.top + (layout.usableHeight - menuHeight) / 2,
                  height: menuHeight,
                }
              : docked
                ? { left: '50%', marginLeft: -menuWidth / 2 }
                : { right: spacing.pageMargin - spacing.sm }),
            ...(!renderRail && scrollMenu ? { height: compactHeight } : {}),
            bottom: renderRail ? undefined : fabBottom - spacing.sm,
            width: menuWidth,
          }}
        >
          {scrollMenu ? (
            <ScrollView layout={{ flex: 1 }}>
              <ScrollViewContent layout={{ gap: spacing.xxs }}>{rows}</ScrollViewContent>
            </ScrollView>
          ) : (
            rows
          )}

          {/* The trigger stays above the scrim and becomes the menu's close control. */}
          {!renderRail ? <View layout={{ height: size, marginTop: spacing.xs }} /> : null}
        </QuickAddMenuSurface>
      ) : null}

      {!renderRail ? (
        <View
          layout={{
            position: 'absolute',
            ...(docked ? { left: '50%', marginLeft: -size / 2 } : { right: spacing.pageMargin }),
            bottom: fabBottom,
          }}
          style={{ translateZ: 12 }}
        >
          <Button
            accessibilityLabel={open ? 'Cerrar menú de acciones' : 'Abrir acciones rápidas'}
            accessibilityIdentifier="quick-add-fab"
            variant={open ? 'subtle' : docked ? 'ghost' : 'primary'}
            layout={{ width: size, height: size, ...(docked ? { paddingHorizontal: 0 } : {}) }}
            style={
              open
                ? {
                    background: colors.surfaceContainer,
                    borderColor: colors.surfaceContainer,
                  }
                : undefined
            }
            leftIcon={
              <View ref={iconRef} layout={{ width: 22, height: 22 }}>
                <Icon
                  name="plus"
                  resizeMode="contain"
                  layout={{ width: 22, height: 22 }}
                  style={{
                    tintColor: open
                      ? colors.onSurface
                      : docked
                        ? colors.onSurfaceVariant
                        : colors.onPrimary,
                  }}
                />
              </View>
            }
            onPress={toggleMenu}
          />
        </View>
      ) : null}
    </>
  )
}
