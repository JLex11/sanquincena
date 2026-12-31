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
import { hapticImpact } from '../../native/haptics'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { type LayoutProps, useTheme } from '../../theme/tokens'
import { useAdaptiveLayout } from './Adaptive'
import { useAppSidebar } from './AppSidebar'
import { Button } from './Button'
import {
  FloatingPill,
  getFloatingBottomContentOffset,
  TAB_BAR_BOTTOM_PADDING,
  TAB_BAR_DOCK_HEIGHT,
} from './FloatingHeader'
import { MenuSurface } from './MenuSurface'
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
  | 'paste'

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
const paste = { id: 'paste', label: 'Pegar mensaje', icon: 'chat' } as const

export const QUICK_ADD_ACTIONS = [expense, income, transfer, movement, debt, receivable] as const

export const QUICK_ADD_FAB_ACTIONS = [
  expense,
  income,
  transfer,
  movement,
  { id: 'receipt', label: 'Escanear comprobante', icon: 'camera' },
  paste,
] as const satisfies ReadonlyArray<QuickAddActionDefinition>

interface QuickAddRowProps {
  label: string
  icon: IconName
  index: number
  onPress: () => void
  accessibilityIdentifier?: string
  compact?: boolean
}

const ROW_ENTRANCE_STAGGER = 0.018
const MENU_WIDTH = 288

