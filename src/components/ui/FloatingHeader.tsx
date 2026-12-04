import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform } from 'nitro-ui-core';
import { isLiquidGlassSupported, LiquidGlassView } from 'nitro-ui-glass';
import { useNavigation } from 'nitro-ui-navigation';
import {
  AnimationCurve,
  Image,
  type ImageProps,
  TapGestureRecognizer,
  Text,
  View,
  type ViewRef,
  useSafeAreaInsets,
} from 'nitro-ui-renderer';
import { icons } from '../../assets/icons';
import type { ThemeMode } from '../../domain/types';
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types';
import { useFinancialStore } from '../../state/FinancialStore';
import {
  type LayoutProps,
  hairlineBorderLayout,
  hairlineBorderStyle,
  safeBoxShadow,
  useTheme,
} from '../../theme/tokens';
import { useAccessibility } from './useAccessibility';

export const FLOATING_HEADER_BAR_HEIGHT = 44;
export const FLOATING_HEADER_TOP_GAP = 6;
export const FLOATING_HEADER_SECONDARY_HEIGHT = 40;
export const FLOATING_HEADER_SECONDARY_GAP = 8;
export const COMPACT_TAB_BAR_HEIGHT = 52;
export const COMPACT_TAB_BAR_FADE_HEIGHT = 28;

export function getFloatingHeaderContentOffset(
  insetTop: number,
  hasSecondaryRow = false,
): number {
  return (
    insetTop +
    FLOATING_HEADER_TOP_GAP +
    FLOATING_HEADER_BAR_HEIGHT +
    (hasSecondaryRow
      ? FLOATING_HEADER_SECONDARY_GAP + FLOATING_HEADER_SECONDARY_HEIGHT
      : 0) +
    14
  );
}

export function getFloatingBottomContentOffset(insetBottom: number): number {
  return Platform.OS === 'android'
    ? insetBottom + COMPACT_TAB_BAR_HEIGHT + COMPACT_TAB_BAR_FADE_HEIGHT + 12
    : Math.max(insetBottom, 16) + 24;
}

export interface FloatingPillProps {
  children: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  layout?: LayoutProps;
}

export function FloatingPill({
  children,
  onPress,
  accessibilityLabel,
  layout,
}: FloatingPillProps) {
  const { colors, isDark, motion, radii, scheme } = useTheme();
  const viewRef = useRef<ViewRef | null>(null);
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;

  useAccessibility(
    viewRef,
    accessibilityLabel,
    'button',
    Boolean(onPress),
    false,
    () => onPressRef.current?.(),
  );

  const [tapGesture] = useState(() => new TapGestureRecognizer());
  const gestureRecognizers = useMemo(
    () => (onPress ? [tapGesture] : undefined),
    [onPress, tapGesture],
  );

  useEffect(() => {
    tapGesture.isEnabled = Boolean(onPress);
    tapGesture.onTap = () => {
      const cb = onPressRef.current;
      if (!cb) return;
      const view = viewRef.current;
      if (view) {
        view
          .animate(motion.stateChange * 0.45, AnimationCurve.EaseOut, () => {
            view.setScale(0.95, 0.95, 1);
          })
          .startAnimation();
        view
          .animateSpring(motion.stateChange, 0.82, () => {
            view.setScale(1, 1, 1);
          })
          .startAnimation(motion.stateChange * 0.4);
      }
      cb();
    };
  }, [onPress, tapGesture, motion.stateChange]);

  useEffect(() => {
    return () => {
      tapGesture.dispose();
    };
  }, [tapGesture]);

  const fallbackBackground = isDark ? '#2A2A2AE8' : '#FFFFFFEB';
  const shadow = safeBoxShadow([
    {
      offsetX: 0,
      offsetY: 3,
      blurRadius: 12,
      color: isDark ? '#00000050' : '#00000014',
    },
  ]);

  if (isLiquidGlassSupported) {
    return (
      <View
        ref={viewRef}
        gestureRecognizers={gestureRecognizers}
        isUserInteractionEnabled={Boolean(onPress)}
        layout={{
          height: FLOATING_HEADER_BAR_HEIGHT,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          ...layout,
        }}
        style={{ cornerRadius: radii.full }}
      >
        <LiquidGlassView
          interactive={Boolean(onPress)}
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
    );
  }

  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled={Boolean(onPress)}
      layout={{
        height: FLOATING_HEADER_BAR_HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        ...hairlineBorderLayout(1),
        ...layout,
      }}
      style={{
        background: fallbackBackground,
        cornerRadius: radii.full,
        ...hairlineBorderStyle(colors, colors.outlineVariant),
        ...(shadow ? { boxShadow: shadow } : {}),
      }}
    >
      {children}
    </View>
  );
}

