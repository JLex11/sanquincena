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
  recovered?: boolean
  onOpen: (debtorKey: string) => void
}

export const ReceivableGroupCard = memo(function ReceivableGroupCard({
  group,
  recovered = false,
  onOpen,
}: ReceivableGroupCardProps) {
  const { colors, radii, spacing, typography, fonts } = useTheme()

  const displayName = group.debtor ? group.debtor : 'Sin nombre'
  const pillText =
    group.receivables.length === 1 ? '1 cuenta' : `${group.receivables.length} cuentas`

  const amount = recovered ? group.collectedTotal : group.heroTotal
  const showingBalance = !recovered && group.heroKind === 'pending'
  const metaColor = recovered
    ? colors.primary
    : group.hasOverduePending
      ? colors.error
      : colors.onSurfaceVariant
  let metaText: string
  if (recovered) {
    metaText = group.pendingReceivables.length
      ? 'Incluye abonos parciales'
      : 'Cobrado en su totalidad'
  } else if (group.nextCollectionDateISO !== null) {
    metaText = `${group.hasOverduePending ? 'Cobro vencido' : 'Próximo cobro'} · ${receivableShortDate(group.nextCollectionDateISO)}`
  } else if (group.lastCollectionDateISO !== null) {
    metaText = `Último cobro · ${receivableShortDate(group.lastCollectionDateISO)}`
  } else {
    metaText = 'Sin cobros registrados'
  }

  const subtitle =
    group.heroKind === 'collected' && !recovered
      ? 'Cobrado'
      : group.receivables.length === 1
        ? (group.receivables[0]?.title ?? '')
        : 'Cuentas agrupadas'

  return (
    <Card
      variant="surface"
      padding={spacing.md}
      onPress={() => onOpen(group.key)}
      accessibilityLabel={`${displayName}, ${formatCOP(amount)} ${showingBalance ? 'por cobrar' : 'cobrado'}, ${pillText}, ${metaText}. Abrir detalle`}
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
            color={
              recovered
                ? colors.primary
                : showingBalance
                  ? colors.onSurface
                  : colors.onSurfaceVariant
            }
            font={fonts.tabularBold}
            fontSize={typography.headlineMd.fontSize}
            lineHeight={typography.headlineMd.lineHeight}
            numberOfLines={1}
          >
            {formatCOP(amount)}
          </Text>
        </SharedElement>

        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
          <Icon
            name={recovered ? 'checkCircle' : 'calendar'}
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
