import { Platform } from 'nitro-ui-core'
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
  /** Kept for compatibility; native layout observation handles dynamic height automatically. */
  remeasureKey?: string
  children: ReactNode
}

function SheetKeyboardBridge({
  propKeyboardInset,
  children,
}: {
  propKeyboardInset?: number
  children: (keyboardInset: number) => ReactNode
}) {
  const measuredKeyboardInset = useKeyboardInset()
  const appKeyboardInset = useAppKeyboardInset()
  const keyboardInset = Math.max(propKeyboardInset ?? measuredKeyboardInset, appKeyboardInset)
  return <>{children(keyboardInset)}</>
}

export function SheetFormLayout(props: SheetFormLayoutProps) {
  const fitToContent = props.fitToContent ?? true
  // On Android, ModalSheet observes layout changes and animates IME insets natively
  // without re-rendering React on every keyboard frame.
  if (Platform.OS === 'android' && fitToContent) {
    return <SheetFormLayoutInner {...props} fitToContent={fitToContent} keyboardInset={0} />
  }
  return (
    <SheetKeyboardBridge propKeyboardInset={props.keyboardInset}>
      {(keyboardInset) => (
        <SheetFormLayoutInner
          {...props}
          fitToContent={fitToContent}
          keyboardInset={keyboardInset}
        />
      )}
    </SheetKeyboardBridge>
  )
}

function SheetFormLayoutInner({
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
  keyboardInset,
  fitToContent,
  children,
}: Omit<SheetFormLayoutProps, 'keyboardInset' | 'fitToContent'> & {
  keyboardInset: number
  fitToContent: boolean
}) {
  const { colors, spacing } = useTheme()
  const safeAreaInsets = useSafeAreaInsets()
  const bottomInset = propBottomInset ?? safeAreaInsets.bottom
  const isAndroidAutoFit = Platform.OS === 'android' && fitToContent
  const keyboardOpen = !isAndroidAutoFit && compactWhenKeyboardOpen && keyboardInset > 0
  const navigation = useNavigation<{ setOptions: (options: StackNavigationOptions) => void }>()
  const rootContext = useRootContext()
  const headerRef = useRef<ViewRef | null>(null)
  const contentRef = useRef<ViewRef | null>(null)
  const footerRef = useRef<ViewRef | null>(null)
  const lastDetentRef = useRef(0)

  useLayoutEffect(() => {
    if (fitToContent) return
    navigation.setOptions({ sheetAllowedDetents: [1], sheetInitialDetentIndex: 0 })
  }, [fitToContent, navigation])

  // iOS updates its UISheetPresentationController detent via sheet.animateChanges.
  // Android auto-fit sheets are measured and animated natively inside ModalSheet.
  useEffect(() => {
    if (!fitToContent || Platform.OS === 'android') return
    let cancelled = false

    const measure = () => {
      if (cancelled) return
      const rootHeight = rootContext.view.getFrame().height
      if (rootHeight <= 0) return

      const headerHeight = headerRef.current?.getFrame().height ?? 0
      const contentHeight = contentRef.current?.getFrame().height ?? 0
      const footerHeight =
        footerPlacement === 'fixed' ? (footerRef.current?.getFrame().height ?? 0) : 0
      if (contentHeight <= 0) return

      const total = headerHeight + contentHeight + footerHeight
      if (total <= 0) return

      const fraction = Math.min(1, Math.max(0.25, total / rootHeight))
      if (Math.abs(fraction - lastDetentRef.current) < 0.004) return

      lastDetentRef.current = fraction
      const detents = [fraction]
      navigation.setOptions({
        sheetAllowedDetents: detents,
        sheetInitialDetentIndex: 0,
      })
    }

    const frame = requestAnimationFrame(() => {
      setTimeout(measure, 0)
    })
    const afterTransition = setTimeout(measure, 200)

    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
      clearTimeout(afterTransition)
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
          <ScrollViewContent layout={{ flexShrink: 0 }}>
            <View
              ref={contentRef}
              layout={{
                paddingHorizontal: spacing.pageMargin,
                paddingTop: keyboardOpen ? spacing.md : spacing.lg,
                paddingBottom:
                  footerPlacement === 'fixed' && footer
                    ? spacing.md
                    : Math.max(bottomInset, spacing.lg) +
                      (isAndroidAutoFit ? 0 : keyboardInset) +
                      spacing.lg,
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
                  !isAndroidAutoFit && keyboardInset > 0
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
