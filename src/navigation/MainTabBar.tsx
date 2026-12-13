import { Text, useKeyboardInset, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { Icon, type IconName } from '../assets/icons'
import { FloatingPill, QuickAddFab, TAB_BAR_HEIGHT, useAppKeyboardInset } from '../components/ui'
import { useTheme } from '../theme/tokens'
import type { RootTabParamList } from './types'

type TabName = keyof RootTabParamList
const tabIcons: Record<TabName, IconName> = {
  HoyTab: 'hoyTab',
  PlanTab: 'planTab',
  PlataTab: 'plataTab',
  AsistenteTab: 'sparkle',
}

export function MainTabBar({
  tabs,
}: {
  tabs: { name: TabName; label: string; selected: boolean; onPress: () => void }[]
}) {
  const { colors, spacing, radii, typography } = useTheme()
  const { bottom } = useSafeAreaInsets()
  const keyboardInset = Math.max(useKeyboardInset(), useAppKeyboardInset())
  if (keyboardInset > 0 && tabs.some((tab) => tab.name === 'AsistenteTab' && tab.selected))
    return null
  return (
    <>
      <View
        layout={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: TAB_BAR_HEIGHT + bottom,
          paddingBottom: bottom,
          paddingHorizontal: spacing.sm,
          flexDirection: 'row',
          alignItems: 'center',
        }}
        style={{ background: colors.surface }}
      >
        <View
          layout={{ position: 'absolute', top: 0, left: 0, right: 0, height: 1 }}
          style={{ background: colors.outlineVariant }}
        />
        {tabs.map(({ name, label, selected, onPress }) => {
          const color = selected ? colors.primary : colors.onSurfaceVariant
          return (
            <FloatingPill
              key={name}
              surface={false}
              shadow={false}
              layout={{ flex: 1, height: 64, marginLeft: name === 'PlataTab' ? 50 : 0 }}
              onPress={onPress}
              accessibilityLabel={selected ? `${label}, seleccionada` : label}
              accessibilityIdentifier={name}
            >
              <View layout={{ alignItems: 'center', gap: spacing.xs }}>
                <View
                  layout={{ width: 60, height: 32, alignItems: 'center', justifyContent: 'center' }}
                  style={{
                    background: selected ? colors.primaryContainer : colors.surface,
                    cornerRadius: radii.full,
                  }}
                >
                  <Icon
                    name={tabIcons[name]}
                    layout={{ width: 21, height: 21 }}
                    resizeMode="contain"
                    style={{ tintColor: color }}
                  />
                </View>
                <Text {...typography.labelMd} numberOfLines={1} color={color}>
                  {label}
                </Text>
              </View>
            </FloatingPill>
          )
        })}
      </View>
      <QuickAddFab docked />
    </>
  )
}
