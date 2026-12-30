import {
  AnimationCurve,
  Application,
  type BoxShadow,
  type ColorValue,
  type FontAsset,
  useColorScheme,
  type ViewProps,
} from 'nitro-ui-renderer'
import { createContext, createElement, type ReactNode, useContext } from 'react'
import tabularBoldFont from '../assets/fonts/NotoSansMono-Bold.ttf'
import tabularRegularFont from '../assets/fonts/NotoSansMono-Regular.ttf'
import textTabularFont from '../assets/fonts/OpenSans-Regular.ttf'
import type { ProfileId } from '../domain/profiles'
import { getDeviceFontScale, scaleTypography } from './fontScale'
import { getDeviceReducedMotion, resolveMotion } from './reducedMotion'

export type LayoutProps = NonNullable<ViewProps['layout']>
export type ViewStyleProps = NonNullable<ViewProps['style']>

export type ThemeMode = 'light' | 'dark' | 'auto'
export type ResolvedColorScheme = 'light' | 'dark'

export interface ThemePalette {
  readonly primary: string
  readonly onPrimary: string
  readonly primaryContainer: string
  readonly onPrimaryContainer: string
  readonly secondary: string
  readonly onSecondary: string
  readonly secondaryContainer: string
  readonly onSecondaryContainer: string
  readonly tertiary: string
  readonly onTertiary: string
  readonly tertiaryContainer: string
  readonly onTertiaryContainer: string
  readonly error: string
  readonly onError: string
  readonly errorContainer: string
  readonly onErrorContainer: string
  readonly background: string
  readonly onBackground: string
  readonly canvas: string
  readonly surfaceFade: string
  readonly backgroundFade: string
  readonly surface: string
  readonly surfaceContainerLowest: string
  readonly surfaceContainerLow: string
  readonly surfaceContainer: string
  readonly surfaceContainerHigh: string
  readonly onSurface: string
  readonly onSurfaceVariant: string
  readonly outline: string
  readonly outlineVariant: string
  readonly accent: string
  readonly positive: string
  readonly positiveContainer: string
  readonly onPositiveContainer: string
  readonly warning: string
  readonly warningContainer: string
  readonly onWarningContainer: string
  readonly scrim: string
}

export const lightPalette: ThemePalette = {
  primary: '#006950',
  onPrimary: '#FFFFFF',
  primaryContainer: '#E6F4EE',
  onPrimaryContainer: '#00382A',
  secondary: '#3C6657',
  onSecondary: '#FFFFFF',
  secondaryContainer: '#BEEDD9',
  onSecondaryContainer: '#09372A',
  tertiary: '#9A3F35',
  onTertiary: '#FFFFFF',
  tertiaryContainer: '#FFDAD5',
  onTertiaryContainer: '#5F140F',
  error: '#BA1A1A',
  onError: '#FFFFFF',
  errorContainer: '#FFDAD6',
  onErrorContainer: '#93000A',
  background: '#F9F9F9',
  onBackground: '#0D0D0D',
  canvas: '#FFFFFF',
  surfaceFade: '#FFFFFF',
  backgroundFade: '#F9F9F9',
  surface: '#FFFFFF',
  surfaceContainerLowest: '#FFFFFF',
  surfaceContainerLow: '#F4F4F4',
  surfaceContainer: '#ECECEC',
  surfaceContainerHigh: '#E3E3E3',
  onSurface: '#0D0D0D',
  onSurfaceVariant: '#5D5D5D',
  outline: '#8E8E8E',
  outlineVariant: '#E5E5E5',
  accent: '#10A37F',
  positive: '#006950',
  positiveContainer: '#E6F4EE',
  onPositiveContainer: '#00382A',
  warning: '#F59E0B',
  warningContainer: '#FEF3C7',
  onWarningContainer: '#92400E',
  scrim: '#00000066',
}

export const darkPalette: ThemePalette = {
  primary: '#19C37D',
  onPrimary: '#052E1E',
  primaryContainer: '#1E3A2F',
  onPrimaryContainer: '#A7F3D0',
  secondary: '#B4B4B4',
  onSecondary: '#000000',
  secondaryContainer: '#2F2F2F',
  onSecondaryContainer: '#ECECEC',
  tertiary: '#F87171',
  onTertiary: '#450A0A',
  tertiaryContainer: '#3B1D1D',
  onTertiaryContainer: '#FECACA',
  error: '#F87171',
  onError: '#450A0A',
  errorContainer: '#3B1D1D',
  onErrorContainer: '#FECACA',
  background: '#000000',
  onBackground: '#ECECEC',
  canvas: '#000000',
  surfaceFade: '#000000',
  backgroundFade: '#000000',
  surface: '#2A2A2A',
  surfaceContainerLowest: '#000000',
  surfaceContainerLow: '#262626',
  surfaceContainer: '#2F2F2F',
  surfaceContainerHigh: '#383838',
  onSurface: '#ECECEC',
  onSurfaceVariant: '#B4B4B4',
  outline: '#8E8E8E',
  outlineVariant: '#363636',
  accent: '#10A37F',
  positive: '#19C37D',
  positiveContainer: '#1E3A2F',
  onPositiveContainer: '#A7F3D0',
  warning: '#F59E0B',
  warningContainer: '#3B2E14',
  onWarningContainer: '#FDE68A',
  scrim: '#00000066',
}

