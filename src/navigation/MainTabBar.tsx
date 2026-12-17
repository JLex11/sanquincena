import {
  ScrollView,
  ScrollViewContent,
  Text,
  useKeyboardInset,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { Fragment, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon, type IconName } from '../assets/icons'
import {
  FloatingPill,
  QuickAddFab,
  TAB_BAR_BOTTOM_PADDING,
  TAB_BAR_DOCK_HEIGHT,
  TAB_BAR_FAB_GAP,
  TAB_BAR_HEIGHT,
  TransientNotice,
  useAppKeyboardInset,
} from '../components/ui'
import { useAdaptiveLayout, useToggleSidebar } from '../components/ui/Adaptive'
import {
  PermanentSidebarLinks,
  PermanentSidebarProfile,
  useAppSidebar,
} from '../components/ui/AppSidebar'
import { Button } from '../components/ui/Button'
import { FLOATING_HEADER_TOP_GAP } from '../components/ui/FloatingHeader'
import { MenuSurface } from '../components/ui/MenuSurface'
import { announceAccessibility } from '../components/ui/useAccessibility'
import { hapticSelection } from '../native/haptics'
import { useFinancialFlags } from '../state/financialSelectors'
import { useTheme } from '../theme/tokens'
import { useTabBarCollapsed } from './TabBarScrollContext'
import type { RootTabParamList } from './types'

const DOCK_BORDER_WIDTH = 1
const DOCK_INNER_PADDING = 4
const WIDTH_EPSILON = 0.5

function easeOutCubic(progress: number): number {
  return 1 - (1 - progress) ** 3
}

function RecordingNotice({ keyboardInset }: { keyboardInset: number }) {
  const { recordingNotice } = useFinancialFlags()
  const { spacing } = useTheme()
  const layout = useAdaptiveLayout()
  const { bottom } = useSafeAreaInsets()
  const lastNoticeRef = useRef(recordingNotice)
  const noticeViewRef = useRef<ViewRef | null>(null)
  if (recordingNotice) lastNoticeRef.current = recordingNotice
  const notice = recordingNotice ?? lastNoticeRef.current
  useEffect(() => {
    if (!recordingNotice) return
    announceAccessibility(
      noticeViewRef.current,
      `${recordingNotice.message}${recordingNotice.undo ? '. Deshacer disponible' : ''}`,
    )
  }, [recordingNotice])
  return (
    <View
      ref={noticeViewRef}
      layout={{
        position: 'absolute',
        bottom: bottom + Math.max(layout.adaptive ? 0 : TAB_BAR_HEIGHT, keyboardInset) + spacing.sm,
        left: (layout.adaptive ? layout.navigationWidth : 0) + spacing.md,
        right: spacing.md,
        alignItems: 'center',
      }}
    >
      <TransientNotice
        visible={Boolean(recordingNotice)}
        message={notice?.message ?? ''}
        actionLabel={notice?.undo ? 'Deshacer' : undefined}
        onAction={notice?.undo}
      />
    </View>
  )
}

type TabName = keyof RootTabParamList
const tabIcons: Record<TabName, IconName> = {
  HoyTab: 'hoyTab',
  PlanTab: 'planTab',
  PlataTab: 'plataTab',
  AsistenteTab: 'sparkle',
}

export function MainTabBar({
  tabs,
  blurSourceRef,
}: {
  tabs: { name: TabName; label: string; selected: boolean; onPress: () => void }[]
  blurSourceRef?: RefObject<ViewRef | null>
}) {
  const { colors, motion, spacing, radii, typography } = useTheme()
  const { bottom } = useSafeAreaInsets()
  const keyboardInset = Math.max(useKeyboardInset(), useAppKeyboardInset())
  const layout = useAdaptiveLayout()
  const sidebar = useAppSidebar()
  const toggle = useToggleSidebar()
  const { collapsed, expand } = useTabBarCollapsed()

  const dockHeight = TAB_BAR_DOCK_HEIGHT
  const dockRadius = dockHeight / 2
  const horizontalMargin = spacing.md
  const availableWidth = layout.usableWidth > 0 ? layout.usableWidth : 360
  const expandedWidth = Math.max(
    dockHeight * 2,
    availableWidth - horizontalMargin * 2 - TAB_BAR_FAB_GAP - dockHeight,
  )

  const rowRef = useRef<ViewRef | null>(null)
  const rowWidthRef = useRef(0)
  const indicatorRef = useRef<ViewRef | null>(null)
  const expandedRowRef = useRef<ViewRef | null>(null)
  const compactButtonRef = useRef<ViewRef | null>(null)
  const placementRef = useRef<{ count: number; index: number } | null>(null)
  const collapsedRef = useRef(collapsed)
  collapsedRef.current = collapsed
  const wasCollapsedRef = useRef(false)
  const widthFrameRef = useRef<number | null>(null)
  const dockWidthRef = useRef(expandedWidth)
  const [dockWidth, setDockWidth] = useState(expandedWidth)

  const activeIndex = tabs.findIndex((tab) => tab.selected)
  const activeTab = activeIndex >= 0 ? tabs[activeIndex] : tabs[0]
  const tabCount = tabs.length
  const expandedRowWidth = Math.max(0, expandedWidth - DOCK_BORDER_WIDTH * 2)
  const innerRowWidth = Math.max(0, expandedRowWidth - DOCK_INNER_PADDING * 2)
  // Keep top, bottom, left and right insets identical (border + inner padding = 5pt)
  // so the active pill's corner radius is concentric with the outer dock capsule.
  const indicatorHeight = dockHeight - (DOCK_BORDER_WIDTH + DOCK_INNER_PADDING) * 2
  const indicatorWidth = Math.max(
    indicatorHeight,
    Math.floor(innerRowWidth / Math.max(1, tabCount)),
  )

  // Width belongs to the layout, not to the selected tab. Cache it and refresh
  // only when the window/orientation changes (with one post-layout frame check).
  useLayoutEffect(() => {
    rowWidthRef.current = innerRowWidth
    if (layout.adaptive) return
    let raf: number | null = null
    let attempts = 0
    const measure = () => {
      const width = rowRef.current?.getFrame().width ?? 0
      if (width > 0) {
        rowWidthRef.current = width
        return
      }
      if (attempts < 2) {
        attempts += 1
        raf = requestAnimationFrame(measure)
      }
    }
    measure()
    raf = requestAnimationFrame(() => {
      raf = null
      measure()
    })
    return () => {
      if (raf !== null) cancelAnimationFrame(raf)
    }
  }, [innerRowWidth, layout])

  // Snap dock width immediately when window dimensions change without animating.
  useLayoutEffect(() => {
    if (layout.adaptive) return
    if (widthFrameRef.current !== null) {
      cancelAnimationFrame(widthFrameRef.current)
      widthFrameRef.current = null
    }
    const target = collapsedRef.current ? TAB_BAR_DOCK_HEIGHT : expandedWidth
    dockWidthRef.current = target
    setDockWidth(target)
  }, [expandedWidth, layout.adaptive])

  // Animate dock width and icon cross-morph when collapsing/expanding on scroll.
  useLayoutEffect(() => {
    if (layout.adaptive) {
      wasCollapsedRef.current = false
      return
    }
    const prevCollapsed = wasCollapsedRef.current
    wasCollapsedRef.current = collapsed

    const expandedRow = expandedRowRef.current
    const compactButton = compactButtonRef.current
    const targetWidth = collapsed ? dockHeight : expandedWidth

    if (prevCollapsed === collapsed) {
      if (expandedRow) expandedRow.opacity = collapsed ? 0 : 1
      if (compactButton) {
        compactButton.opacity = collapsed ? 1 : 0
        compactButton.setTranslation(0, 0, 0)
      }
      return
    }

    if (widthFrameRef.current !== null) {
      cancelAnimationFrame(widthFrameRef.current)
      widthFrameRef.current = null
    }

    const fromWidth = dockWidthRef.current
    if (Math.abs(targetWidth - fromWidth) < WIDTH_EPSILON) {
      dockWidthRef.current = targetWidth
      setDockWidth(targetWidth)
    } else {
      const durationMs = Math.max(1, (collapsed ? motion.surfaceExit : motion.surfaceEnter) * 1000)
      const start = Date.now()
      const step = () => {
        const progress = Math.min(1, (Date.now() - start) / durationMs)
        const next = fromWidth + (targetWidth - fromWidth) * easeOutCubic(progress)
        dockWidthRef.current = next
        setDockWidth(next)
        if (progress < 1) {
          widthFrameRef.current = requestAnimationFrame(step)
        } else {
          widthFrameRef.current = null
          dockWidthRef.current = targetWidth
          setDockWidth(targetWidth)
        }
      }
      widthFrameRef.current = requestAnimationFrame(step)
    }

    if (expandedRow) {
      expandedRow
        .animate(collapsed ? motion.stateChange : motion.surfaceEnter, motion.curve, () => {
          expandedRow.opacity = collapsed ? 0 : 1
        })
        .startAnimation()
    }

    if (compactButton) {
      if (collapsed) {
        const colWidth = innerRowWidth / Math.max(1, tabCount)
        const activeCenterX = DOCK_INNER_PADDING + (Math.max(0, activeIndex) + 0.5) * colWidth
        const startOffsetX = Math.max(0, activeCenterX - dockHeight / 2)
        compactButton.setTranslation(startOffsetX, 0, 0)
        compactButton.opacity = 0
        compactButton
          .animateSpring(motion.surfaceEnter, 0.86, () => {
            compactButton.setTranslation(0, 0, 0)
            compactButton.opacity = 1
          })
          .startAnimation()
      } else {
        compactButton
          .animate(motion.stateChange, motion.curve, () => {
            compactButton.opacity = 0
          })
          .startAnimation()
      }
    }
  }, [
    activeIndex,
    collapsed,
    expandedWidth,
    innerRowWidth,
    layout.adaptive,
    motion.curve,
    motion.stateChange,
    motion.surfaceEnter,
    motion.surfaceExit,
    tabCount,
  ])

  useEffect(() => {
    return () => {
      if (widthFrameRef.current !== null) cancelAnimationFrame(widthFrameRef.current)
    }
  }, [])

  // Yoga owns the pill's final position. Only the cached layout width seeds
  // the selection spring across equal columns.
  useLayoutEffect(() => {
    const indicator = indicatorRef.current
    if (layout.adaptive || !indicator || activeIndex < 0) {
      placementRef.current = null
      return
    }
    const previous = placementRef.current
    placementRef.current = { count: tabCount, index: activeIndex }
    if (previous?.count !== tabCount || previous.index === activeIndex) return
    const width = rowWidthRef.current
    if (width <= 0) return
    const columnWidth = width / tabCount
    const columnX = (index: number) => index * columnWidth
    indicator.setTranslation(columnX(previous.index) - columnX(activeIndex), 0, 0)
    indicator
      .animateSpring(motion.selectionSlide, 0.85, () => {
        indicator.setTranslation(0, 0, 0)
      })
      .startAnimation()
  }, [activeIndex, layout.adaptive, motion.selectionSlide, tabCount])

  if (layout.adaptive) {
    const expanded = layout.navigationMode === 'sidebar'
    const large = layout.widthClass === 'large'
    const labels = layout.usableHeight >= 480
    const { left, top } = layout.safeArea
    const edge = layout.headerMode === 'compact' ? spacing.xxs : FLOATING_HEADER_TOP_GAP
    // Reserve at least two scrollable rows between the fixed controls in short windows.
    const pinned = expanded && layout.usableHeight >= 5 * 44 + 2 * edge + 3 * spacing.xs
    const menu = (
      <Button
        variant="ghost"
        title={expanded ? 'SanQuincena' : undefined}
        layout={expanded ? { justifyContent: 'flex-start', gap: spacing.lg } : undefined}
        accessibilityLabel={
          large ? (expanded ? 'Contraer navegación' : 'Expandir navegación') : 'Abrir menú'
        }
        onPress={large ? toggle : () => sidebar?.openSidebar()}
        leftIcon={
          <Icon
            name="menu"
            layout={{ width: 22, height: 22 }}
            resizeMode="contain"
            style={{ tintColor: colors.onSurface }}
          />
        }
      />
    )
    return (
      <>
        <QuickAddFab
          renderRail={(trigger) => (
            <View
              layout={{
                position: 'absolute',
                left: 0,
                top: 0,
                bottom: 0,
                width: left + layout.navigationWidth,
                paddingLeft: left + (pinned ? spacing.sm : 0),
                paddingRight: pinned ? spacing.sm : 0,
                paddingTop: top + (pinned ? edge : 0),
                paddingBottom: pinned ? edge + layout.safeArea.bottom : 0,
                gap: pinned ? spacing.xs : 0,
              }}
              style={{ background: colors.surfaceContainerLow }}
            >
              {pinned ? menu : null}
              {pinned ? trigger : null}
              <ScrollView
                layout={{ flex: 1 }}
                showsVerticalScrollIndicator={false}
                contentInsetAdjustmentBehavior="never"
              >
                <ScrollViewContent
                  layout={
                    pinned
                      ? { gap: spacing.xs }
                      : {
                          minHeight: layout.usableHeight + layout.safeArea.bottom,
                          justifyContent: expanded ? 'flex-start' : 'space-between',
                          paddingHorizontal: expanded ? spacing.sm : spacing.xs,
                          paddingTop: edge,
                          paddingBottom: edge + layout.safeArea.bottom,
                          gap: expanded ? spacing.xs : 0,
                        }
                  }
                >
                  {pinned ? null : menu}
                  {expanded && !pinned ? trigger : null}
                  {tabs.map(({ name, label, selected, onPress }) => {
                    const color = selected ? colors.onPrimaryContainer : colors.onSurfaceVariant
                    return (
                      <Fragment key={name}>
                        {!expanded && name === 'PlataTab' ? trigger : null}
                        <FloatingPill
                          surface={false}
                          shadow={false}
                          onPress={onPress}
                          accessibilityIdentifier={name}
                          accessibilityLabel={selected ? `${label}, seleccionada` : label}
                          layout={{ height: !expanded && labels ? 64 : 44 }}
                        >
                          <View
                            layout={{
                              flex: 1,
                              alignSelf: 'stretch',
                              flexDirection: expanded ? 'row' : 'column',
                              alignItems: 'center',
                              justifyContent: expanded ? 'flex-start' : 'center',
                              gap: expanded ? spacing.lg : spacing.xs,
                              paddingHorizontal: expanded ? spacing.lg : 0,
                            }}
                            style={{
                              cornerRadius: radii.lg,
                              background: selected
                                ? colors.primaryContainer
                                : colors.surfaceContainerLow,
                            }}
                          >
                            <Icon
                              name={tabIcons[name]}
                              filled={selected}
                              layout={{ width: 22, height: 22 }}
                              resizeMode="contain"
                              style={{ tintColor: color }}
                            />
                            {expanded || labels ? (
                              <Text
                                {...(expanded ? typography.titleMd : typography.labelSm)}
                                numberOfLines={1}
                                color={color}
                              >
                                {label}
                              </Text>
                            ) : null}
                          </View>
                        </FloatingPill>
                      </Fragment>
                    )
                  })}
                  {expanded ? <PermanentSidebarLinks /> : null}
                  {expanded && !pinned ? <PermanentSidebarProfile /> : null}
                </ScrollViewContent>
              </ScrollView>
              {pinned ? <PermanentSidebarProfile /> : null}
            </View>
          )}
        />
        <RecordingNotice keyboardInset={keyboardInset} />
      </>
    )
  }
  if (keyboardInset > 0 && tabs.some((tab) => tab.name === 'AsistenteTab' && tab.selected))
    return <RecordingNotice keyboardInset={keyboardInset} />
  return (
    <>
      <MenuSurface
        blurSourceRef={blurSourceRef}
        cornerRadius={dockRadius}
        fill
        layout={{
          position: 'absolute',
          left: horizontalMargin,
          bottom: bottom + TAB_BAR_BOTTOM_PADDING,
          width: dockWidth,
          height: dockHeight,
        }}
        contentLayout={{
          overflow: 'hidden',
        }}
      >
        <View
          ref={expandedRowRef}
          isUserInteractionEnabled={!collapsed}
          layout={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            width: expandedRowWidth,
            paddingHorizontal: DOCK_INNER_PADDING,
            flexDirection: 'row',
            alignItems: 'center',
          }}
        >
          <View
            ref={rowRef}
            layout={{
              flex: 1,
              alignSelf: 'stretch',
              flexDirection: 'row',
              alignItems: 'center',
            }}
          >
            {activeIndex >= 0 ? (
              <View
                isUserInteractionEnabled={false}
                layout={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: 0,
                  right: 0,
                  flexDirection: 'row',
                  alignItems: 'center',
                }}
              >
                {tabs.map(({ name }, index) => (
                  <View
                    key={name}
                    isUserInteractionEnabled={false}
                    layout={{
                      flex: 1,
                      height: indicatorHeight,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {index === activeIndex ? (
                      <View
                        ref={indicatorRef}
                        isUserInteractionEnabled={false}
                        layout={{ width: indicatorWidth, height: indicatorHeight }}
                        style={{
                          background: colors.surfaceContainer,
                          cornerRadius: radii.full,
                        }}
                      />
                    ) : null}
                  </View>
                ))}
              </View>
            ) : null}
            {tabs.map(({ name, label, selected, onPress }) => {
              const color = selected ? colors.onSurface : colors.onSurfaceVariant
              return (
                <FloatingPill
                  key={name}
                  surface={false}
                  shadow={false}
                  layout={{
                    flex: 1,
                    height: dockHeight,
                  }}
                  onPress={onPress}
                  accessibilityLabel={selected ? `${label}, seleccionada` : label}
                  accessibilityIdentifier={name}
                >
                  <View
                    layout={{
                      width: indicatorWidth,
                      height: indicatorHeight,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Icon
                      name={tabIcons[name]}
                      filled={selected}
                      layout={{ width: 22, height: 22 }}
                      resizeMode="contain"
                      style={{ tintColor: color }}
                    />
                  </View>
                </FloatingPill>
              )
            })}
          </View>
        </View>

        <View
          ref={compactButtonRef}
          isUserInteractionEnabled={collapsed}
          layout={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: dockHeight,
            height: dockHeight,
            alignItems: 'center',
            justifyContent: 'center',
          }}
          style={{ opacity: 0 }}
        >
          {activeTab ? (
            <FloatingPill
              surface={false}
              shadow={false}
              layout={{ width: dockHeight, height: dockHeight }}
              onPress={() => {
                hapticSelection()
                expand()
              }}
              accessibilityLabel={`Expandir navegación, ${activeTab.label} activa`}
              accessibilityIdentifier="tab-bar-expand"
            >
              <View
                layout={{
                  width: 44,
                  height: 44,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Icon
                  name={tabIcons[activeTab.name]}
                  filled
                  layout={{ width: 22, height: 22 }}
                  resizeMode="contain"
                  style={{ tintColor: colors.onSurface }}
                />
              </View>
            </FloatingPill>
          ) : null}
        </View>
      </MenuSurface>
      <QuickAddFab docked blurSourceRef={blurSourceRef} />
      <RecordingNotice keyboardInset={keyboardInset} />
    </>
  )
}