export interface FloatingIconButtonProps {
  icon: ImageProps['image'];
  accessibilityLabel: string;
  onPress: () => void;
  tintColor?: string;
}

export function FloatingIconButton({
  icon,
  accessibilityLabel,
  onPress,
  tintColor,
}: FloatingIconButtonProps) {
  const { colors } = useTheme();
  return (
    <FloatingPill
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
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
        <Image
          image={icon}
          resizeMode="contain"
          layout={{ width: 18, height: 18 }}
          style={{ tintColor: tintColor ?? colors.onSurface }}
        />
      </View>
    </FloatingPill>
  );
}

export function getAvatarInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);
  if (parts.length === 0) return '';
  if (parts.length === 1) {
    return parts[0]!.slice(0, 1).toUpperCase();
  }
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}

export interface AvatarBadgeProps {
  name: string;
  size?: number;
}

export function AvatarBadge({ name, size = 30 }: AvatarBadgeProps) {
  const { colors, radii, typography } = useTheme();
  const initials = getAvatarInitials(name);
  const iconSize = Math.round(size * 0.56);
  const fontSize =
    size >= 48 ? typography.headlineMd.fontSize : size >= 34 ? typography.labelLg.fontSize : typography.labelMd.fontSize;
  const lineHeight =
    size >= 48 ? typography.headlineMd.lineHeight : size >= 34 ? typography.labelLg.lineHeight : typography.labelMd.lineHeight;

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
        <Image
          image={icons.user}
          resizeMode="contain"
          layout={{ width: iconSize, height: iconSize }}
          style={{ tintColor: colors.primary }}
        />
      )}
    </View>
  );
}

const THEME_MENU_OPTIONS: ReadonlyArray<{
  mode: ThemeMode;
  label: string;
  icon: ImageProps['image'];
}> = [
  { mode: 'light', label: 'Claro', icon: icons.sun },
  { mode: 'dark', label: 'Oscuro', icon: icons.moon },
  { mode: 'auto', label: 'Sistema', icon: icons.system },
];

interface DropdownMenuRowProps {
  label: string;
  icon: ImageProps['image'];
  selected?: boolean;
  accessibilityLabel: string;
  onPress: () => void;
}

function DropdownMenuRow({
  label,
  icon,
  selected = false,
  accessibilityLabel,
  onPress,
}: DropdownMenuRowProps) {
  const { colors, motion, radii, spacing, typography } = useTheme();
  const rowRef = useRef<ViewRef | null>(null);
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;

  useAccessibility(
    rowRef,
    `${accessibilityLabel}${selected ? ', seleccionado' : ''}`,
    'button',
    true,
    selected,
    () => onPressRef.current(),
  );

  const [tapGesture] = useState(() => new TapGestureRecognizer());
  const gestureRecognizers = useMemo(() => [tapGesture], [tapGesture]);

  useEffect(() => {
    tapGesture.onTap = () => {
      const view = rowRef.current;
      if (view) {
        view
          .animate(motion.stateChange * 0.45, AnimationCurve.EaseOut, () => {
            view.setScale(0.97, 0.97, 1);
          })
          .startAnimation();
        view
          .animateSpring(motion.stateChange, 0.85, () => {
            view.setScale(1, 1, 1);
          })
          .startAnimation(motion.stateChange * 0.4);
      }
      onPressRef.current();
    };
  }, [tapGesture, motion.stateChange]);

  useEffect(() => {
    return () => {
      tapGesture.dispose();
    };
  }, [tapGesture]);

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
        <Image
          image={icon}
          resizeMode="contain"
          layout={{ width: 16, height: 16 }}
          style={{ tintColor: selected ? colors.primary : colors.onSurfaceVariant }}
        />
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
        <Image
          image={icons.check}
          resizeMode="contain"
          layout={{ width: 15, height: 15 }}
          style={{ tintColor: colors.primary }}
        />
      ) : null}
    </View>
  );
}

