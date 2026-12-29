import {
  ScrollView,
  ScrollViewContent,
  Text,
  useKeyboardInset,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react'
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
import { GlassBackdrop } from '../components/ui/GlassBackdrop'
import { MenuSurface } from '../components/ui/MenuSurface'
import { announceAccessibility } from '../components/ui/useAccessibility'
import { useFinancialFlags } from '../state/financialSelectors'
import { useTheme } from '../theme/tokens'
import type { RootTabParamList } from './types'

const DOCK_BORDER_WIDTH = 1
const DOCK_INNER_PADDING = 4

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
        left: (layout.adaptive ? layout.safeArea.left + layout.navigationWidth : 0) + spacing.md,
        right: (layout.adaptive ? layout.safeArea.right : 0) + spacing.md,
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
  const { colors, motion, reducedMotion, spacing, radii, typography } = useTheme()
  const { bottom } = useSafeAreaInsets()
  const keyboardInset = Math.max(useKeyboardInset(), useAppKeyboardInset())
  const layout = useAdaptiveLayout()
  const sidebar = useAppSidebar()
  const toggle = useToggleSidebar()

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
  const placementRef = useRef<{ count: number; index: number } | null>(null)

  const activeIndex = tabs.findIndex((tab) => tab.selected)
  const tabCount = tabs.length
  const expandedRowWidth = Math.max(0, expandedWidth - DOCK_BORDER_WIDTH * 2)
  const innerRowWidth = Math.max(0, expandedRowWidth - DOCK_INNER_PADDING * 2)
  // Keep top, bottom, left and right insets identical (border + inner padding = 5pt)
  // so the active pill's corner radius is concentric with the outer dock capsule.
  const indicatorHeight = dockHeight - (DOCK_BORDER_WIDTH + DOCK_INNER_PADDING) * 2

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

  // Yoga owns the final position; translate from the previous column's center.
  useLayoutEffect(() => {
    const indicator = indicatorRef.current
    if (layout.adaptive || !indicator || activeIndex < 0) {
      placementRef.current = null
      return
    }
    const previous = placementRef.current
    placementRef.current = { count: tabCount, index: activeIndex }
    if (previous?.count !== tabCount || previous.index === activeIndex) return
    if (reducedMotion) {
      indicator.setTranslation(0, 0, 0)
      return
    }
    const width = rowWidthRef.current
    if (width <= 0) return
    indicator.setTranslation((width * (previous.index - activeIndex)) / tabCount, 0, 0)
    indicator
      .animateSpring(motion.selectionSlide, 0.85, () => {
        indicator.setTranslation(0, 0, 0)
      })
      .startAnimation()
  }, [activeIndex, layout.adaptive, motion.selectionSlide, reducedMotion, tabCount])

  if (layout.adaptive) {
    const expanded = layout.navigationMode === 'sidebar'
    const large = layout.widthClass === 'large'
    const { left, top } = layout.safeArea
    const edge = layout.headerMode === 'compact' ? spacing.xs : FLOATING_HEADER_TOP_GAP
    // Reserve at least two scrollable rows between the fixed controls in short windows.
    const pinned = expanded && layout.usableHeight >= 5 * 44 + 2 * edge + 3 * spacing.xs
    const railItemSize = dockHeight - (DOCK_BORDER_WIDTH + DOCK_INNER_PADDING) * 2
    const menu = expanded ? (
      <Button
        variant="ghost"
        title="SanQuincena"
        layout={{ justifyContent: 'flex-start', gap: spacing.lg }}
        accessibilityLabel={expanded ? 'Contraer navegación' : 'Expandir navegación'}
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
    ) : (
      <FloatingPill
        surface={false}
        onPress={large ? toggle : () => sidebar?.openSidebar()}
        accessibilityLabel={large ? 'Expandir navegación' : 'Abrir menú'}
        layout={{ width: 44, height: 44 }}
      >
        <GlassBackdrop
          cornerRadius={radii.full}
          blurSourceRef={blurSourceRef}
          borderColor={colors.outlineVariant}
        />
        <View layout={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Icon
            name="menu"
            layout={{ width: 20, height: 20 }}
            resizeMode="contain"
            style={{ tintColor: colors.onSurface }}
          />
        </View>
      </FloatingPill>
    )
    return (
      <>
        <QuickAddFab
          blurSourceRef={blurSourceRef}
          renderRail={(trigger) =>
            expanded ? (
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
                <View
                  isUserInteractionEnabled={false}
                  layout={{ position: 'absolute', top: 0, bottom: 0, right: 0, width: 1 }}
                  style={{ background: colors.outlineVariant }}
                />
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
                            justifyContent: 'flex-start',
                            paddingHorizontal: spacing.sm,
                            paddingTop: edge,
                            paddingBottom: edge + layout.safeArea.bottom,
                            gap: spacing.xs,
                          }
                    }
                  >
                    {pinned ? null : menu}
                    {pinned ? null : trigger}
                    {tabs.map(({ name, label, selected, onPress }) => {
                      const color = selected ? colors.onSurface : colors.onSurfaceVariant
                      return (
                        <FloatingPill
                          key={name}
                          surface={false}
                          onPress={onPress}
                          accessibilityIdentifier={name}
                          accessibilityLabel={selected ? `${label}, seleccionada` : label}
                          layout={{ height: 44 }}
                        >
                          <View
                            layout={{
                              flex: 1,
                              alignSelf: 'stretch',
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'flex-start',
                              gap: spacing.lg,
                              paddingHorizontal: spacing.lg,
                            }}
                            style={{
                              cornerRadius: radii.full,
                              background: selected
                                ? colors.surfaceContainer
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
                            <Text {...typography.titleMd} numberOfLines={1} color={color}>
                              {label}
                            </Text>
                          </View>
                        </FloatingPill>
                      )
                    })}
                    <PermanentSidebarLinks />
                    {pinned ? null : <PermanentSidebarProfile />}
                  </ScrollViewContent>
                </ScrollView>
                {pinned ? <PermanentSidebarProfile /> : null}
              </View>
            ) : (
              <View
                layout={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  bottom: 0,
                  width: left + layout.navigationWidth,
                  paddingLeft: left,
                  paddingTop: top + edge,
                  paddingBottom: layout.safeArea.bottom + spacing.sm,
                  alignItems: 'center',
                  gap: spacing.xs,
                }}
              >
                {menu}
                <ScrollView
                  layout={{ flex: 1 }}
                  showsVerticalScrollIndicator={false}
                  contentInsetAdjustmentBehavior="never"
                >
                  <ScrollViewContent
                    layout={{
                      flexGrow: 1,
                      justifyContent: 'center',
                      alignItems: 'center',
                      paddingVertical: spacing.xxs,
                    }}
                  >
                    <MenuSurface
                      blurSourceRef={blurSourceRef}
                      cornerRadius={dockRadius}
                      contentLayout={{
                        padding: DOCK_INNER_PADDING,
                        gap: DOCK_INNER_PADDING,
                        alignItems: 'center',
                      }}
                      layout={{ width: dockHeight }}
                    >
                      {tabs.map(({ name, label, selected, onPress }) => {
                        const color = selected ? colors.onSurface : colors.onSurfaceVariant
                        return (
                          <FloatingPill
                            key={name}
                            surface={false}
                            onPress={onPress}
                            accessibilityIdentifier={name}
                            accessibilityLabel={selected ? `${label}, seleccionada` : label}
                            layout={{ width: railItemSize, height: railItemSize }}
                          >
                            <View
                              layout={{
                                width: railItemSize,
                                height: railItemSize,
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                              style={{
                                cornerRadius: radii.full,
                                background: selected ? colors.surfaceContainer : undefined,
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
                    </MenuSurface>
                  </ScrollViewContent>
                </ScrollView>
                {trigger}
              </View>
            )
          }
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
          width: expandedWidth,
          height: dockHeight,
        }}
        contentLayout={{
          overflow: 'hidden',
        }}
      >
        <View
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
                        layout={{ width: '100%', height: indicatorHeight }}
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
                      width: '100%',
                      height: indicatorHeight,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Icon
                      name={tabIcons[name]}
                      filled={selected}
                      layout={{ width: 20, height: 20 }}
                      resizeMode="contain"
                      style={{ tintColor: color }}
                    />
                    <Text
                      {...typography.labelSm}
                      color={color}
                      numberOfLines={1}
                      layout={{ maxWidth: '100%' }}
                    >
                      {label}
                    </Text>
                  </View>
                </FloatingPill>
              )
            })}
          </View>
        </View>
      </MenuSurface>
      <QuickAddFab docked blurSourceRef={blurSourceRef} />
      <RecordingNotice keyboardInset={keyboardInset} />
    </>
  )
}
