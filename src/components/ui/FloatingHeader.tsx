import { Platform } from 'nitro-ui-core'
import { isLiquidGlassSupported } from 'nitro-ui-glass'
import { useNavigation, useRoute } from 'nitro-ui-navigation'
import {
  type ScrollEvent,
  ScrollView,
  ScrollViewContent,
  Text,
  type TextInputRef,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { ImageFactory, type Image as LoadedImage } from 'nitro-ui-renderer/hybrids'
import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { captureBlurredBackdrop } from '../../native/backdropBlur'
import { isPeerPageRoute } from '../../navigation/tabReset'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { useInboxOptional } from '../../state/InboxStore'
import { type LayoutProps, spacing, useTheme } from '../../theme/tokens'
import { useAdaptiveContentInsets, useAdaptiveLayout } from './Adaptive'
import { useAppSidebar } from './AppSidebar'
import {
  countFloatingHeaderActions,
  getFloatingHeaderTitleInsets,
  resolveFloatingHeaderActionsMode,
} from './floatingHeaderLayout'
import { GlassBackdrop } from './GlassBackdrop'
import { MenuSurface } from './MenuSurface'
import { PopupMenu, PopupScrim, useMenuRowEntrance } from './PopupMenu'
import { SheetBackButton } from './SheetHeader'
import { TextField } from './TextField'
import { useAccessibility } from './useAccessibility'
import { usePressFeedback } from './usePressFeedback'
import { useValuePulse } from './useValuePulse'

export const FLOATING_HEADER_BAR_HEIGHT = 44
export const FLOATING_HEADER_TOP_GAP = 6
export const FLOATING_HEADER_SECONDARY_HEIGHT = 40
export const FLOATING_HEADER_SECONDARY_GAP = 8
export const TAB_BAR_HEIGHT = 72
export const TAB_BAR_DOCK_HEIGHT = 56
export const TAB_BAR_FAB_GAP = 10
export const TAB_BAR_BOTTOM_PADDING = spacing.sm
export const TAB_BAR_ITEM_HEIGHT = TAB_BAR_HEIGHT - TAB_BAR_BOTTOM_PADDING

export function getFloatingHeaderContentOffset(
  insetTop: number,
  hasSecondaryRow = false,
  compact = false,
): number {
  const topGap = compact ? spacing.xs : FLOATING_HEADER_TOP_GAP
  const bottomGap = compact ? spacing.sm : 14
  return (
    insetTop +
    topGap +
    FLOATING_HEADER_BAR_HEIGHT +
    (hasSecondaryRow ? FLOATING_HEADER_SECONDARY_GAP + FLOATING_HEADER_SECONDARY_HEIGHT : 0) +
    bottomGap
  )
}

export function getFloatingBottomContentOffset(insetBottom: number, adaptive = false): number {
  return insetBottom + (adaptive ? 0 : TAB_BAR_HEIGHT) + 12
}

const HeaderBlurContext = createContext<RefObject<ViewRef | null> | undefined>(undefined)

function useHeaderBlurSource() {
  return useContext(HeaderBlurContext)
}

export interface FloatingPillProps {
  children: ReactNode
  onPress?: () => void
  accessibilityLabel?: string
  accessibilityIdentifier?: string
  layout?: LayoutProps
  /** Draws the translucent pill surface (background or glass). Defaults to true. */
  surface?: boolean
  /** Backdrop source for Android live blur; defaults to the FloatingHeader source. */
  blurSourceRef?: RefObject<ViewRef | null>
  /** Fades the pill and blocks interaction. Defaults to false. */
  disabled?: boolean
}

export function FloatingPill({
  children,
  onPress,
  accessibilityLabel,
  accessibilityIdentifier,
  layout,
  surface = true,
  blurSourceRef,
  disabled = false,
}: FloatingPillProps) {
  const { colors, radii } = useTheme()
  const inheritedBlurSource = useHeaderBlurSource()
  const sourceRef = blurSourceRef ?? inheritedBlurSource
  const interactive = Boolean(onPress) && !disabled
  const { viewRef, gestureRecognizers } = usePressFeedback({
    enabled: interactive,
    onPress: () => onPress?.(),
    pressedScale: 0.95,
  })
  useAccessibility(
    viewRef,
    accessibilityLabel,
    'button',
    interactive,
    false,
    () => {
      if (!disabled) onPress?.()
    },
    accessibilityIdentifier,
  )

  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled={interactive}
      layout={{
        height: FLOATING_HEADER_BAR_HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        ...layout,
      }}
      style={{
        cornerRadius: radii.full,
        opacity: disabled ? 0.45 : 1,
      }}
    >
      {surface ? (
        <GlassBackdrop
          cornerRadius={radii.full}
          blurSourceRef={sourceRef}
          glassInteractive={interactive}
          borderColor={colors.outlineVariant}
        />
      ) : null}
      {children}
    </View>
  )
}

