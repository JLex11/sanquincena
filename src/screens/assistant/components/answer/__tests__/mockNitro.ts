import { mock } from 'bun:test'

declare module 'bun:test' {
  export const mock: {
    module(specifier: string, factory: () => unknown): void
    restore(): void
  }
}

/**
 * Minimal native-free doubles for the pure helpers exported by the answer
 * cards and the history sheet. The components import native renderer modules
 * at module scope, so tests load them lazily after applying these mocks.
 */
mock.module('nitro-ui-renderer', () => ({
  Text: () => null,
  View: () => null,
  ScrollView: () => null,
  ScrollViewContent: () => null,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))

mock.module('../../../../../components/ui', () => ({
  AmountSlider: () => null,
  Badge: () => null,
  Button: () => null,
  Card: () => null,
  EmptyStateCard: () => null,
  FloatingIconButton: () => null,
  EnteringView: ({ children }: { children?: unknown }) => children ?? null,
  SegmentedControl: () => null,
  SheetHeader: () => null,
  SheetFormLayout: () => null,
}))

mock.module('../../../../../components/ui/useAccessibility', () => ({
  useAccessibility: () => {},
}))

mock.module('../../../../../components/ui/usePressFeedback', () => ({
  usePressFeedback: () => ({ viewRef: { current: null }, gestureRecognizers: [] }),
}))

mock.module('../../../../../theme/tokens', () => ({
  useTheme: () => ({
    colors: {
      background: '#FFFFFF',
      onSurface: '#111111',
      onSurfaceVariant: '#555555',
      outlineVariant: '#DDDDDD',
      primary: '#00875A',
      onPrimary: '#FFFFFF',
      primaryContainer: '#CCF5E5',
      onPrimaryContainer: '#003322',
      surfaceContainer: '#EEEEEE',
      surfaceContainerLow: '#F4F4F4',
      error: '#B3261E',
      warningContainer: '#FFE088',
      onWarningContainer: '#3A2E00',
      errorContainer: '#FFDAD6',
      onErrorContainer: '#410002',
      scrim: '#00000066',
    },
    fonts: { tabularBold: {} },
    spacing: { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, section: 24, pageMargin: 16 },
    typography: {
      headlineLg: { fontSize: 22, lineHeight: 28, fontWeight: 'semibold' },
      titleLg: { fontSize: 16, lineHeight: 22, fontWeight: 'semibold' },
      titleMd: { fontSize: 14, lineHeight: 20, fontWeight: 'semibold' },
      bodyMd: { fontSize: 14, lineHeight: 20, fontWeight: 'regular' },
      bodySm: { fontSize: 12, lineHeight: 16, fontWeight: 'regular' },
      labelMd: { fontSize: 12, lineHeight: 16, fontWeight: 'medium' },
      labelSm: { fontSize: 11, lineHeight: 14, fontWeight: 'medium' },
    },
    radii: { sm: 6, default: 10, md: 12, lg: 16, xl: 20, '2xl': 24, full: 9999 },
    motion: {
      stateChange: 0.12,
      selectionSlide: 0.3,
      surfaceEnter: 0.24,
      surfaceExit: 0.16,
      sharedElement: 0.36,
      curve: 'easeOut',
      sharedElementCurve: 'easeInOut',
    },
    reducedMotion: false,
  }),
}))

mock.module('../../../../../assets/icons', () => ({ Icon: () => null }))

// Answer cards now confirm selection changes with native haptics; the module
// loads the native Nitro object at import time, so tests stub it entirely.
mock.module('../../../../../native/haptics', () => ({
  hapticImpact: () => {},
  hapticNotification: () => {},
  hapticSelection: () => {},
}))

mock.module('nitro-ui-navigation', () => ({
  useNavigation: () => ({}),
  useRoute: () => ({ params: { entries: [] } }),
}))