interface ProfileMenuHeaderRowProps {
  profileName: string;
  onPress: () => void;
}

function ProfileMenuHeaderRow({ profileName, onPress }: ProfileMenuHeaderRowProps) {
  const { colors, motion, radii, spacing, typography } = useTheme();
  const rowRef = useRef<ViewRef | null>(null);
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;

  useAccessibility(
    rowRef,
    'Ver perfil y configuración',
    'button',
    true,
    false,
    () => onPressRef.current(),
  );

  const [tapGesture] = useState(() => new TapGestureRecognizer());
  const gestureRecognizers = useMemo(() => [tapGesture], [tapGesture]);

  useEffect(() => {
    tapGesture.onTap = () => {
      const view = rowRef.current;
      if (view) {
        view
          .animate(motion.stateChange * 0.45, AnimationCurve.EaseOut, () => {
            view.setScale(0.97, 0.97, 1);
          })
          .startAnimation();
        view
          .animateSpring(motion.stateChange, 0.85, () => {
            view.setScale(1, 1, 1);
          })
          .startAnimation(motion.stateChange * 0.4);
      }
      onPressRef.current();
    };
  }, [tapGesture, motion.stateChange]);

  useEffect(() => {
    return () => {
      tapGesture.dispose();
    };
  }, [tapGesture]);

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
      <View layout={{ flex: 1, gap: 1 }}>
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
  );
}

export interface FloatingHeaderProps {
  title: string;
  subtitle?: string;
  rightContent?: ReactNode;
  secondaryRow?: ReactNode;
  showAvatarMenu?: boolean;
}

