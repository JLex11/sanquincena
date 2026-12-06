import { type StackNavigationOptions, useNavigation } from 'nitro-ui-navigation'
import {
  ScrollView,
  ScrollViewContent,
  useKeyboardInset,
  useRootContext,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react'
import { useTheme } from '../../theme/tokens'
import { FieldActionMenuHost } from './FieldActionMenuHost'
import { useAppKeyboardInset } from './KeyboardInsetContext'
import { SheetHeader } from './SheetHeader'

export interface SheetFormLayoutProps {
  title: string
  subtitle?: string
  onClose: () => void
  closeLabel?: string
  showGrabber?: boolean
  respectSafeAreaTop?: boolean
  rightAction?: ReactNode
  footer?: ReactNode
  /**
   * `inline` keeps the footer at the end of the scrollable form, so the keyboard
   * never takes its height. `fixed` pins it above the keyboard.
   * Defaults to `inline`.
   */
  footerPlacement?: 'inline' | 'fixed'
  compactWhenKeyboardOpen?: boolean
  bottomInset?: number
  keyboardInset?: number
  /** Sizes the native sheet to this content instead of opening at full height. */
  fitToContent?: boolean
  /** Re-measure after a change that can increase or decrease the content height. */
  remeasureKey?: string
  children: ReactNode
}

export function SheetFormLayout({
  title,
  subtitle,
  onClose,
  closeLabel,
  showGrabber,
  respectSafeAreaTop = false,
  rightAction,
  footer,
  footerPlacement = 'inline',
  compactWhenKeyboardOpen = true,
  bottomInset: propBottomInset,
  keyboardInset: propKeyboardInset,
  fitToContent = true,
  remeasureKey,
  children,
}: SheetFormLayoutProps) {
  const { colors, spacing } = useTheme()
  const safeAreaInsets = useSafeAreaInsets()
  const measuredKeyboardInset = useKeyboardInset()
  const appKeyboardInset = useAppKeyboardInset()
  const bottomInset = propBottomInset ?? safeAreaInsets.bottom
  // The sheet's own inset is 0 when the sheet sits above the keyboard, so the
  // app-level inset is what lets a short sheet know the keyboard is open.
  const keyboardInset = Math.max(propKeyboardInset ?? measuredKeyboardInset, appKeyboardInset)
  const keyboardOpen = compactWhenKeyboardOpen && keyboardInset > 0
  const navigation = useNavigation<{ setOptions: (options: StackNavigationOptions) => void }>()
  const rootContext = useRootContext()
  const headerRef = useRef<ViewRef | null>(null)
  const contentRef = useRef<ViewRef | null>(null)
  const footerRef = useRef<ViewRef | null>(null)
  const maxSheetHeightRef = useRef(0)
  const lastDetentRef = useRef(0)
  const contentDetentRef = useRef(0)
  const keyboardDetentRef = useRef(false)
  const previousRemeasureKey = useRef(remeasureKey)

  useLayoutEffect(() => {
    if (!fitToContent || previousRemeasureKey.current === remeasureKey) return
    previousRemeasureKey.current = remeasureKey
    // Reset the cached detent when expanding, even if the final size matches the old one.
    lastDetentRef.current = 1
    navigation.setOptions({ sheetAllowedDetents: [1], sheetInitialDetentIndex: 0 })
  }, [fitToContent, navigation, remeasureKey])

  // The sheet opens at full height, so the first measurement uses the full
  // available height as the denominator. Later updates only change the detent.
  useEffect(() => {
    if (!fitToContent) return

    // A content-sized sheet can end up shorter than the keyboard. Lift it to
    // full height while typing so the focused field and the footer stay visible.
    if (keyboardInset > 0) {
      if (keyboardDetentRef.current) return
      keyboardDetentRef.current = true
      lastDetentRef.current = 1
      const detents = [1]
      navigation.setOptions({
        sheetAllowedDetents: detents,
        sheetInitialDetentIndex: 0,
      })
      return
    }

    // Restore the last content-sized detent before measuring again. Measuring
    // while the sheet is still full can report the viewport as the content.
    if (keyboardDetentRef.current && contentDetentRef.current > 0) {
      keyboardDetentRef.current = false
      lastDetentRef.current = contentDetentRef.current
      const detents = [contentDetentRef.current]
      navigation.setOptions({
        sheetAllowedDetents: detents,
        sheetInitialDetentIndex: 0,
      })
    }
    keyboardDetentRef.current = false
    let cancelled = false

    const measure = () => {
      if (cancelled) return
      const rootHeight = rootContext.view.getFrame().height
      if (rootHeight > maxSheetHeightRef.current) {
        maxSheetHeightRef.current = rootHeight
      }
      if (maxSheetHeightRef.current <= 0) return

      const headerHeight = headerRef.current?.getFrame().height ?? 0
      const contentHeight = contentRef.current?.getFrame().height ?? 0
      // An inline footer is already part of the scroll content.
      const footerHeight =
        footerPlacement === 'fixed' ? (footerRef.current?.getFrame().height ?? 0) : 0
      if (contentHeight <= 0) return

      const total = headerHeight + contentHeight + footerHeight
      if (total <= 0) return

      const fraction = Math.min(1, Math.max(0.25, total / maxSheetHeightRef.current))
      if (Math.abs(fraction - lastDetentRef.current) < 0.015) return

      lastDetentRef.current = fraction
      contentDetentRef.current = fraction
      // A single detent lets both platforms size the sheet to this content.
      const detents = [fraction]
      navigation.setOptions({
        sheetAllowedDetents: detents,
        sheetInitialDetentIndex: 0,
      })
    }

    const frame = requestAnimationFrame(() => {
      setTimeout(measure, 0)
    })
    const later = setTimeout(measure, 140)
    const afterPresentation = setTimeout(measure, 420)

    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
      clearTimeout(later)
      clearTimeout(afterPresentation)
    }
  })

  return (
    <FieldActionMenuHost>
      <View layout={{ flex: 1 }} style={{ background: colors.background }}>
        <SheetHeader
          ref={headerRef}
          title={title}
          subtitle={subtitle}
          onClose={onClose}
          closeLabel={closeLabel}
          showGrabber={showGrabber}
          respectSafeAreaTop={respectSafeAreaTop}
          rightAction={rightAction}
        />

        <ScrollView
          layout={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          isNestedScrollingEnabled
          contentInsetAdjustmentBehavior="never"
        >
          <ScrollViewContent>
            <View
              ref={contentRef}
              layout={{
                paddingHorizontal: spacing.pageMargin,
                paddingTop: keyboardOpen ? spacing.md : spacing.lg,
                paddingBottom:
                  footerPlacement === 'fixed' && footer
                    ? spacing.md
                    : Math.max(bottomInset, spacing.lg) + keyboardInset + spacing.lg,
                gap: keyboardOpen ? spacing.md : spacing.lg,
              }}
            >
              {children}
              {footer && footerPlacement === 'inline' ? (
                <View layout={{ gap: spacing.sm, paddingTop: spacing.xs }}>
                  <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                  {footer}
                </View>
              ) : null}
            </View>
          </ScrollViewContent>
        </ScrollView>

        {footer && footerPlacement === 'fixed' ? (
          <View ref={footerRef} style={{ background: colors.background }}>
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <View
              layout={{
                paddingHorizontal: spacing.pageMargin,
                paddingTop: keyboardOpen ? spacing.sm : spacing.md,
                paddingBottom:
                  keyboardInset > 0
                    ? Math.max(bottomInset, spacing.sm) + keyboardInset
                    : Math.max(bottomInset, spacing.md),
                gap: spacing.sm,
              }}
            >
              {footer}
            </View>
          </View>
        ) : null}
      </View>
    </FieldActionMenuHost>
  )
}