export interface FloatingIconButtonProps {
  surface?: boolean
  icon: IconName
  accessibilityLabel: string
  accessibilityIdentifier?: string
  onPress: () => void
  tintColor?: string
  disabled?: boolean
}

export function FloatingIconButton({
  surface,
  icon,
  accessibilityLabel,
  accessibilityIdentifier,
  onPress,
  tintColor,
  disabled = false,
}: FloatingIconButtonProps) {
  const { colors } = useTheme()
  return (
    <FloatingPill
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      accessibilityIdentifier={accessibilityIdentifier}
      surface={surface}
      disabled={disabled}
      layout={{ width: FLOATING_HEADER_BAR_HEIGHT }}
    >
      <View
        layout={{
          width: FLOATING_HEADER_BAR_HEIGHT,
          height: FLOATING_HEADER_BAR_HEIGHT,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon
          name={icon}
          resizeMode="contain"
          layout={{ width: 18, height: 18 }}
          style={{
            tintColor: tintColor ?? colors.onSurface,
            ...(icon === 'moreVertical' && Platform.OS === 'ios' ? { rotate: 90 } : {}),
          }}
        />
      </View>
    </FloatingPill>
  )
}

export interface FloatingBackButtonProps {
  label: string
  onPress: () => void
  accessibilityIdentifier?: string
  tintColor?: string
}

/** Floating circular back action for detail headers. */
export function FloatingBackButton({
  label,
  onPress,
  accessibilityIdentifier,
  tintColor,
}: FloatingBackButtonProps) {
  const { colors } = useTheme()
  return (
    <FloatingPill
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityIdentifier={accessibilityIdentifier}
      layout={{ width: FLOATING_HEADER_BAR_HEIGHT }}
    >
      <View
        layout={{
          width: FLOATING_HEADER_BAR_HEIGHT,
          height: FLOATING_HEADER_BAR_HEIGHT,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon
          name="arrow"
          resizeMode="contain"
          layout={{ width: 22, height: 22 }}
          style={{ rotate: 180, tintColor: tintColor ?? colors.onSurface }}
        />
      </View>
    </FloatingPill>
  )
}

export function getAvatarInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0)
  if (parts.length === 0) return ''
  if (parts.length === 1) {
    return parts[0]!.slice(0, 1).toUpperCase()
  }
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase()
}

export interface AvatarBadgeProps {
  name: string
  size?: number
  /** 'container' draws the solid primaryContainer circle; 'none' relies on a wrapping surface. */
  background?: 'container' | 'none'
}

export function AvatarBadge({ name, size = 30, background = 'container' }: AvatarBadgeProps) {
  const { colors, radii, typography } = useTheme()
  const initials = getAvatarInitials(name)
  const iconSize = Math.round(size * 0.56)
  const fontSize =
    size >= 48
      ? typography.headlineMd.fontSize
      : size >= 34
        ? typography.labelLg.fontSize
        : typography.labelMd.fontSize
  const lineHeight =
    size >= 48
      ? typography.headlineMd.lineHeight
      : size >= 34
        ? typography.labelLg.lineHeight
        : typography.labelMd.lineHeight

  return (
    <View
      layout={{
        width: size,
        height: size,
        alignItems: 'center',
        justifyContent: 'center',
      }}
      style={{
        background: background === 'none' ? undefined : colors.primaryContainer,
        cornerRadius: radii.full,
      }}
    >
      {initials ? (
        <Text
          color={colors.primary}
          fontSize={fontSize}
          lineHeight={lineHeight}
          fontWeight="bold"
          numberOfLines={1}
        >
          {initials}
        </Text>
      ) : (
        <Icon
          name="user"
          resizeMode="contain"
          layout={{ width: iconSize, height: iconSize }}
          style={{ tintColor: colors.primary }}
        />
      )}
    </View>
  )
}

interface DropdownMenuRowProps {
  label: string
  icon?: IconName
  selected?: boolean
  destructive?: boolean
  disabled?: boolean
  accessibilityLabel: string
  index: number
  onPress: () => void
}

function DropdownMenuRow({
  label,
  icon,
  selected = false,
  destructive = false,
  disabled = false,
  accessibilityLabel,
  index,
  onPress,
}: DropdownMenuRowProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const contentColor = destructive ? colors.error : selected ? colors.primary : colors.onSurface
  const iconColor = destructive ? colors.error : selected ? colors.primary : colors.onSurfaceVariant
  const { viewRef: rowRef, gestureRecognizers } = usePressFeedback({
    enabled: !disabled,
    onPress,
    pressedScale: 0.985,
  })
  useMenuRowEntrance(rowRef, index)
  useAccessibility(
    rowRef,
    `${accessibilityLabel}${selected ? ', seleccionado' : ''}`,
    'button',
    !disabled,
    selected,
    onPress,
  )

  return (
    <View
      ref={rowRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled={!disabled}
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        minHeight: 44,
        gap: spacing.sm,
      }}
      style={{
        background: selected ? colors.surfaceContainerLow : undefined,
        cornerRadius: radii.md,
        opacity: disabled ? 0.45 : 1,
      }}
    >
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
          flex: 1,
        }}
      >
        {icon ? (
          <Icon
            name={icon}
            filled={selected}
            resizeMode="contain"
            layout={{ width: 16, height: 16 }}
            style={{ tintColor: iconColor }}
          />
        ) : null}
        <Text
          color={contentColor}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
          fontWeight={selected ? 'semibold' : 'medium'}
          numberOfLines={1}
        >
          {label}
        </Text>
      </View>

      {selected ? (
        <Icon
          name="check"
          resizeMode="contain"
          layout={{ width: 14, height: 14 }}
          style={{ tintColor: colors.primary }}
        />
      ) : null}
    </View>
  )
}

