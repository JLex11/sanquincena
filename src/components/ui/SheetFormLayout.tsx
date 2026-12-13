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
  recovery?: ReactNode
  leftAction?: ReactNode
  footer?: ReactNode
  /**
   * `inline` keeps the footer at the end of the scrollable form, so the keyboard
   * never takes its height. `fixed` pins it above the keyboard.
   * Defaults to `inline`.
   */
  footerPlacement?: 'inline' | 'fixed'
  showFooterDivider?: boolean
  compactWhenKeyboardOpen?: boolean
  bottomInset?: number
  keyboardInset?: number
  /** Sizes the native sheet to this content instead of opening at full height. */
  fitToContent?: boolean
  /**
   * Kept for compatibility as an explicit re-measure trigger. Dynamic height
   * changes (validation errors, hints, expandable sections) are also picked
   * up automatically: NitroUI's View has no onLayout prop (its props are only
   * layout/style/gestureRecognizers/isUserInteractionEnabled), so the layout
   * re-measures on a 120ms debounce after commits and only updates the sheet
   * detent when the measured height actually changed.
   */
  remeasureKey?: string
  /** Keep a separate mounted scroll viewport per step in full-height sheets. */
  stepPages?: { active: number; pages: readonly ReactNode[] }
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
  recovery,
  leftAction,
  footer,
  footerPlacement = 'inline',
  showFooterDivider = true,
  compactWhenKeyboardOpen = true,
  bottomInset: propBottomInset,
  keyboardInset,
  fitToContent,
  remeasureKey,
  stepPages,
  children,
}: Omit<SheetFormLayoutProps, 'keyboardInset' | 'fitToContent'> & {
  keyboardInset: number
  fitToContent: boolean
}) {
  const { colors, spacing } = useTheme()
  const sheetBackground = colors.surfaceContainerLowest
  const safeAreaInsets = useSafeAreaInsets()
  const isAndroidAutoFit = Platform.OS === 'android' && fitToContent
  // ModalSheet handles system bars. During its slide, the local inset includes the translation.
  const bottomInset = isAndroidAutoFit ? 0 : (propBottomInset ?? safeAreaInsets.bottom)
  const keyboardOpen = !isAndroidAutoFit && compactWhenKeyboardOpen && keyboardInset > 0
  const navigation = useNavigation<{ setOptions: (options: StackNavigationOptions) => void }>()
  const rootContext = useRootContext()
  const headerRef = useRef<ViewRef | null>(null)
  const contentRef = useRef<ViewRef | null>(null)
  const footerRef = useRef<ViewRef | null>(null)
  const lastDetentRef = useRef(0)
  const lastMeasuredTotalRef = useRef(0)

  useLayoutEffect(() => {
    if (fitToContent) return
    navigation.setOptions({ sheetAllowedDetents: [1], sheetInitialDetentIndex: 0 })
  }, [fitToContent, navigation])

  // iOS updates its UISheetPresentationController detent via sheet.animateChanges.
  // Android auto-fit sheets are measured and animated natively inside ModalSheet.
  const measureSheet = () => {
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
    // Height guard: re-commits that leave the content height unchanged (most
    // keystrokes) must not push a new detent or churn the native sheet.
    const heightUnchanged =
      Math.abs(total - lastMeasuredTotalRef.current) < 0.5 &&
      Math.abs(fraction - lastDetentRef.current) < 0.004
    lastMeasuredTotalRef.current = total
    if (heightUnchanged || Math.abs(fraction - lastDetentRef.current) < 0.004) return

    lastDetentRef.current = fraction
    const detents = [fraction]
    navigation.setOptions({
      sheetAllowedDetents: detents,
      sheetInitialDetentIndex: 0,
    })
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: remeasureKey, keyboardInset and footer presence are deliberate re-measurement triggers, not values read by measure
  useEffect(() => {
    if (!fitToContent || Platform.OS === 'android') return
    let cancelled = false

    const measure = () => {
      if (!cancelled) measureSheet()
    }

    let innerTimer: ReturnType<typeof setTimeout> | undefined
    const frame = requestAnimationFrame(() => {
      innerTimer = setTimeout(measure, 0)
    })
    const afterTransition = setTimeout(measure, 200)

    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
      clearTimeout(afterTransition)
      if (innerTimer !== undefined) clearTimeout(innerTimer)
    }
  }, [
    fitToContent,
    footerPlacement,
    navigation,
    rootContext,
    remeasureKey,
    Boolean(footer),
    keyboardInset,
  ])

  // Dynamic content height (validation errors, hints, expandable sections)
  // changes without any of the inputs above changing, and NitroUI's View has
  // no onLayout callback to observe it. This effect intentionally runs after
  // every commit (no dependency array) but debounces the measurement by
  // 120ms: a burst of keystrokes coalesces into a single getFrame() round
  // after typing pauses, and measureSheet's height guard then skips the
  // detent update entirely when the height did not change.
  useEffect(() => {
    if (!fitToContent || Platform.OS === 'android') return
    const timer = setTimeout(measureSheet, 120)
    return () => clearTimeout(timer)
  })

  return (
    <FieldActionMenuHost>
      <View layout={{ flex: 1 }} style={{ background: sheetBackground }}>
        <SheetHeader
          ref={headerRef}
          title={title}
          subtitle={subtitle}
          onClose={onClose}
          closeLabel={closeLabel}
          showGrabber={showGrabber}
          respectSafeAreaTop={respectSafeAreaTop}
          rightAction={rightAction}
          leftAction={leftAction}
        />

        {(stepPages?.pages ?? [children]).map((page, index) => (
          <ScrollView
            // Step order is fixed and keyed by position so drafts survive changes to their labels.
            // biome-ignore lint/suspicious/noArrayIndexKey: A step never moves within the sheet.
            key={index}
            isUserInteractionEnabled={!stepPages || index === stepPages.active}
            layout={
              !stepPages || index === stepPages.active
                ? { flex: 1 }
                : { flex: 0, height: 0, overflow: 'hidden' }
            }
            showsVerticalScrollIndicator={false}
            isNestedScrollingEnabled={!stepPages || index === stepPages.active}
            contentInsetAdjustmentBehavior="never"
          >
            <ScrollViewContent layout={{ flexShrink: 0 }}>
              <View
                ref={stepPages ? undefined : contentRef}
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
                {(!stepPages || index === stepPages.active) && recovery}
                {page}
                {footer && footerPlacement === 'inline' ? (
                  <View layout={{ gap: spacing.sm, paddingTop: spacing.xs }}>
                    {showFooterDivider ? (
                      <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                    ) : null}
                    {footer}
                  </View>
                ) : null}
              </View>
            </ScrollViewContent>
          </ScrollView>
        ))}

        {footer && footerPlacement === 'fixed' ? (
          <View ref={footerRef} style={{ background: sheetBackground }}>
            {showFooterDivider ? (
              <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            ) : null}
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
