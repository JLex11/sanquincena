import { Platform } from 'nitro-ui-core'
import { isLiquidGlassSupported, LiquidGlassView } from 'nitro-ui-glass'
import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import type { ThemeMode } from '../../domain/types'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import {
  useFinancialActions,
  useFinancialPreferences,
  useProfileName,
} from '../../state/financialSelectors'
import {
  hairlineBorderLayout,
  hairlineBorderStyle,
  type LayoutProps,
  safeBoxShadow,
  useTheme,
} from '../../theme/tokens'
import { useAppSidebar } from './AppSidebar'
import { countFloatingHeaderActions, getFloatingHeaderTitleInsets } from './floatingHeaderLayout'
import { PopupMenu, PopupScrim, useMenuRowEntrance } from './PopupMenu'
import { useAccessibility } from './useAccessibility'
import { usePressFeedback } from './usePressFeedback'

export const FLOATING_HEADER_BAR_HEIGHT = 44
export const FLOATING_HEADER_TOP_GAP = 6
export const FLOATING_HEADER_SECONDARY_HEIGHT = 40
export const FLOATING_HEADER_SECONDARY_GAP = 8
// Material 3's default bottom navigation height; the labels stay hidden but the
// bar keeps its original footprint.
export const TAB_BAR_HEIGHT = 80
export const TAB_BAR_FADE_HEIGHT = 28

export function getFloatingHeaderContentOffset(insetTop: number, hasSecondaryRow = false): number {
  return (
    insetTop +
    FLOATING_HEADER_TOP_GAP +
    FLOATING_HEADER_BAR_HEIGHT +
    (hasSecondaryRow ? FLOATING_HEADER_SECONDARY_GAP + FLOATING_HEADER_SECONDARY_HEIGHT : 0) +
    14
  )
}

export function getFloatingBottomContentOffset(insetBottom: number): number {
  return Platform.OS === 'android'
    ? insetBottom + TAB_BAR_HEIGHT + TAB_BAR_FADE_HEIGHT + 12
    : Math.max(insetBottom, 16) + 24
}

export interface FloatingPillProps {
  children: ReactNode
  onPress?: () => void
  accessibilityLabel?: string
  accessibilityIdentifier?: string
  layout?: LayoutProps
  /** Draws the translucent pill surface (background or glass). Defaults to true. */
  surface?: boolean
  /** Draws the elevation shadow. Defaults to true. */
  shadow?: boolean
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
  shadow = true,
  disabled = false,
}: FloatingPillProps) {
  const { isDark, radii, scheme } = useTheme()
  const interactive = Boolean(onPress) && !disabled
  const { viewRef, gestureRecognizers } = usePressFeedback({
    enabled: interactive,
    onPress: () => onPress?.(),
    pressedScale: 0.95,
  })
  useAccessibility(viewRef, accessibilityLabel, 'button', interactive, false, () => {
    if (!disabled) onPress?.()
  }, accessibilityIdentifier)

  const fallbackBackground = isDark ? '#2A2A2AE8' : '#FFFFFFEB'
  const pillShadow =
    surface && shadow
      ? safeBoxShadow([
          {
            offsetX: 0,
            offsetY: 3,
            blurRadius: 12,
            color: isDark ? '#00000050' : '#00000014',
          },
        ])
      : undefined

  if (surface && isLiquidGlassSupported) {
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
        style={{ cornerRadius: radii.full, opacity: disabled ? 0.45 : 1 }}
      >
        <LiquidGlassView
          interactive={interactive}
          colorScheme={scheme}
          layout={{
            height: FLOATING_HEADER_BAR_HEIGHT,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          style={{ cornerRadius: radii.full }}
        >
          {children}
        </LiquidGlassView>
      </View>
    )
  }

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
        background: surface ? fallbackBackground : undefined,
        cornerRadius: radii.full,
        opacity: disabled ? 0.45 : 1,
        ...(surface && shadow && pillShadow ? { boxShadow: pillShadow } : {}),
      }}
    >
      {children}
    </View>
  )
}

export interface FloatingIconButtonProps {
  icon: IconName
  accessibilityLabel: string
  accessibilityIdentifier?: string
  onPress: () => void
  tintColor?: string
  disabled?: boolean
}

