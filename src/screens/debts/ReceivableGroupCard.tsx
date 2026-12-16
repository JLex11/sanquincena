import { SharedElement } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { memo } from 'react'
import { Icon } from '../../assets/icons'
import { AvatarBadge, Card } from '../../components/ui'
import { formatCOP } from '../../domain/format'
import type { ReceivableGroup } from '../../domain/receivable'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../theme/tokens'
import { receivableShortDate } from './receivablePresentation'

export interface ReceivableGroupCardProps {
  group: ReceivableGroup
  onOpen: (debtorKey: string) => void
}

export const ReceivableGroupCard = memo(function ReceivableGroupCard({
  group,
  onOpen,
}: ReceivableGroupCardProps) {
  const { colors, radii, spacing, typography, fonts } = useTheme()

  const displayName = group.debtor ? group.debtor : 'Sin nombre'
  const pillText =
    group.receivables.length === 1 ? '1 cuenta' : `${group.receivables.length} cuentas`

  const metaColor = group.hasOverduePending ? colors.error : colors.onSurfaceVariant
  let metaText: string
  if (group.nextCollectionDateISO !== null) {
    metaText = `${group.hasOverduePending ? 'Cobro vencido' : 'Próximo cobro'} · ${receivableShortDate(group.nextCollectionDateISO)}`
  } else if (group.lastCollectionDateISO !== null) {
    metaText = `Último cobro · ${receivableShortDate(group.lastCollectionDateISO)}`
  } else {
    metaText = 'Sin cobros registrados'
  }

  const subtitle =
    group.heroKind === 'collected'
      ? 'Cobrado'
      : group.receivables.length === 1
        ? (group.receivables[0]?.title ?? '')
        : 'Cuentas agrupadas'

  return (
    <Card
      variant="surface"
      padding={spacing.md}
      onPress={() => onOpen(group.key)}
      accessibilityLabel={`${displayName}, ${formatCOP(group.heroTotal)} ${group.heroKind === 'pending' ? 'por cobrar' : 'cobrado'}, ${pillText}, ${metaText}. Abrir detalle`}
    >
      <View layout={{ gap: spacing.sm }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <AvatarBadge name={group.debtor} size={40} />
          <View layout={{ flex: 1, gap: spacing.xxs }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              fontWeight={typography.titleMd.fontWeight}
              numberOfLines={1}
              layout={{ flexShrink: 1 }}
            >
              {displayName}
            </Text>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              numberOfLines={1}
            >
              {subtitle}
            </Text>
          </View>
          <View
            layout={{
              flexShrink: 0,
              paddingHorizontal: spacing.sm,
              paddingVertical: spacing.xxs,
              ...hairlineBorderLayout(1),
            }}
            style={{
              cornerRadius: radii.full,
              ...hairlineBorderStyle(colors, colors.outlineVariant),
            }}
          >
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
              numberOfLines={1}
            >
              {pillText}
            </Text>
          </View>
        </View>

        <SharedElement id={`receivable-${encodeURIComponent(group.key)}`}>
          <Text
            color={group.heroKind === 'pending' ? colors.onSurface : colors.onSurfaceVariant}
            font={fonts.tabularBold}
            fontSize={typography.headlineMd.fontSize}
            lineHeight={typography.headlineMd.lineHeight}
            numberOfLines={1}
          >
            {formatCOP(group.heroTotal)}
          </Text>
        </SharedElement>

        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
          <Icon
            name="calendar"
            resizeMode="contain"
            layout={{ width: 14, height: 14 }}
            style={{ tintColor: metaColor }}
          />
          <Text
            color={metaColor}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight="semibold"
            layout={{ flex: 1 }}
          >
            {metaText}
          </Text>
        </View>
      </View>
    </Card>
  )
})
