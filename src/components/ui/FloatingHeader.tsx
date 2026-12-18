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
import type { ThemeMode } from '../../domain/types'
import { captureBlurredBackdrop } from '../../native/backdropBlur'
import { useTabBarScrollReporter } from '../../navigation/TabBarScrollContext'
import { isPeerPageRoute } from '../../navigation/tabReset'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import {
  useFinancialActions,
  useFinancialPreferences,
  useProfileName,
} from '../../state/financialSelectors'
import { useInboxOptional } from '../../state/InboxStore'
import { type LayoutProps, spacing, useTheme } from '../../theme/tokens'
import { useAdaptiveContentInsets, useAdaptiveLayout } from './Adaptive'
import { useAppSidebar } from './AppSidebar'
import { countFloatingHeaderActions, getFloatingHeaderTitleInsets } from './floatingHeaderLayout'
import { GlassBackdrop } from './GlassBackdrop'
import { MenuSurface } from './MenuSurface'
import { PopupMenu, PopupScrim, useMenuRowEntrance } from './PopupMenu'
import { SheetBackButton } from './SheetHeader'
import { TextField } from './TextField'
import { useAccessibility } from './useAccessibility'
import { useDisclosureChevron } from './useDisclosureChevron'
import { usePressFeedback } from './usePressFeedback'
import { useValuePulse } from './useValuePulse'

export const FLOATING_HEADER_BAR_HEIGHT = 44
export const FLOATING_HEADER_TOP_GAP = 6
export const FLOATING_HEADER_SECONDARY_HEIGHT = 40
export const FLOATING_HEADER_SECONDARY_GAP = 8
// Chevron trailing the dropdown title (see the spacer mirroring it in the title row).
const TITLE_MENU_ICON_SIZE = 12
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
          style={{ tintColor: tintColor ?? colors.onSurface }}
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

const THEME_MENU_OPTIONS: ReadonlyArray<{
  mode: ThemeMode
  label: string
  icon: IconName
}> = [
  { mode: 'light', label: 'Claro', icon: 'sun' },
  { mode: 'dark', label: 'Oscuro', icon: 'moon' },
  { mode: 'auto', label: 'Sistema', icon: 'system' },
]

interface DropdownMenuRowProps {
  label: string
  icon?: IconName
  selected?: boolean
  accessibilityLabel: string
  index: number
  onPress: () => void
}

function DropdownMenuRow({
  label,
  icon,
  selected = false,
  accessibilityLabel,
  index,
  onPress,
}: DropdownMenuRowProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const { viewRef: rowRef, gestureRecognizers } = usePressFeedback({
    onPress,
    pressedScale: 0.985,
  })
  useMenuRowEntrance(rowRef, index)
  useAccessibility(
    rowRef,
    `${accessibilityLabel}${selected ? ', seleccionado' : ''}`,
    'button',
    true,
    selected,
    onPress,
  )

  return (
    <View
      ref={rowRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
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
            style={{ tintColor: selected ? colors.primary : colors.onSurfaceVariant }}
          />
        ) : null}
        <Text
          color={selected ? colors.primary : colors.onSurface}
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

// Reads themeMode inside the (only while-open) avatar menu subtree, so
// preference changes no longer re-render every mounted FloatingHeader.
function AvatarThemeModeRows({ onSelectTheme }: { onSelectTheme: (mode: ThemeMode) => void }) {
  const themeMode = useFinancialPreferences().themeMode
  return (
    <>
      {THEME_MENU_OPTIONS.map((option, index) => (
        <DropdownMenuRow
          key={option.mode}
          label={option.label}
          icon={option.icon}
          selected={themeMode === option.mode}
          accessibilityLabel={`Modo ${option.label}`}
          index={index + 1}
          onPress={() => onSelectTheme(option.mode)}
        />
      ))}
    </>
  )
}

interface ProfileMenuHeaderRowProps {
  profileName: string
  index: number
  onPress: () => void
}

function ProfileMenuHeaderRow({ profileName, index, onPress }: ProfileMenuHeaderRowProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const { viewRef: rowRef, gestureRecognizers } = usePressFeedback({
    onPress,
    pressedScale: 0.985,
  })
  useMenuRowEntrance(rowRef, index)
  useAccessibility(rowRef, 'Ver perfil y configuración', 'button', true, false, onPress)

  return (
    <View
      ref={rowRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        gap: spacing.sm,
      }}
      style={{ cornerRadius: radii.md }}
    >
      <AvatarBadge name={profileName} size={34} />
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          numberOfLines={1}
        >
          {profileName || 'Tu perfil'}
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={1}
        >
          Ver perfil y configuración
        </Text>
      </View>
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.labelLg.fontSize}
        lineHeight={typography.labelLg.lineHeight}
        fontWeight={typography.labelLg.fontWeight}
      >
        ›
      </Text>
    </View>
  )
}