export const businessLightPalette: ThemePalette = {
  ...lightPalette,
  primary: '#B84A14',
  onPrimary: '#FFFFFF',
  primaryContainer: '#FDEEE6',
  onPrimaryContainer: '#4A1904',
  secondary: '#7C4A33',
  onSecondary: '#FFFFFF',
  secondaryContainer: '#F5D5C4',
  onSecondaryContainer: '#331507',
  accent: '#D96226',
  warning: '#CA8A04',
  warningContainer: '#FEF9C3',
  onWarningContainer: '#713F12',
}

export const businessDarkPalette: ThemePalette = {
  ...darkPalette,
  primary: '#F5945C',
  onPrimary: '#2C1204',
  primaryContainer: '#3A2216',
  onPrimaryContainer: '#FFD8C2',
  accent: '#E87A3E',
  warning: '#EAB308',
  warningContainer: '#36300E',
  onWarningContainer: '#FEF08A',
}

export const spacing = {
  /** Micro separation inside a stacked label/value or icon/text pair. */
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  section: 24,
  pageMargin: 16,
} as const

export const radii = {
  sm: 6,
  default: 10,
  md: 12,
  lg: 20,
  xl: 24,
  '2xl': 24,
  full: 9999,
} as const

export interface TypographyScale {
  readonly fontSize: number
  readonly lineHeight: number
  readonly fontWeight: 'regular' | 'medium' | 'semibold' | 'bold'
}

export const typography = {
  displayXl: { fontSize: 46, lineHeight: 52, fontWeight: 'bold' },
  displayLg: { fontSize: 36, lineHeight: 42, fontWeight: 'bold' },
  displayLgMobile: { fontSize: 30, lineHeight: 36, fontWeight: 'bold' },
  headlineLg: { fontSize: 22, lineHeight: 28, fontWeight: 'semibold' },
  headlineMd: { fontSize: 18, lineHeight: 24, fontWeight: 'semibold' },
  titleLg: { fontSize: 16, lineHeight: 22, fontWeight: 'semibold' },
  titleMd: { fontSize: 14, lineHeight: 20, fontWeight: 'semibold' },
  bodyMd: { fontSize: 14, lineHeight: 20, fontWeight: 'regular' },
  bodyLg: { fontSize: 16, lineHeight: 24, fontWeight: 'regular' },
  bodySm: { fontSize: 12, lineHeight: 16, fontWeight: 'regular' },
  labelLg: { fontSize: 14, lineHeight: 20, fontWeight: 'medium' },
  labelMd: { fontSize: 12, lineHeight: 16, fontWeight: 'medium' },
  labelSm: { fontSize: 11, lineHeight: 14, fontWeight: 'medium' },
  monoMd: { fontSize: 13, lineHeight: 18, fontWeight: 'medium' },
} as const satisfies Record<string, TypographyScale>

export const motion = {
  stateChange: 0.12,
  /** Sliding selection pill between tabs or equal segments. */
  selectionSlide: 0.3,
  surfaceEnter: 0.24,
  surfaceExit: 0.16,
  /** Travel of a card that changes surface, such as the chat preview becoming a receipt. */
  sharedElement: 0.36,
  sharedElementCurve: AnimationCurve.EaseInOut,
  curve: AnimationCurve.EaseOut,
} as const

export const fonts: {
  readonly tabularRegular: FontAsset
  readonly tabularBold: FontAsset
  /** Proportional UI face with tabular figures: text whose digits must not reflow. */
  readonly textTabular: FontAsset
} = {
  tabularRegular: tabularRegularFont,
  tabularBold: tabularBoldFont,
  textTabular: textTabularFont,
}

export interface MotionTokens {
  readonly stateChange: number
  readonly selectionSlide: number
  readonly surfaceEnter: number
  readonly surfaceExit: number
  readonly sharedElement: number
  readonly sharedElementCurve: AnimationCurve
  readonly curve: AnimationCurve
}

