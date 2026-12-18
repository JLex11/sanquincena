import { Platform } from 'nitro-ui-core'
import {
  type ScrollEvent,
  ScrollView,
  ScrollViewContent,
  type ScrollViewProps,
  useRootContext,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react'
import { useTheme } from '../../theme/tokens'
import { type AdaptiveLayout, classifyLayout, validSize } from './adaptiveLayout'

const empty = classifyLayout(
  { width: 0, height: 0 },
  { top: 0, left: 0, right: 0, bottom: 0 },
  false,
)
const LayoutContext = createContext<AdaptiveLayout>(empty)
const CollapseContext = createContext(() => {})
export function useAdaptiveLayout() {
  return useContext(LayoutContext)
}
export function AdaptiveScaffold({
  children,
  backdropRef,
}: {
  children: ReactNode
  backdropRef?: RefObject<ViewRef | null>
}) {
  const { adaptive, safeArea, navigationWidth } = useAdaptiveLayout()
  const { colors } = useTheme()
  return (
    <View ref={backdropRef} layout={{ flex: 1 }} style={{ background: colors.canvas }}>
      <View
        layout={{
          flex: 1,
          marginLeft: adaptive ? safeArea.left + navigationWidth : 0,
          marginRight: adaptive ? safeArea.right : 0,
        }}
      >
        {children}
      </View>
    </View>
  )
}
export function useToggleSidebar() {
  return useContext(CollapseContext)
}
export function AdaptiveLayoutProvider({
  children,
  inTabs = false,
}: {
  children: ReactNode
  inTabs?: boolean
}) {
  const controller = useRootContext()
  const safe = useSafeAreaInsets()
  const { fontScale } = useTheme()
  const [size, setSize] = useState(() => controller.view.getFrame())
  const [collapsed, setCollapsed] = useState(false)
  const toggle = useMemo(() => () => setCollapsed((v) => !v), [])
  useLayoutEffect(() => {
    const measure = (next: { width: number; height: number }) => {
      if (validSize(next))
        setSize((old) =>
          old.width === next.width && old.height === next.height ? old : { ...old, ...next },
        )
    }
    const subscription = controller.addOnSizeChangedListener(measure)
    measure(controller.view.getFrame())
    return () => subscription.remove()
  }, [controller])
  const layout = useMemo(
    () => classifyLayout(size, safe, Platform.OS === 'android', collapsed, fontScale, inTabs),
    [size, safe, collapsed, fontScale, inTabs],
  )
  return (
    <CollapseContext.Provider value={toggle}>
      <LayoutContext.Provider value={layout}>{children}</LayoutContext.Provider>
    </CollapseContext.Provider>
  )
}
export function AdaptiveContent({
  children,
  maxWidth = 760,
}: {
  children: ReactNode
  maxWidth?: number
}) {
  const { adaptive } = useAdaptiveLayout()
  return (
    <View
      layout={{
        flexGrow: 1,
        ...(adaptive ? { alignSelf: 'center', width: '100%', maxWidth } : {}),
      }}
    >
      {children}
    </View>
  )
}
export function AdaptiveColumns({
  first,
  second,
  enabled,
  gap = 16,
}: {
  first: ReactNode
  second: ReactNode
  enabled?: boolean
  gap?: number
}) {
  const { supportsColumns } = useAdaptiveLayout()
  const split = enabled ?? supportsColumns
  return (
    <View layout={{ flexDirection: split ? 'row' : 'column', gap: split ? gap : 0 }}>
      <View layout={split ? { flex: 1 } : {}}>{first}</View>
      <View layout={split ? { flex: 1 } : {}}>{second}</View>
    </View>
  )
}
// Keep the first scroll host mounted across rotations so its interactive summary retains state.
export function AdaptiveScrollColumns({
  split,
  top,
  bottom,
  onScroll,
  onFirstScroll,
  firstGestureRecognizers,
  first,
  second,
  contentRef,
}: {
  split: boolean
  top: number
  bottom: number
  onScroll: (event: ScrollEvent) => void
  /** Fires for the first ScrollView in both single-column and split modes. */
  onFirstScroll?: (event: ScrollEvent) => void
  /** Optional gesture recognizers attached to the first ScrollView. */
  firstGestureRecognizers?: ScrollViewProps['gestureRecognizers']
  first: ReactNode
  second: ReactNode
  /** Wraps the scroll columns so a FloatingHeader can sample them for live blur. */
  contentRef?: RefObject<ViewRef | null>
}) {
  const { spacing } = useTheme()
  const scrollProps = {
    layout: { flex: 1 },
    showsVerticalScrollIndicator: false,
    contentInsetAdjustmentBehavior: 'never',
  } as const
  const handleFirstScroll =
    onFirstScroll || !split
      ? (event: ScrollEvent) => {
          onFirstScroll?.(event)
          if (!split) onScroll(event)
        }
      : undefined
  return (
    <View
      ref={contentRef}
      layout={{
        flex: 1,
        flexDirection: split ? 'row' : 'column',
        ...(split
          ? { paddingTop: top, paddingHorizontal: spacing.pageMargin, gap: spacing.lg }
          : {}),
      }}
    >
      <ScrollView
        {...scrollProps}
        gestureRecognizers={firstGestureRecognizers}
        onScroll={handleFirstScroll}
      >
        <ScrollViewContent layout={{ paddingBottom: bottom }}>
          {first}
          {split ? null : second}
        </ScrollViewContent>
      </ScrollView>
      {split ? (
        <ScrollView {...scrollProps}>
          <ScrollViewContent layout={{ paddingBottom: bottom }}>{second}</ScrollViewContent>
        </ScrollView>
      ) : null}
    </View>
  )
}
export function AdaptiveListDetail({
  list,
  detail,
  enabled,
  focusDetail = false,
}: {
  list: ReactNode
  detail: ReactNode
  enabled?: boolean
  focusDetail?: boolean
}) {
  const { supportsTwoPanes, contentWidth } = useAdaptiveLayout()
  const { colors } = useTheme()
  const both = enabled ?? supportsTwoPanes
  return (
    <View layout={{ flex: 1, flexDirection: 'row' }}>
      {both || !focusDetail ? (
        <View
          key="list"
          layout={
            both
              ? { width: Math.min(440, Math.max(280, Math.floor(contentWidth * 0.4))) }
              : { flex: 1 }
          }
        >
          {list}
        </View>
      ) : null}
      {both ? <View layout={{ width: 1 }} style={{ background: colors.outlineVariant }} /> : null}
      {both || focusDetail ? (
        <View key="detail" layout={{ flex: 1 }}>
          {detail}
        </View>
      ) : null}
    </View>
  )
}