export function useScrollingHeader() {
  const veil = useRef<ViewRef | null>(null)
  const sidebarSurface = useRef<ViewRef | null>(null)
  const opacity = useRef(0)
  const navigation = useNavigation()
  const tabBarScroll = useTabBarScrollReporter()
  const setSidebarSurface = useCallback((view: ViewRef | null) => {
    sidebarSurface.current = view
    if (view) view.opacity = opacity.current
  }, [])
  useLayoutEffect(() => {
    if (veil.current) veil.current.opacity = opacity.current
  }, [])
  useEffect(() => {
    return navigation.addListener('focus', () => {
      tabBarScroll.reset()
    })
  }, [navigation, tabBarScroll])
  const onScroll = useCallback(
    ({ contentOffset }: ScrollEvent) => {
      if (navigation.isFocused()) {
        tabBarScroll.reportScroll(contentOffset.y)
      }
      const next = Math.min(1, Math.max(0, contentOffset.y / (FLOATING_HEADER_BAR_HEIGHT / 2)))
      if (next === opacity.current) return
      opacity.current = next
      if (veil.current) veil.current.opacity = next
      if (sidebarSurface.current) sidebarSurface.current.opacity = next
    },
    [navigation, tabBarScroll],
  )
  return { veil, onScroll, setSidebarSurface }
}

interface FloatingHeaderFadeProps {
  veil?: RefObject<ViewRef | null>
  headerHeight: number
}

/** Keep the title legible across safe-area sizes, then fade below the controls. */
function FloatingHeaderFade({ headerHeight, veil }: FloatingHeaderFadeProps) {
  const { colors, spacing } = useTheme()
  const height = headerHeight + spacing.lg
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
          colors: [`${base}99`, `${base}33`, `${base}00`],
          locations: [0, (headerHeight - spacing.sm) / height, 1],
          start: { x: 0.5, y: 0 },
          end: { x: 0.5, y: 1 },
        },
      }}
    />
  )
}

export interface FloatingHeaderMenuItem {
  id: string
  label: string
  icon?: IconName
  selected?: boolean
}

/** Dropdown anchored to the centered title, e.g. the Línea temporal filter. */
export interface FloatingHeaderTitleMenu {
  /** Trigger label; the open state is appended. */
  accessibilityLabel: string
  /** Optional caption above the item list. */
  sectionLabel?: string
  items: readonly FloatingHeaderMenuItem[]
  onSelect: (id: string) => void
}

const UNSEEN_DOT_SIZE = 8
const UNSEEN_DOT_ENTER_SCALE = 0.82
const UNSEEN_DOT_EXIT_SCALE = 0.8
const UNSEEN_DOT_PULSE_SCALE = 1.12
/** Animation plus one frame, matching the surface exit convention. */
const UNSEEN_DOT_EXIT_MARGIN_MS = 30

