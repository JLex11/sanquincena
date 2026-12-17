import {
  ScrollView,
  ScrollViewContent,
  Text,
  useKeyboardInset,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { Fragment, type RefObject, useEffect, useRef } from 'react'
import { Icon, type IconName } from '../assets/icons'
import {
  FloatingPill,
  QuickAddFab,
  TAB_BAR_BOTTOM_PADDING,
  TAB_BAR_HEIGHT,
  TAB_BAR_ITEM_HEIGHT,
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
import { announceAccessibility } from '../components/ui/useAccessibility'
import { useFinancialFlags } from '../state/financialSelectors'
import { useTheme } from '../theme/tokens'
import type { RootTabParamList } from './types'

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
const TAB_ITEM_MAX_WIDTH = 60
const TAB_CENTER_GAP = 50

export function MainTabBar({
  tabs,
  blurSourceRef,
}: {
  tabs: { name: TabName; label: string; selected: boolean; onPress: () => void }[]
  blurSourceRef?: RefObject<ViewRef | null>
}) {
  const { colors, spacing, radii, typography } = useTheme()
  const { bottom } = useSafeAreaInsets()
  const keyboardInset = Math.max(useKeyboardInset(), useAppKeyboardInset())
  const layout = useAdaptiveLayout()
  const sidebar = useAppSidebar()
  const toggle = useToggleSidebar()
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
      <View
        layout={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: TAB_BAR_HEIGHT + bottom,
          paddingBottom: bottom + TAB_BAR_BOTTOM_PADDING,
          paddingHorizontal: spacing.md,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.sm,
        }}
        style={{ background: colors.canvas }}
      >
        {tabs.map(({ name, label, selected, onPress }) => {
          const color = selected ? colors.onSurface : colors.onSurfaceVariant
          return (
            <Fragment key={name}>
              {name === 'PlataTab' ? (
                <View
                  layout={{
                    width: TAB_CENTER_GAP,
                    height: TAB_BAR_ITEM_HEIGHT,
                    flexShrink: 0,
                  }}
                />
              ) : null}
              <FloatingPill
                surface={false}
                shadow={false}
                layout={{
                  flex: 1,
                  maxWidth: TAB_ITEM_MAX_WIDTH,
                  height: TAB_BAR_ITEM_HEIGHT,
                }}
                onPress={onPress}
                accessibilityLabel={selected ? `${label}, seleccionada` : label}
                accessibilityIdentifier={name}
              >
                <View
                  layout={{
                    width: '100%',
                    height: 44,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  style={{
                    background: selected ? colors.surfaceContainer : colors.canvas,
                    cornerRadius: radii.full,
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
            </Fragment>
          )
        })}
      </View>
      <QuickAddFab docked blurSourceRef={blurSourceRef} />
      <RecordingNotice keyboardInset={keyboardInset} />
    </>
  )
}