export interface ThemeTokens {
  readonly scheme: ResolvedColorScheme
  readonly isDark: boolean
  readonly fontScale: number
  readonly reducedMotion: boolean
  readonly colors: ThemePalette
  readonly spacing: typeof spacing
  readonly radii: typeof radii
  readonly typography: typeof typography
  readonly motion: MotionTokens
  readonly fonts: typeof fonts
}

const LIGHT_THEME: ThemeTokens = {
  scheme: 'light',
  isDark: false,
  fontScale: 1,
  reducedMotion: false,
  colors: lightPalette,
  spacing,
  radii,
  typography,
  motion,
  fonts,
}

const DARK_THEME: ThemeTokens = {
  scheme: 'dark',
  isDark: true,
  fontScale: 1,
  reducedMotion: false,
  colors: darkPalette,
  spacing,
  radii,
  typography,
  motion,
  fonts,
}

const BUSINESS_LIGHT_THEME: ThemeTokens = {
  ...LIGHT_THEME,
  colors: businessLightPalette,
}

const BUSINESS_DARK_THEME: ThemeTokens = {
  ...DARK_THEME,
  colors: businessDarkPalette,
}

const ThemeProfileContext = createContext<ProfileId>('personal')

export function ThemeProfileProvider({
  profile,
  children,
}: {
  profile: ProfileId
  children: ReactNode
}) {
  return createElement(ThemeProfileContext.Provider, { value: profile }, children)
}

const scaledThemeCache = new Map<string, ThemeTokens>()

export function getThemeTokens(
  scheme: ResolvedColorScheme,
  profile: ProfileId = 'personal',
): ThemeTokens {
  if (profile === 'business') {
    return scheme === 'dark' ? BUSINESS_DARK_THEME : BUSINESS_LIGHT_THEME
  }
  return scheme === 'dark' ? DARK_THEME : LIGHT_THEME
}

export function getScaledThemeTokens(
  scheme: ResolvedColorScheme,
  fontScale: number,
  reducedMotion = false,
  profile: ProfileId = 'personal',
): ThemeTokens {
  if (fontScale === 1 && !reducedMotion) return getThemeTokens(scheme, profile)
  const key = `${profile}:${scheme}:${fontScale}:${reducedMotion ? '1' : '0'}`
  const cached = scaledThemeCache.get(key)
  if (cached) return cached
  const base = getThemeTokens(scheme, profile)
  const tokens: ThemeTokens = {
    ...base,
    fontScale,
    reducedMotion,
    typography: fontScale === 1 ? typography : scaleTypography(typography, fontScale),
    motion: resolveMotion(motion, reducedMotion),
  }
  scaledThemeCache.set(key, tokens)
  return tokens
}

export function useTheme(): ThemeTokens {
  const scheme = useColorScheme()
  const profile = useContext(ThemeProfileContext)
  const fontScale = getDeviceFontScale()
  const reducedMotion = getDeviceReducedMotion()
  return getScaledThemeTokens(scheme, fontScale, reducedMotion, profile)
}

// Shadow presets are built from literals at each call site (the color encodes
// light/dark), so equal presets recur on every render. Cache one copy per
// distinct preset value so style diffs see a stable reference.
const safeBoxShadowCache = new Map<string, readonly BoxShadow[]>()

export function safeBoxShadow(shadows: readonly BoxShadow[]): readonly BoxShadow[] | undefined {
  if (!Application.supportsShadows) return undefined
  const key = shadows
    .map((shadow) => [shadow.offsetX, shadow.offsetY, shadow.blurRadius, shadow.color].join(','))
    .join(';')
  const cached = safeBoxShadowCache.get(key)
  if (cached) return cached
  const preset = shadows.map((shadow) => ({ ...shadow }))
  safeBoxShadowCache.set(key, preset)
  return preset
}

const hairlineBorderLayoutCache = new Map<number, Pick<LayoutProps, 'borderWidth'>>()

export function hairlineBorderLayout(width = 1): Pick<LayoutProps, 'borderWidth'> {
  const cached = hairlineBorderLayoutCache.get(width)
  if (cached) return cached
  const result = { borderWidth: width }
  hairlineBorderLayoutCache.set(width, result)
  return result
}

const hairlineBorderStyleCache = new Map<string, Pick<ViewStyleProps, 'borderColor'>>()

export function hairlineBorderStyle(
  colors: ThemePalette,
  color: ColorValue = colors.outlineVariant,
): Pick<ViewStyleProps, 'borderColor'> {
  const key = String(color)
  const cached = hairlineBorderStyleCache.get(key)
  if (cached) return cached
  const result = { borderColor: color }
  hairlineBorderStyleCache.set(key, result)
  return result
}