interface HeaderLight {
  light: string
  glow: RefObject<ViewRef | null>
}

export function useScrollingHeader(scene?: HeaderLight & { onOffset: (y: number) => void }) {
  const veil = useRef<ViewRef | null>(null)
  const title = useRef<ViewRef | null>(null)
  const opacity = useRef(0)
  useLayoutEffect(() => {
    if (veil.current) veil.current.opacity = opacity.current
    if (title.current) title.current.opacity = 1 - opacity.current
  }, [])
  const onOffset = scene?.onOffset
  const onScroll = useCallback(
    ({ contentOffset }: ScrollEvent) => {
      // The landscape keeps moving after the header fade has finished.
      onOffset?.(contentOffset.y)
      const next = Math.min(1, Math.max(0, contentOffset.y / (FLOATING_HEADER_BAR_HEIGHT / 2)))
      if (next === opacity.current) return
      opacity.current = next
      if (veil.current) veil.current.opacity = next
      if (title.current) title.current.opacity = 1 - next
    },
    [onOffset],
  )
  return { veil, title, onScroll, scene }
}

interface FloatingHeaderFadeProps {
  veil?: RefObject<ViewRef | null>
  scene?: HeaderLight
  headerHeight: number
}

/** Keep the title legible across safe-area sizes, then fade below the controls. */
function FloatingHeaderFade({ headerHeight, veil, scene }: FloatingHeaderFadeProps) {
  const { colors, spacing } = useTheme()
  const height = headerHeight + spacing.sm
  const base = veil ? colors.surfaceFade : colors.backgroundFade
  return (
    <View
      ref={veil}
      isUserInteractionEnabled={false}
      layout={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height,
      }}
      style={{
        background: {
          type: 'linear-gradient',
          colors: [`${base}80`, `${base}22`, `${base}00`],
          locations: [0, (headerHeight - spacing.sm) / height, 1],
          start: { x: 0.5, y: 0 },
          end: { x: 0.5, y: 1 },
        },
      }}
    >
      {scene ? (
        <View
          ref={scene.glow}
          isUserInteractionEnabled={false}
          layout={{ flex: 1 }}
          style={{
            background: {
              type: 'linear-gradient',
              colors: [`${scene.light}42`, `${scene.light}00`],
              start: { x: 0.5, y: 0 },
              end: { x: 0.5, y: 1 },
            },
          }}
        />
      ) : null}
    </View>
  )
}