interface QuickAddMenuSurfaceProps {
  closeButtonSize?: number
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
 * owns the animated ViewRef; this only fixes the FAB geometry around the
 * generic menu material.
 */
export function QuickAddMenuSurface({
  closeButtonSize,
  surfaceRef,
  layout,
  fill = false,
  blurSourceRef,
  fallbackAlpha,
  children,
}: QuickAddMenuSurfaceProps) {
  const { radii, spacing } = useTheme()
  return (
    <MenuSurface
      surfaceRef={surfaceRef}
      layout={layout}
      cornerRadius={closeButtonSize ? closeButtonSize / 2 + spacing.sm : radii['2xl']}
      contentTintAlpha={closeButtonSize ? '20' : undefined}
      contentLayout={{ padding: spacing.sm, gap: spacing.xxs }}
      fill={fill}
      blurSourceRef={blurSourceRef}
      fallbackAlpha={fallbackAlpha}
    >
      {children}
    </MenuSurface>
  )
}

export function QuickAddRow({
  label,
  icon,
  index,
  onPress,
  accessibilityIdentifier,
  compact = false,
}: QuickAddRowProps) {
  const { colors, motion, radii, spacing, typography } = useTheme()
  const { viewRef: rowRef, gestureRecognizers } = usePressFeedback({
    onPress,
    pressedScale: 0.985,
  })
  useAccessibility(rowRef, label, 'button', true, false, onPress, accessibilityIdentifier)

  useLayoutEffect(() => {
    const view = rowRef.current
    if (!view || !motion.surfaceEnter) return
    view.opacity = 0
    view.setTranslation(0, 6, 0)
    const enter = view.animate(motion.surfaceEnter, motion.curve, () => {
      view.opacity = 1
      view.setTranslation(0, 0, 0)
    })
    enter.startAnimation(index * ROW_ENTRANCE_STAGGER)
    return () => enter.stopAnimation(true)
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
        paddingVertical: compact ? spacing.xs + 2 : 10,
      }}
      style={{ cornerRadius: radii.md }}
    >
      <View
        layout={{
          width: compact ? 32 : 36,
          height: compact ? 32 : 36,
          alignItems: 'center',
          justifyContent: 'center',
        }}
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
  const { colors, motion, spacing } = useTheme()
  const insets = useSafeAreaInsets()
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const sidebar = useAppSidebar()
  const sidebarOpen = sidebar?.open ?? false
  const setQuickAddBackHandler = sidebar?.setQuickAddBackHandler
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const needsEnterResetRef = useRef(true)
  const actionTaken = useRef(false)
  const menuRef = useRef<ViewRef | null>(null)
  const scrimRef = useRef<ViewRef | null>(null)
  const iconRef = useRef<ViewRef | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [backdropTap] = useState(() => new TapGestureRecognizer())
  const backdropRecognizers = useMemo(() => [backdropTap], [backdropTap])

  useLayoutEffect(() => {
    if (!open || !setQuickAddBackHandler) return
    setQuickAddBackHandler(() => setOpen(false))
    return () => setQuickAddBackHandler(undefined)
  }, [open, setQuickAddBackHandler])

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

  // Opening the sidebar (button or gesture) closes the quick-add menu.
  useEffect(() => {
    if (sidebarOpen) setOpen(false)
  }, [sidebarOpen])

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
    const freshMount = needsEnterResetRef.current
    if (freshMount && motion.surfaceEnter) {
      needsEnterResetRef.current = false
      if (view) {
        view.setScale(0.88, 0.88, 1)
        view.setTranslation(18, 34, 0)
        view.opacity = 0
      }
      if (scrim) scrim.opacity = 0
    }
    if (!motion.surfaceEnter) return
    const enter = view?.animateSpring(motion.surfaceEnter, 0.82, () => {
      view.setScale(1, 1, 1)
      view.setTranslation(0, 0, 0)
      view.opacity = 1
    })
    const dim = scrim?.animate(motion.surfaceEnter, motion.curve, () => {
      scrim.opacity = 1
    })
    enter?.startAnimation()
    dim?.startAnimation()
    return () => {
      enter?.stopAnimation(true)
      dim?.stopAnimation(true)
    }
  }, [mounted, open, motion.curve, motion.surfaceEnter])

  useLayoutEffect(() => {
    if (!mounted || open) return
    const view = menuRef.current
    const scrim = scrimRef.current
    if (!motion.surfaceExit) {
      setMounted(false)
      return
    }
    const exit = view?.animate(motion.surfaceExit, motion.curve, () => {
      view.setScale(0.94, 0.94, 1)
      view.setTranslation(12, 24, 0)
      view.opacity = 0
    })
    const undim = scrim?.animate(motion.surfaceExit, motion.curve, () => {
      scrim.opacity = 0
    })
    exit?.startAnimation()
    undim?.startAnimation()
    closeTimerRef.current = setTimeout(
      () => {
        closeTimerRef.current = null
        needsEnterResetRef.current = true
        setMounted(false)
      },
      motion.surfaceExit * 1000 + 30,
    )
    return () => {
      exit?.stopAnimation(true)
      undim?.stopAnimation(true)
    }
  }, [mounted, open, motion.curve, motion.surfaceExit])

  useLayoutEffect(() => {
    const view = iconRef.current
    if (!view) return
    const target = open ? 45 : 0
    if (view.rotation === target) return
    const duration = open ? motion.surfaceEnter : motion.surfaceExit
    if (!duration) return view.setRotation(target)
    const turn = view.animate(duration, motion.curve, () => {
      view.setRotation(target)
    })
    turn.startAnimation()
    return () => turn.stopAnimation(true)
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
    actionTaken.current = false
    setMounted(true)
    setOpen(true)
    hapticImpact('light')
  }

  const handleAction = (id: (typeof QUICK_ADD_FAB_ACTIONS)[number]['id']) => {
    if (!open || actionTaken.current) return
    actionTaken.current = true
    setOpen(false)
    switch (id) {
      case 'expense':
      case 'income':
        return navigation.navigate('MovimientoFormSheet', { recordedKind: id })
      case 'movement':
        return navigation.navigate('MovimientoFormSheet', {})
      case 'receipt':
        return navigation.navigate('EscanearComprobante')
      case 'paste':
        return navigation.navigate('AnalizarMensajeSheet', {})
      case 'transfer':
        return navigation.navigate('TransferirBolsillosSheet')
    }
  }

  const isSidebar = layout.navigationMode === 'sidebar'
  const size = renderRail
    ? isSidebar
      ? 44
      : TAB_BAR_DOCK_HEIGHT
    : docked
      ? TAB_BAR_DOCK_HEIGHT
      : QUICK_ADD_FAB_SIZE
  const fabBottom = docked
    ? insets.bottom + TAB_BAR_BOTTOM_PADDING
    : getFloatingBottomContentOffset(insets.bottom, layout.adaptive) - spacing.lg
  const compactRailMenu = Boolean(renderRail) && layout.headerMode === 'compact'
  const rows = QUICK_ADD_FAB_ACTIONS.map((action, index) => (
    <Fragment key={action.id}>
      {action.id === 'receipt' ? (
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
        compact={compactRailMenu}
        onPress={() => handleAction(action.id)}
      />
    </Fragment>
  ))
  const railSpace = layout.usableHeight - spacing.md
  const menuHeight = Math.max(44, Math.min(railSpace, compactRailMenu ? 336 : 392))
  const compactHeight = layout.usableHeight - fabBottom
  const scrollMenu = !!renderRail || compactHeight < menuHeight + size + spacing.md
  const menuWidth = Math.min(MENU_WIDTH, layout.usableWidth - spacing.md)

  return (
    <>
      {renderRail?.(
        isSidebar ? (
          <Button
            title="Registrar"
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
          />
        ) : (
          <MenuSurface
            blurSourceRef={open ? undefined : blurSourceRef}
            cornerRadius={size / 2}
            fallbackAlpha={open ? 'FF' : undefined}
            layout={{ width: size, height: size }}
            contentLayout={{
              width: size,
              height: size,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <FloatingPill
              surface={false}
              layout={{ width: size, height: size }}
              onPress={toggleMenu}
              accessibilityLabel={open ? 'Cerrar menú de acciones' : 'Abrir acciones rápidas'}
              accessibilityIdentifier="quick-add-fab"
            >
              <View
                ref={iconRef}
                layout={{ width: 22, height: 22, alignItems: 'center', justifyContent: 'center' }}
              >
                <Icon
                  name="plus"
                  resizeMode="contain"
                  layout={{ width: 22, height: 22 }}
                  style={{ tintColor: colors.onSurface }}
                />
              </View>
            </FloatingPill>
          </MenuSurface>
        ),
      )}
      {mounted ? (
        <View
          ref={scrimRef}
          gestureRecognizers={backdropRecognizers}
          isUserInteractionEnabled
          layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          style={{
            background: colors.scrim,
          }}
        />
      ) : null}

      {mounted ? (
        <QuickAddMenuSurface
          closeButtonSize={renderRail ? undefined : size}
          surfaceRef={menuRef}
          fill={scrollMenu}
          blurSourceRef={blurSourceRef}
          layout={{
            position: 'absolute',
            ...(renderRail
              ? {
                  left: Math.min(
                    insets.left + layout.navigationWidth + spacing.sm,
                    Math.max(
                      insets.left + spacing.sm,
                      layout.width - insets.right - menuWidth - spacing.sm,
                    ),
                  ),
                  top: isSidebar ? insets.top + (layout.usableHeight - menuHeight) / 2 : undefined,
                  height: menuHeight,
                }
              : docked
                ? { right: spacing.md - spacing.sm }
                : { right: spacing.pageMargin - spacing.sm }),
            ...(!renderRail && scrollMenu ? { height: compactHeight } : {}),
            bottom: renderRail
              ? isSidebar
                ? undefined
                : insets.bottom + spacing.sm
              : fabBottom - spacing.sm,
            width: menuWidth,
          }}
        >
          {scrollMenu ? (
            <ScrollView
              layout={{ flex: 1 }}
              showsVerticalScrollIndicator={false}
              contentInsetAdjustmentBehavior="never"
            >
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
            ...(docked ? { right: spacing.md } : { right: spacing.pageMargin }),
            bottom: fabBottom,
            width: size,
            height: size,
          }}
          style={{ translateZ: 12 }}
        >
          {docked ? (
            <MenuSurface
              blurSourceRef={open ? undefined : blurSourceRef}
              cornerRadius={size / 2}
              fallbackAlpha={open ? 'FF' : undefined}
              layout={{ width: size, height: size }}
              contentLayout={{
                width: size,
                height: size,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <FloatingPill
                surface={false}
                layout={{ width: size, height: size }}
                onPress={toggleMenu}
                accessibilityLabel={open ? 'Cerrar menú de acciones' : 'Abrir acciones rápidas'}
                accessibilityIdentifier="quick-add-fab"
              >
                <View
                  ref={iconRef}
                  layout={{ width: 22, height: 22, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Icon
                    name="plus"
                    resizeMode="contain"
                    layout={{ width: 22, height: 22 }}
                    style={{ tintColor: colors.onSurface }}
                  />
                </View>
              </FloatingPill>
            </MenuSurface>
          ) : (
            <Button
              accessibilityLabel={open ? 'Cerrar menú de acciones' : 'Abrir acciones rápidas'}
              accessibilityIdentifier="quick-add-fab"
              variant={open ? 'subtle' : 'primary'}
              layout={{ width: size, height: size }}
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
                      tintColor: open ? colors.onSurface : colors.onPrimary,
                    }}
                  />
                </View>
              }
              onPress={toggleMenu}
            />
          )}
        </View>
      ) : null}
    </>
  )
}
