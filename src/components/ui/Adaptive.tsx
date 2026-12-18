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
  useRef,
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
const ScaffoldInsetsContext = createContext<{ left: number; right: number } | null>(null)
export function useAdaptiveLayout() {
  return useContext(LayoutContext)
}
/**
 * Horizontal safe-area insets still owed by content and floating chrome.
 * Inside `AdaptiveScaffold`, left is already reserved by the rail/sidebar
 * margin while right bleeds edge-to-edge behind cutouts and system bars.
 */
export function useAdaptiveContentInsets() {
  const scaffold = useContext(ScaffoldInsetsContext)
  const { adaptive, safeArea } = useAdaptiveLayout()
  if (scaffold) return scaffold
  return {
    left: adaptive ? safeArea.left : 0,
    right: adaptive ? safeArea.right : 0,
  }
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
  const contentInsets = useMemo(
    () => ({
      left: 0,
      right: adaptive ? safeArea.right : 0,
    }),
    [adaptive, safeArea.right],
  )
  return (
    <View ref={backdropRef} layout={{ flex: 1 }} style={{ background: colors.canvas }}>
      <View
        layout={{
          flex: 1,
          marginLeft: adaptive ? safeArea.left + navigationWidth : 0,
          marginRight: 0,
        }}
      >
        <ScaffoldInsetsContext.Provider value={contentInsets}>
          {children}
        </ScaffoldInsetsContext.Provider>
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
  const contentInsets = useAdaptiveContentInsets()
  const firstOffsetRef = useRef(0)
  const secondOffsetRef = useRef(0)
  const scrollProps = {
    layout: { flex: 1 },
    showsVerticalScrollIndicator: false,
    contentInsetAdjustmentBehavior: 'never',
  } as const
  const reportSplitScroll = (column: 'first' | 'second', event: ScrollEvent) => {
    const y = Math.max(0, event.contentOffset.y)
    if (column === 'first') firstOffsetRef.current = y
    else secondOffsetRef.current = y
    const maxY = Math.max(firstOffsetRef.current, secondOffsetRef.current)
    onScroll(maxY === y ? event : { ...event, contentOffset: { ...event.contentOffset, y: maxY } })
  }
  const handleFirstScroll = (event: ScrollEvent) => {
    onFirstScroll?.(event)
    if (split) reportSplitScroll('first', event)
    else onScroll(event)
  }
  const handleSecondScroll = (event: ScrollEvent) => {
    reportSplitScroll('second', event)
  }
  return (
    <View
      ref={contentRef}
      layout={{
        flex: 1,
        flexDirection: split ? 'row' : 'column',
        ...(split
          ? {
              paddingLeft: spacing.pageMargin + contentInsets.left,
              paddingRight: spacing.pageMargin + contentInsets.right,
              gap: spacing.lg,
            }
          : {}),
      }}
    >
      <ScrollView
        {...scrollProps}
        gestureRecognizers={firstGestureRecognizers}
        onScroll={handleFirstScroll}
      >
        <ScrollViewContent
          layout={{
            ...(split ? { paddingTop: top } : {}),
            paddingBottom: bottom,
          }}
        >
          {first}
          {split ? null : second}
        </ScrollViewContent>
      </ScrollView>
      {split ? (
        <ScrollView {...scrollProps} onScroll={handleSecondScroll}>
          <ScrollViewContent layout={{ paddingTop: top, paddingBottom: bottom }}>
            {second}
          </ScrollViewContent>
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