export interface FloatingHeaderAction {
  id: string
  label: string
  icon: IconName
  /** Marks the action as active (primary tint on direct button, check in dropdown). */
  selected?: boolean
  /** Paints the action in the error/destructive tone. */
  destructive?: boolean
  /** Optional accessible label; falls back to `label`. */
  accessibilityLabel?: string
  disabled?: boolean
  onPress: () => void
}

/** Elevated view actions anchored at the top-right (1 = direct button, 2+ = ⋮ dropdown). */
export interface FloatingHeaderActions {
  items: readonly FloatingHeaderAction[]
  /** Trigger label for the ⋮ button when `items.length > 1`; the open state is appended. */
  menuAccessibilityLabel?: string
  /** Optional caption above the dropdown list when `items.length > 1`. */
  menuSectionLabel?: string
  /** Shows an indicator dot on the ⋮ button (e.g. a non-default filter is active). */
  menuActive?: boolean
  /** Value that pulses the active indicator dot when changed while visible. */
  menuActiveKey?: unknown
}

const UNSEEN_DOT_SIZE = 8
const UNSEEN_DOT_ENTER_SCALE = 0.82
const UNSEEN_DOT_EXIT_SCALE = 0.8
const UNSEEN_DOT_PULSE_SCALE = 1.12
/** Animation plus one frame, matching the surface exit convention. */
const UNSEEN_DOT_EXIT_MARGIN_MS = 30

interface AnimatedUnseenDotProps {
  visible: boolean
  pulseValue: unknown
}

/**
 * Decorative unread dot for the sidebar button: short spring entrance, one
 * pulse when the count changes, and a short exit before unmounting.
 * Absolutely positioned, so it never contributes layout.
 */
function AnimatedUnseenDot({ visible, pulseValue }: AnimatedUnseenDotProps) {
  const { colors, radii, spacing, motion } = useTheme()
  const [mounted, setMounted] = useState(visible)
  const viewRef = useRef<ViewRef | null>(null)
  const enteredRef = useRef(false)
  const exitingRef = useRef(false)
  const appearingRef = useRef(false)
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useValuePulse(viewRef, {
    value: pulseValue,
    peakScale: UNSEEN_DOT_PULSE_SCALE,
    enabled: mounted && visible && enteredRef.current,
  })

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) clearTimeout(exitTimerRef.current)
    }
  }, [])

  useLayoutEffect(() => {
    const view = viewRef.current

    if (!visible) {
      if (!mounted || !view) return
      exitingRef.current = true
      enteredRef.current = false
      view
        .animate(motion.surfaceExit, motion.curve, () => {
          view.setScale(UNSEEN_DOT_EXIT_SCALE, UNSEEN_DOT_EXIT_SCALE, 1)
          view.opacity = 0
        })
        .startAnimation()
      exitTimerRef.current = setTimeout(
        () => {
          exitTimerRef.current = null
          exitingRef.current = false
          setMounted(false)
        },
        motion.surfaceExit * 1000 + UNSEEN_DOT_EXIT_MARGIN_MS,
      )
      return
    }

    if (exitTimerRef.current !== null) {
      clearTimeout(exitTimerRef.current)
      exitTimerRef.current = null
    }

    if (!mounted) {
      appearingRef.current = true
      setMounted(true)
      return
    }

    if (!view) return

    if (!enteredRef.current) {
      enteredRef.current = true
      // A re-entry while the exit runs must continue from the current state.
      if (exitingRef.current) {
        exitingRef.current = false
        view
          .animateSpring(motion.stateChange, 0.85, () => {
            view.setScale(1, 1, 1)
            view.opacity = 1
          })
          .startAnimation()
        return
      }
      // First paint at rest stays quiet; only a later appearance springs in.
      if (!appearingRef.current) return
      appearingRef.current = false
      view.opacity = 0
      view.setScale(UNSEEN_DOT_ENTER_SCALE, UNSEEN_DOT_ENTER_SCALE, 1)
      view
        .animateSpring(motion.stateChange, 0.85, () => {
          view.setScale(1, 1, 1)
          view.opacity = 1
        })
        .startAnimation()
    }
  }, [mounted, motion.curve, motion.stateChange, motion.surfaceExit, visible])

  if (!mounted) return null

  return (
    <View
      ref={viewRef}
      isUserInteractionEnabled={false}
      layout={{
        position: 'absolute',
        top: spacing.xxs,
        right: spacing.xxs,
        width: UNSEEN_DOT_SIZE,
        height: UNSEEN_DOT_SIZE,
      }}
      style={{ background: colors.primary, cornerRadius: radii.full }}
    />
  )
}