export function FloatingIconButton({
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
}

export function AvatarBadge({ name, size = 30 }: AvatarBadgeProps) {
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
        background: colors.primaryContainer,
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

interface FloatingHeaderFadeProps {
  /** Height of the atmospheric veil, usually computed from the safe-area inset. */
  height: number
}

/** Top gradient veil that lets scrolled content glide behind the status bar. */
function FloatingHeaderFade({ height }: FloatingHeaderFadeProps) {
  const { colors } = useTheme()
  return (
    <View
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
          colors: [`${colors.background}FA`, `${colors.background}D8`, `${colors.background}00`],
          locations: [0, 0.56, 1],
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

export interface FloatingHeaderProps {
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
}

export function FloatingHeader({
  title,
  leftContent,
  rightContent,
  secondaryRow,
  showAvatarMenu = true,
  showSidebarButton = true,
  titleMenu,
}: FloatingHeaderProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const profileName = useProfileName()
  const { setThemeMode } = useFinancialActions()
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const sidebar = useAppSidebar()
  const route = useRoute()
  const routeName = route.name
  // Without the provider there is nothing to open: hide the button entirely.
  const hasSidebarButton = showSidebarButton && sidebar !== null
  const sidebarOpen = sidebar?.open ?? false
  const insets = useSafeAreaInsets()
  const topY = insets.top + FLOATING_HEADER_TOP_GAP
  const hasSecondary = Boolean(secondaryRow)
  const fadeHeight =
    topY +
    FLOATING_HEADER_BAR_HEIGHT +
    (hasSecondary ? FLOATING_HEADER_SECONDARY_GAP + FLOATING_HEADER_SECONDARY_HEIGHT : 0) +
    24

  const [menuOpen, setMenuOpen] = useState(false)
  const [titleMenuOpen, setTitleMenuOpen] = useState(false)
  const pendingThemeRef = useRef<ThemeMode | null>(null)

  useEffect(() => {
    const unsubscribe = navigation.addListener('blur', () => {
      setMenuOpen(false)
      setTitleMenuOpen(false)
    })
    return unsubscribe
  }, [navigation])

  // Report focus to the sidebar so its swipe gesture only arms on this screen.
  useEffect(() => {
    if (!hasSidebarButton) return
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
  }, [navigation, routeName, hasSidebarButton, sidebar])

  // Opening the sidebar (button or gesture) closes this header's dropdowns.
  useEffect(() => {
    if (sidebarOpen) {
      setMenuOpen(false)
      setTitleMenuOpen(false)
    }
  }, [sidebarOpen])

  const handleOpenProfile = () => {
    setMenuOpen(false)
    navigation.navigate('PerfilConfig')
  }

  // A theme switch repaints every mounted screen. Waiting for the menu to close
  // first keeps that repaint from swallowing the exit animation.
  const handleSelectTheme = (mode: ThemeMode) => {
    pendingThemeRef.current = mode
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
    const mode = pendingThemeRef.current
    if (!menuOpen && mode) {
      pendingThemeRef.current = null
      setThemeMode(mode)
    }
    setMenuOpen((prev) => !prev)
  }

  const handleToggleTitleMenu = () => {
    setMenuOpen(false)
    setTitleMenuOpen((prev) => !prev)
  }

  const handleSelectTitleMenuItem = (id: string) => {
    setTitleMenuOpen(false)
    titleMenu?.onSelect(id)
  }

  const titleMenuLabel = titleMenu
    ? `${titleMenu.accessibilityLabel}, ${titleMenuOpen ? 'menú abierto' : 'menú cerrado'}`
    : undefined

  const hasRightActions = Boolean(rightContent) || showAvatarMenu

  // The title has no surface of its own and stays centered on the screen:
  // both sides reserve the larger action cluster's inset, so adding a button
  // to either side never shifts it (see floatingHeaderLayout).
  const leftActions = (hasSidebarButton ? 1 : 0) + countFloatingHeaderActions(leftContent)
  const rightActions = (showAvatarMenu ? 1 : 0) + countFloatingHeaderActions(rightContent)
  const { sideInset } = getFloatingHeaderTitleInsets({
    leftActions,
    rightActions,
    pageMargin: spacing.pageMargin,
    gap: spacing.sm,
    barHeight: FLOATING_HEADER_BAR_HEIGHT,
  })

  return (
    <>
      {/* Top atmospheric fade so scrolled content glides behind status bar & floating pills */}
      <FloatingHeaderFade height={fadeHeight} />

      {/* Sidebar button and any left actions (top-left) */}
      {hasSidebarButton || leftContent ? (
        <View
          layout={{
            position: 'absolute',
            top: topY,
            left: spacing.pageMargin,
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
          }}
        >
          {hasSidebarButton ? (
            <FloatingIconButton
              icon="menu"
              accessibilityLabel="Abrir menú de páginas"
              onPress={() => sidebar?.openSidebar()}
            />
          ) : null}
          {leftContent}
        </View>
      ) : null}

      {/* Centered title with no surface, optionally a dropdown trigger.
          The pill stretches to the full title container and the inner row
          grows with flex: 1 (no percent widths, which do not resolve along
          this chain) so the text truncates against the real available width
          between the side insets instead of a measured-content width. */}
      <View
        layout={{
          position: 'absolute',
          top: topY,
          left: sideInset,
          right: sideInset,
          height: FLOATING_HEADER_BAR_HEIGHT,
          justifyContent: 'center',
        }}
      >
        <FloatingPill
          onPress={titleMenu ? handleToggleTitleMenu : undefined}
          accessibilityLabel={titleMenuLabel}
          surface={false}
          shadow={false}
          layout={{ alignSelf: 'stretch' }}
        >
          <View
            layout={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: spacing.md,
              gap: spacing.sm,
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
            {titleMenu ? (
              <Icon
                name="arrow"
                resizeMode="contain"
                layout={{ width: 12, height: 12 }}
                style={{
                  tintColor: colors.onSurfaceVariant,
                  rotate: titleMenuOpen ? -90 : 90,
                }}
              />
            ) : null}
          </View>
        </FloatingPill>
      </View>

      {/* Floating actions (top-right) */}
      {hasRightActions ? (
        <View
          layout={{
            position: 'absolute',
            top: topY,
            right: spacing.pageMargin,
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
          }}
        >
          {rightContent}
          {showAvatarMenu ? (
            <FloatingPill
              onPress={handleToggleAvatarMenu}
              accessibilityLabel="Menú de perfil y modos de color"
              layout={{ width: FLOATING_HEADER_BAR_HEIGHT }}
              surface={false}
              shadow={false}
            >
              <AvatarBadge name={profileName} size={FLOATING_HEADER_BAR_HEIGHT} />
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
            left: spacing.pageMargin,
            right: spacing.pageMargin,
          }}
        >
          {secondaryRow}
        </View>
      ) : null}

      {/* Shared scrim: dismisses whichever dropdown is open */}
      <PopupScrim
        active={menuOpen || titleMenuOpen}
        onDismiss={() => {
          setMenuOpen(false)
          setTitleMenuOpen(false)
        }}
      />

      {/* Title dropdown (e.g. timeline filter) */}
      {titleMenu ? (
        <PopupMenu
          open={titleMenuOpen}
          origin="top-left"
          translateZ={12}
          layout={{
            position: 'absolute',
            top: topY + FLOATING_HEADER_BAR_HEIGHT + 8,
            left: sideInset,
            width: 248,
            padding: spacing.xs,
            gap: spacing.xs,
            ...hairlineBorderLayout(1),
          }}
          style={{
            background: colors.surface,
            cornerRadius: radii.lg,
            ...hairlineBorderStyle(colors, colors.outlineVariant),
          }}
        >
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
            right: spacing.pageMargin,
            width: 248,
            padding: spacing.xs,
            gap: spacing.xs,
            ...hairlineBorderLayout(1),
          }}
          style={{
            background: colors.surface,
            cornerRadius: radii.lg,
            ...hairlineBorderStyle(colors, colors.outlineVariant),
          }}
        >
          <ProfileMenuHeaderRow profileName={profileName} index={0} onPress={handleOpenProfile} />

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
        </PopupMenu>
      ) : null}
    </>
  )
}