interface AnimatedUnseenDotProps {
  visible: boolean
  pulseValue: number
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
  showAvatarMenu?: boolean
  /** Shows the sidebar button at the top-left. Defaults to true. */
  showSidebarButton?: boolean
  /** Turns the centered title into a dropdown trigger. */
  titleMenu?: FloatingHeaderTitleMenu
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
  showAvatarMenu = true,
  showSidebarButton = true,
  titleMenu,
  search,
  blurSourceRef,
}: FloatingHeaderProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const profileName = useProfileName()
  const { setThemeMode } = useFinancialActions()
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

  const [menuOpen, setMenuOpen] = useState(false)
  const [titleMenuOpen, setTitleMenuOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [backdropImage, setBackdropImage] = useState<LoadedImage | undefined>(undefined)
  const backdropTokenRef = useRef(0)
  const pendingThemeRef = useRef<ThemeMode | null>(null)
  const titleMenuChevronRef = useRef<ViewRef | null>(null)
  const searchInputRef = useRef<TextInputRef | null>(null)
  const hasSearch = search !== undefined
  useDisclosureChevron(titleMenuChevronRef, titleMenuOpen)

  const dismissMenus = useCallback(() => {
    searchInputRef.current?.blur()
    setMenuOpen(false)
    setTitleMenuOpen(false)
    setSearchOpen(false)
  }, [])

  const closeSearch = useCallback(() => {
    backdropTokenRef.current++
    searchInputRef.current?.blur()
    setSearchOpen(false)
  }, [])

  const openHeaderMenu = useCallback((kind: 'profile' | 'title' | 'search') => {
    const show = () => {
      if (kind === 'profile') setMenuOpen(true)
      else if (kind === 'title') setTitleMenuOpen(true)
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

  // Opening the sidebar (button or gesture) closes this header's dropdowns.
  useEffect(() => {
    if (sidebarOpen) {
      backdropTokenRef.current++
      dismissMenus()
    }
  }, [sidebarOpen, dismissMenus])

  useEffect(() => {
    if (!hasSearch && searchOpen) dismissMenus()
  }, [hasSearch, searchOpen, dismissMenus])

  // With the search field open over the header, Android Back closes it before leaving.
  useLayoutEffect(() => {
    if (!hasSearch || !searchOpen) return
    navigation.setOptions({ onAndroidBackPress: closeSearch })
    return () => navigation.setOptions({ onAndroidBackPress: undefined })
  }, [closeSearch, hasSearch, navigation, searchOpen])

  const handleOpenProfile = () => {
    backdropTokenRef.current++
    setMenuOpen(false)
    navigation.navigate('PerfilConfig')
  }

  // A theme switch repaints every mounted screen. Waiting for the menu to close
  // first keeps that repaint from swallowing the exit animation.
  const handleSelectTheme = (mode: ThemeMode) => {
    pendingThemeRef.current = mode
    backdropTokenRef.current++
    setMenuOpen(false)
  }

  const handleAvatarMenuClosed = () => {
    const mode = pendingThemeRef.current
    if (!mode) return
    pendingThemeRef.current = null
    setThemeMode(mode)
  }

  const handleToggleAvatarMenu = () => {
    setTitleMenuOpen(false)
    if (searchOpen) closeSearch()
    const mode = pendingThemeRef.current
    if (!menuOpen && mode) {
      pendingThemeRef.current = null
      setThemeMode(mode)
    }
    if (menuOpen) {
      backdropTokenRef.current++
      setMenuOpen(false)
      return
    }
    openHeaderMenu('profile')
  }

  const handleToggleTitleMenu = () => {
    setMenuOpen(false)
    if (searchOpen) closeSearch()
    if (titleMenuOpen) {
      backdropTokenRef.current++
      setTitleMenuOpen(false)
      return
    }
    openHeaderMenu('title')
  }

  const handleToggleSearch = () => {
    setMenuOpen(false)
    setTitleMenuOpen(false)
    if (searchOpen) {
      closeSearch()
      return
    }
    openHeaderMenu('search')
  }

  const handleSelectTitleMenuItem = (id: string) => {
    setTitleMenuOpen(false)
    titleMenu?.onSelect(id)
  }

  const unseenMessageLabel =
    unseenCount === 1
      ? '1 mensaje de bancos sin leer'
      : `${unseenCount} mensajes de bancos sin leer`
  const sidebarButtonLabel =
    unseenCount > 0 ? `Abrir menú de páginas. ${unseenMessageLabel}` : 'Abrir menú de páginas'

  const titleMenuLabel = titleMenu
    ? `${titleMenu.accessibilityLabel}, ${titleMenuOpen ? 'menú abierto' : 'menú cerrado'}`
    : undefined

  const searchActive = (search?.value.trim() ?? '') !== ''
  const searchTriggerLabel = `${search?.accessibilityLabel ?? 'Buscar'}, búsqueda ${searchOpen ? 'abierta' : 'cerrada'}${searchActive ? ', filtro activo' : ''}`
  const hasRightActions = Boolean(rightContent) || hasSearch || showAvatarMenu

  // The title has no surface of its own and stays centered on the screen:
  // both sides reserve the larger action cluster's inset, so adding a button
  // to either side never shifts it (see floatingHeaderLayout).
  const leftActions = (hasSidebarButton ? 1 : 0) + countFloatingHeaderActions(leftContent)
  const rightActions =
    (showAvatarMenu ? 1 : 0) + (hasSearch ? 1 : 0) + countFloatingHeaderActions(rightContent)
  const { sideInset, leftInset, rightInset } = getFloatingHeaderTitleInsets({
    leftActions,
    rightActions,
    pageMargin: spacing.pageMargin,
    gap: spacing.sm,
    barHeight: FLOATING_HEADER_BAR_HEIGHT,
  })

  return (
    <HeaderBlurContext.Provider value={blurSourceRef}>
      <FloatingHeaderFade headerHeight={headerHeight} veil={scroll?.veil} />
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
                  ref={scroll?.setSidebarSurface}
                  isUserInteractionEnabled={false}
                  layout={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}
                  style={{ opacity: 0 }}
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

        {/* Centered title with no surface, optionally a dropdown trigger.
          The pill stretches to the full title container and the inner row
          grows with flex: 1 (no percent widths, which do not resolve along
          this chain) so the text truncates against the real available width
          between the side insets instead of a measured-content width. */}
        {!searchOpen ? (
          <View
            layout={{
              position: 'absolute',
              top: topY,
              left: contentInsets.left + (adaptive ? leftInset : sideInset),
              right: contentInsets.right + (adaptive ? rightInset : sideInset),
              height: FLOATING_HEADER_BAR_HEIGHT,
              justifyContent: 'center',
            }}
          >
            <FloatingPill
              onPress={titleMenu ? handleToggleTitleMenu : undefined}
              accessibilityLabel={titleMenuLabel}
              surface={false}
              layout={{ alignSelf: 'stretch' }}
            >
              <View
                layout={{
                  flex: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: adaptive ? 'flex-start' : 'center',
                  paddingHorizontal: adaptive ? 0 : spacing.md,
                  gap: spacing.sm,
                }}
              >
                {/* Optical centering: the row centers text + chevron as a group, but
                the thin, muted chevron carries almost no visual weight, so the
                text reads shifted left of screen center. This invisible spacer
                mirrors the chevron (width + the row's gap on both sides), which
                shifts the group right until the text itself sits on center. */}
                {titleMenu && !adaptive ? (
                  <View
                    isUserInteractionEnabled={false}
                    layout={{ width: TITLE_MENU_ICON_SIZE, height: TITLE_MENU_ICON_SIZE }}
                  />
                ) : null}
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
                {titleMenu ? (
                  <View
                    ref={titleMenuChevronRef}
                    layout={{ width: TITLE_MENU_ICON_SIZE, height: TITLE_MENU_ICON_SIZE }}
                  >
                    <Icon
                      name="arrow"
                      resizeMode="contain"
                      layout={{ width: TITLE_MENU_ICON_SIZE, height: TITLE_MENU_ICON_SIZE }}
                      style={{ tintColor: colors.onSurfaceVariant }}
                    />
                  </View>
                ) : null}
              </View>
            </FloatingPill>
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
            {showAvatarMenu ? (
              <FloatingPill
                onPress={handleToggleAvatarMenu}
                accessibilityLabel="Menú de perfil y modos de color"
                layout={{ width: FLOATING_HEADER_BAR_HEIGHT }}
              >
                <AvatarBadge
                  name={profileName}
                  size={FLOATING_HEADER_BAR_HEIGHT}
                  background="none"
                />
              </FloatingPill>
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
      <PopupScrim active={menuOpen || titleMenuOpen || searchOpen} onDismiss={dismissMenus} />

      {/* Title dropdown (e.g. timeline filter) */}
      {titleMenu ? (
        <PopupMenu
          open={titleMenuOpen}
          origin="top-left"
          translateZ={12}
          layout={{
            position: 'absolute',
            top: topY + FLOATING_HEADER_BAR_HEIGHT + 8,
            left: contentInsets.left + (adaptive ? spacing.pageMargin : sideInset),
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
              {titleMenu.sectionLabel ? (
                <View layout={{ paddingHorizontal: spacing.md, paddingTop: spacing.xs }}>
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.labelSm.fontSize}
                    lineHeight={typography.labelSm.lineHeight}
                    fontWeight={typography.labelSm.fontWeight}
                  >
                    {titleMenu.sectionLabel}
                  </Text>
                </View>
              ) : null}

              {titleMenu.items.map((item, index) => (
                <DropdownMenuRow
                  key={item.id}
                  label={item.label}
                  icon={item.icon}
                  selected={item.selected}
                  accessibilityLabel={item.label}
                  index={index}
                  onPress={() => handleSelectTitleMenuItem(item.id)}
                />
              ))}
            </HeaderMenuContent>
          </MenuSurface>
        </PopupMenu>
      ) : null}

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

      {/* Avatar dropdown menu overlay */}
      {showAvatarMenu ? (
        <PopupMenu
          open={menuOpen}
          origin="top-right"
          translateZ={12}
          onClosed={handleAvatarMenuClosed}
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
              <ProfileMenuHeaderRow
                profileName={profileName}
                index={0}
                onPress={handleOpenProfile}
              />

              <View
                layout={{ height: 1, marginHorizontal: spacing.sm }}
                style={{ background: colors.outlineVariant }}
              />

              <View layout={{ paddingHorizontal: spacing.md, paddingTop: spacing.xs }}>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.labelSm.fontSize}
                  lineHeight={typography.labelSm.lineHeight}
                  fontWeight={typography.labelSm.fontWeight}
                >
                  Modo de color
                </Text>
              </View>

              <AvatarThemeModeRows onSelectTheme={handleSelectTheme} />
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