export interface FloatingHeaderSearch {
  value: string
  onChangeText: (text: string) => void
  /** Accessible name for the trigger and the field. */
  accessibilityLabel?: string
  placeholder?: string
  clearAccessibilityLabel?: string
  closeAccessibilityLabel?: string
}

interface HeaderSearchFieldProps extends FloatingHeaderSearch {
  inputRef: RefObject<TextInputRef | null>
  onClose: () => void
}

function HeaderSearchField({
  inputRef,
  value,
  onChangeText,
  accessibilityLabel,
  placeholder,
  clearAccessibilityLabel,
  closeAccessibilityLabel,
  onClose,
}: HeaderSearchFieldProps) {
  const { spacing } = useTheme()
  const label = accessibilityLabel ?? 'Buscar'

  useEffect(() => {
    const frame = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [inputRef])

  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
      <SheetBackButton label={closeAccessibilityLabel ?? 'Cerrar búsqueda'} onPress={onClose} />
      <TextField
        layout={{ flex: 1 }}
        inputRef={inputRef}
        value={value}
        syncFromProp={false}
        onChangeText={onChangeText}
        placeholder={placeholder ?? 'Buscar'}
        accessibilityLabel={label}
      />
      {value !== '' ? (
        <FloatingIconButton
          icon="close"
          surface={false}
          accessibilityLabel={clearAccessibilityLabel ?? 'Limpiar búsqueda'}
          onPress={() => {
            inputRef.current?.setText('')
            onChangeText('')
            requestAnimationFrame(() => inputRef.current?.focus())
          }}
        />
      ) : null}
    </View>
  )
}

export interface FloatingHeaderProps {
  scroll?: ReturnType<typeof useScrollingHeader>
  title: string
  /** Actions at the top-left, rendered after the sidebar button when shown. */
  leftContent?: ReactNode
  rightContent?: ReactNode
  secondaryRow?: ReactNode
  /** Shows the sidebar button at the top-left. Defaults to true. */
  showSidebarButton?: boolean
  /** Elevated view actions shown on the top-right (1 = direct button, 2+ = ⋮ dropdown). */
  actions?: FloatingHeaderActions
  /** Adds a header magnifier that overlays a search field on the header row. */
  search?: FloatingHeaderSearch
  /** Content view behind the header; Android samples it for the buttons' live blur. */
  blurSourceRef?: RefObject<ViewRef | null>
}