export function FloatingHeader({
  title,
  subtitle,
  rightContent,
  secondaryRow,
  showAvatarMenu = true,
}: FloatingHeaderProps) {
  const { colors, isDark, motion, radii, spacing, typography } = useTheme();
  const { profileName, preferences, setThemeMode } = useFinancialStore();
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>();
  const insets = useSafeAreaInsets();
  const topY = insets.top + FLOATING_HEADER_TOP_GAP;
  const hasSecondary = Boolean(secondaryRow);
  const fadeHeight =
    topY +
    FLOATING_HEADER_BAR_HEIGHT +
    (hasSecondary
      ? FLOATING_HEADER_SECONDARY_GAP + FLOATING_HEADER_SECONDARY_HEIGHT
      : 0) +
    24;

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<ViewRef | null>(null);
  const [backdropTap] = useState(() => new TapGestureRecognizer());
  const backdropRecognizers = useMemo(() => [backdropTap], [backdropTap]);

  useEffect(() => {
    backdropTap.onTap = () => {
      setMenuOpen(false);
    };
  }, [backdropTap]);

  useEffect(() => {
    return () => {
      backdropTap.dispose();
    };
  }, [backdropTap]);

  useEffect(() => {
    const unsubscribe = navigation.addListener('blur', () => {
      setMenuOpen(false);
    });
    return unsubscribe;
  }, [navigation]);

  useLayoutEffect(() => {
    if (!menuOpen) return;
    const view = menuRef.current;
    if (!view) return;
    view.setScale(0.94, 0.94, 1);
    view.setTranslation(0, -6, 12);
    view.opacity = 0;
    view
      .animateSpring(motion.stateChange, 0.86, () => {
        view.setScale(1, 1, 1);
        view.setTranslation(0, 0, 12);
        view.opacity = 1;
      })
      .startAnimation();
  }, [menuOpen, motion.stateChange]);

  const menuShadow = safeBoxShadow([
    {
      offsetX: 0,
      offsetY: 8,
      blurRadius: 24,
      color: isDark ? '#00000070' : '#0000001F',
    },
  ]);

  const handleOpenProfile = () => {
    setMenuOpen(false);
    navigation.navigate('PerfilConfig');
  };

  const handleSelectTheme = (mode: ThemeMode) => {
    setMenuOpen(false);
    setThemeMode(mode);
  };

  const hasRightActions = Boolean(rightContent) || showAvatarMenu;

  return (
    <>
      {/* Top atmospheric fade so scrolled content glides behind status bar & floating pills */}
      <View
        isUserInteractionEnabled={false}
        layout={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: fadeHeight,
        }}
        style={{
          background: {
            type: 'linear-gradient',
            colors: [
              `${colors.background}FA`,
              `${colors.background}D8`,
              `${colors.background}00`,
            ],
            locations: [0, 0.56, 1],
            start: { x: 0.5, y: 0 },
            end: { x: 0.5, y: 1 },
          },
        }}
      />

      {/* Floating title pill (top-left) */}
      <View
        layout={{
          position: 'absolute',
          top: topY,
          left: spacing.pageMargin,
          maxWidth: rightContent && showAvatarMenu ? '58%' : '66%',
        }}
      >
        <FloatingPill>
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: spacing.lg,
              gap: spacing.sm,
            }}
          >
            <Text
              color={colors.onSurface}
              fontSize={typography.titleLg.fontSize}
              lineHeight={typography.titleLg.lineHeight}
              fontWeight={typography.titleLg.fontWeight}
              numberOfLines={1}
            >
              {title}
            </Text>
            {subtitle ? (
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelSm.fontSize}
                lineHeight={typography.labelSm.lineHeight}
                fontWeight={typography.labelSm.fontWeight}
                numberOfLines={1}
              >
                {subtitle}
              </Text>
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
              onPress={() => setMenuOpen((prev) => !prev)}
              accessibilityLabel="Menú de perfil y modos de color"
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
                <AvatarBadge name={profileName} size={30} />
              </View>
            </FloatingPill>
          ) : null}
        </View>
      ) : null}

      {/* Optional floating secondary strip (e.g. timeline filter pills) */}
      {secondaryRow ? (
        <View
          layout={{
            position: 'absolute',
            top:
              topY +
              FLOATING_HEADER_BAR_HEIGHT +
              FLOATING_HEADER_SECONDARY_GAP,
            left: spacing.pageMargin,
            right: spacing.pageMargin,
          }}
        >
          {secondaryRow}
        </View>
      ) : null}

      {/* Avatar dropdown menu overlay */}
      {showAvatarMenu && menuOpen ? (
        <>
          <View
            gestureRecognizers={backdropRecognizers}
            isUserInteractionEnabled
            layout={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
            }}
            style={{
              background: isDark ? '#00000040' : '#00000018',
              translateZ: 10,
            }}
          />

          <View
            ref={menuRef}
            isUserInteractionEnabled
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
              translateZ: 12,
              ...hairlineBorderStyle(colors, colors.outlineVariant),
              ...(menuShadow ? { boxShadow: menuShadow } : {}),
            }}
          >
            <ProfileMenuHeaderRow
              profileName={profileName}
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

            {THEME_MENU_OPTIONS.map((option) => (
              <DropdownMenuRow
                key={option.mode}
                label={option.label}
                icon={option.icon}
                selected={preferences.themeMode === option.mode}
                accessibilityLabel={`Modo ${option.label}`}
                onPress={() => handleSelectTheme(option.mode)}
              />
            ))}
          </View>
        </>
      ) : null}
    </>
  );
}