export function FloatingHeader({
  scroll,
  title,
  leftContent,
  rightContent,
  secondaryRow,
  showSidebarButton = true,
  actions,
  search,
  blurSourceRef,
}: FloatingHeaderProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const sidebar = useAppSidebar()
  const unseenCount = useInboxOptional()?.unseenCount ?? 0
  const route = useRoute()
  const routeName = route.name
  // Without the provider there is nothing to open: hide the button entirely.
  const { adaptive, headerMode, usableHeight, contentWidth } = useAdaptiveLayout()
  const contentInsets = useAdaptiveContentInsets()
  const menuWidth = adaptive
    ? Math.max(44, Math.min(248, contentWidth - 2 * spacing.pageMargin))
    : 248
  const menuHeight = adaptive ? Math.max(44, usableHeight - 80) : undefined
  const hasSidebarButton = showSidebarButton && sidebar !== null && !adaptive
  const sidebarOpen = sidebar?.open ?? false
  const insets = useSafeAreaInsets()
  const topY = insets.top + (headerMode === 'compact' ? spacing.xs : FLOATING_HEADER_TOP_GAP)
  const hasSecondary = Boolean(secondaryRow)
  const headerHeight =
    topY +
    FLOATING_HEADER_BAR_HEIGHT +
    (hasSecondary ? FLOATING_HEADER_SECONDARY_GAP + FLOATING_HEADER_SECONDARY_HEIGHT : 0)

  const [actionsMenuOpen, setActionsMenuOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [backdropImage, setBackdropImage] = useState<LoadedImage | undefined>(undefined)
  const backdropTokenRef = useRef(0)
  const searchInputRef = useRef<TextInputRef | null>(null)
  const hasSearch = search !== undefined
  const actionItems = actions?.items ?? []
  const { mode: actionsMode, slots: actionSlots } = resolveFloatingHeaderActionsMode(
    actionItems.length,
  )
  const directAction = actionsMode === 'direct' ? actionItems[0] : undefined

  const dismissMenus = useCallback(() => {
    searchInputRef.current?.blur()
    setActionsMenuOpen(false)
    setSearchOpen(false)
  }, [])

  const closeSearch = useCallback(() => {
    backdropTokenRef.current++
    searchInputRef.current?.blur()
    setSearchOpen(false)
  }, [])

  const openHeaderMenu = useCallback((kind: 'actions' | 'search') => {
    const show = () => {
      if (kind === 'actions') setActionsMenuOpen(true)
      else setSearchOpen(true)
    }
    if (Platform.OS !== 'android' || isLiquidGlassSupported) {
      show()
      return
    }
    const token = ++backdropTokenRef.current
    setBackdropImage(undefined)
    void captureBlurredBackdrop(18)
      .then(async (path) => {
        if (token !== backdropTokenRef.current) return
        const loaded = path
          ? await ImageFactory.loadFromFileAsync(path).catch(() => undefined)
          : undefined
        if (token !== backdropTokenRef.current) return
        if (loaded) setBackdropImage(loaded)
        show()
      })
      .catch(() => {
        if (token !== backdropTokenRef.current) return
        show()
      })
  }, [])

  useEffect(() => {
    return () => {
      backdropTokenRef.current++
    }
  }, [])

  useEffect(() => {
    const unsubscribe = navigation.addListener('blur', () => {
      backdropTokenRef.current++
      dismissMenus()
    })
    return unsubscribe
  }, [navigation, dismissMenus])

  // Track peer pages for tab switches, even though they only expose Back.
  useEffect(() => {
    if (!showSidebarButton && !isPeerPageRoute(routeName)) return
    if (navigation.isFocused()) sidebar?.reportFocusedRoute(routeName)
    const unsubscribeFocus = navigation.addListener('focus', () =>
      sidebar?.reportFocusedRoute(routeName),
    )
    const unsubscribeBlur = navigation.addListener('blur', () =>
      sidebar?.reportBlurredRoute(routeName),
    )
    return () => {
      unsubscribeFocus()
      unsubscribeBlur()
      sidebar?.reportBlurredRoute(routeName)
    }
  }, [navigation, routeName, showSidebarButton, sidebar])

  // Opening the sidebar closes this header's dropdowns.
  useEffect(() => {
    if (sidebarOpen) {
      backdropTokenRef.current++
      dismissMenus()
    }
  }, [sidebarOpen, dismissMenus])

  useEffect(() => {
    if (!hasSearch && searchOpen) dismissMenus()
  }, [hasSearch, searchOpen, dismissMenus])

  useEffect(() => {
    if (actionsMode !== 'menu' && actionsMenuOpen) {
      backdropTokenRef.current++
      setActionsMenuOpen(false)
    }
  }, [actionsMode, actionsMenuOpen])

  // With the search field open over the header, Android Back closes it before leaving.
  useLayoutEffect(() => {
    if (!hasSearch || !searchOpen) return
    navigation.setOptions({ onAndroidBackPress: closeSearch })
    return () => navigation.setOptions({ onAndroidBackPress: undefined })
  }, [closeSearch, hasSearch, navigation, searchOpen])

  const handleToggleActionsMenu = () => {
    if (searchOpen) closeSearch()
    if (actionsMenuOpen) {
      backdropTokenRef.current++
      setActionsMenuOpen(false)
      return
    }
    openHeaderMenu('actions')
  }

  const handleToggleSearch = () => {
    setActionsMenuOpen(false)
    if (searchOpen) {
      closeSearch()
      return
    }
    openHeaderMenu('search')
  }

  const handleSelectAction = (action: FloatingHeaderAction) => {
    if (action.disabled) return
    backdropTokenRef.current++
    setActionsMenuOpen(false)
    action.onPress()
  }

  const unseenMessageLabel =
    unseenCount === 1
      ? '1 mensaje de bancos sin leer'
      : `${unseenCount} mensajes de bancos sin leer`
  const sidebarButtonLabel =
    unseenCount > 0 ? `Abrir menú de páginas. ${unseenMessageLabel}` : 'Abrir menú de páginas'

  const actionsMenuLabel = `${actions?.menuAccessibilityLabel ?? 'Más opciones'}, ${actionsMenuOpen ? 'menú abierto' : 'menú cerrado'}`

  const searchActive = (search?.value.trim() ?? '') !== ''
  const searchTriggerLabel = `${search?.accessibilityLabel ?? 'Buscar'}, búsqueda ${searchOpen ? 'abierta' : 'cerrada'}${searchActive ? ', filtro activo' : ''}`
  const hasRightActions = Boolean(rightContent) || hasSearch || actionSlots > 0

  // The title has no surface of its own and stays centered on the screen:
  // both sides reserve the larger action cluster's inset, so adding a button
  // to either side never shifts it (see floatingHeaderLayout).
  const leftActions = (hasSidebarButton ? 1 : 0) + countFloatingHeaderActions(leftContent)
  const rightActions = actionSlots + (hasSearch ? 1 : 0) + countFloatingHeaderActions(rightContent)
  const { sideInset, leftInset, rightInset } = getFloatingHeaderTitleInsets({
    leftActions,
    rightActions,
    pageMargin: spacing.pageMargin,
    gap: spacing.sm,
    barHeight: FLOATING_HEADER_BAR_HEIGHT,
  })

  return (
    <HeaderBlurContext.Provider value={blurSourceRef}>
      <FloatingHeaderFade headerHeight={headerHeight} veil={scroll?.veil} scene={scroll?.scene} />
      <View layout={{ position: 'absolute', top: 0, left: 0, right: 0, height: headerHeight }}>
        {/* Sidebar button and any left actions (top-left) */}
        {!searchOpen && (hasSidebarButton || leftContent) ? (
          <View
            layout={{
              position: 'absolute',
              top: topY,
              left: contentInsets.left + spacing.pageMargin,
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.sm,
            }}
          >
            {hasSidebarButton ? (
              <View
                layout={{
                  position: 'relative',
                  width: FLOATING_HEADER_BAR_HEIGHT,
                  height: FLOATING_HEADER_BAR_HEIGHT,
                }}
              >
                <View
                  isUserInteractionEnabled={false}
                  layout={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}
                >
                  <GlassBackdrop
                    cornerRadius={radii.full}
                    blurSourceRef={blurSourceRef}
                    borderColor={colors.outlineVariant}
                  />
                </View>
                <FloatingIconButton
                  icon="menu"
                  surface={false}
                  accessibilityLabel={sidebarButtonLabel}
                  onPress={() => sidebar?.openSidebar()}
                />
                <AnimatedUnseenDot visible={unseenCount > 0} pulseValue={unseenCount} />
              </View>
            ) : null}
            {leftContent}
          </View>
        ) : null}

        {/* Centered title with no surface; fades out continuously on scroll. */}
        {!searchOpen ? (
          <View
            ref={scroll?.title}
            isUserInteractionEnabled={false}
            layout={{
              position: 'absolute',
              top: topY,
              left: contentInsets.left + (adaptive ? leftInset : sideInset),
              right: contentInsets.right + (adaptive ? rightInset : sideInset),
              height: FLOATING_HEADER_BAR_HEIGHT,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: adaptive ? 'flex-start' : 'center',
              paddingHorizontal: adaptive ? 0 : spacing.md,
            }}
          >
            <Text
              color={colors.onSurface}
              fontSize={typography.titleLg.fontSize}
              lineHeight={typography.titleLg.lineHeight}
              fontWeight={typography.titleLg.fontWeight}
              numberOfLines={1}
              layout={{ flexShrink: 1 }}
            >
              {title}
            </Text>
          </View>
        ) : null}

        {/* Floating actions (top-right) */}
        {!searchOpen && hasRightActions ? (
          <View
            layout={{
              position: 'absolute',
              top: topY,
              right: contentInsets.right + spacing.pageMargin,
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.sm,
            }}
          >
            {rightContent}
            {search ? (
              <FloatingIconButton
                icon="search"
                tintColor={searchActive ? colors.primary : colors.onSurface}
                accessibilityLabel={searchTriggerLabel}
                onPress={handleToggleSearch}
              />
            ) : null}
            {directAction ? (
              <FloatingIconButton
                icon={directAction.icon}
                tintColor={
                  directAction.destructive
                    ? colors.error
                    : directAction.selected
                      ? colors.primary
                      : colors.onSurface
                }
                accessibilityLabel={directAction.accessibilityLabel ?? directAction.label}
                disabled={directAction.disabled}
                onPress={directAction.onPress}
              />
            ) : null}
            {actionsMode === 'menu' ? (
              <View
                layout={{
                  position: 'relative',
                  width: FLOATING_HEADER_BAR_HEIGHT,
                  height: FLOATING_HEADER_BAR_HEIGHT,
                }}
              >
                <View
                  isUserInteractionEnabled={false}
                  layout={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}
                >
                  <GlassBackdrop
                    cornerRadius={radii.full}
                    blurSourceRef={blurSourceRef}
                    borderColor={colors.outlineVariant}
                  />
                </View>
                <FloatingIconButton
                  icon="moreVertical"
                  surface={false}
                  accessibilityLabel={actionsMenuLabel}
                  onPress={handleToggleActionsMenu}
                />
                <AnimatedUnseenDot
                  visible={Boolean(actions?.menuActive)}
                  pulseValue={actions?.menuActiveKey ?? actions?.menuActive}
                />
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Optional floating secondary strip (e.g. timeline filter pills) */}
        {secondaryRow ? (
          <View
            layout={{
              position: 'absolute',
              top: topY + FLOATING_HEADER_BAR_HEIGHT + FLOATING_HEADER_SECONDARY_GAP,
              left: contentInsets.left + spacing.pageMargin,
              right: contentInsets.right + spacing.pageMargin,
            }}
          >
            {secondaryRow}
          </View>
        ) : null}
      </View>
      {/* Shared scrim: dismisses whichever dropdown is open */}
      <PopupScrim active={actionsMenuOpen || searchOpen} onDismiss={dismissMenus} />

      {/* Search field overlays the header row, like the FAB menu over its trigger */}
      {search ? (
        <PopupMenu
          open={searchOpen}
          origin="top-right"
          translateZ={12}
          layout={{
            position: 'absolute',
            top: topY - spacing.xs,
            left: contentInsets.left + spacing.pageMargin,
            right: contentInsets.right + spacing.pageMargin,
          }}
        >
          <MenuSurface
            layout={{}}
            cornerRadius={radii.lg}
            snapshotBackdrop={backdropImage}
            contentLayout={{
              paddingHorizontal: spacing.xs,
              paddingVertical: spacing.xxs,
            }}
          >
            <HeaderSearchField inputRef={searchInputRef} onClose={closeSearch} {...search} />
          </MenuSurface>
        </PopupMenu>
      ) : null}

      {/* Actions dropdown menu overlay */}
      {actionsMode === 'menu' ? (
        <PopupMenu
          open={actionsMenuOpen}
          origin="top-right"
          translateZ={12}
          layout={{
            position: 'absolute',
            top: topY + FLOATING_HEADER_BAR_HEIGHT + 8,
            right: contentInsets.right + spacing.pageMargin,
            width: menuWidth,
          }}
        >
          <MenuSurface
            layout={{}}
            cornerRadius={radii.lg}
            snapshotBackdrop={backdropImage}
            contentLayout={{ padding: spacing.xs, gap: spacing.xs }}
          >
            <HeaderMenuContent maxHeight={menuHeight}>
              {actions?.menuSectionLabel ? (
                <View layout={{ paddingHorizontal: spacing.md, paddingTop: spacing.xs }}>
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.labelSm.fontSize}
                    lineHeight={typography.labelSm.lineHeight}
                    fontWeight={typography.labelSm.fontWeight}
                  >
                    {actions.menuSectionLabel}
                  </Text>
                </View>
              ) : null}

              {actionItems.map((item, index) => (
                <DropdownMenuRow
                  key={item.id}
                  label={item.label}
                  icon={item.icon}
                  selected={item.selected}
                  destructive={item.destructive}
                  disabled={item.disabled}
                  accessibilityLabel={item.accessibilityLabel ?? item.label}
                  index={index}
                  onPress={() => handleSelectAction(item)}
                />
              ))}
            </HeaderMenuContent>
          </MenuSurface>
        </PopupMenu>
      ) : null}
    </HeaderBlurContext.Provider>
  )
}

function HeaderMenuContent({ children, maxHeight }: { children: ReactNode; maxHeight?: number }) {
  const { spacing } = useTheme()
  if (!maxHeight) return <>{children}</>
  return (
    <ScrollView layout={{ maxHeight }} contentInsetAdjustmentBehavior="never">
      <ScrollViewContent layout={{ gap: spacing.xs }}>{children}</ScrollViewContent>
    </ScrollView>
  )
}
