import {
  createListDataSource,
  Image,
  List,
  type ListItem,
  type ListRenderers,
  Text,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { icons } from '../../assets/icons'
import { Card } from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { formatCOP } from '../../domain/format'
import { useTheme } from '../../theme/tokens'

const CARD_WIDTH = 272

export interface PocketCarouselProps {
  operatingBalance: number
  remuneratedBalance: number
  remuneratedRateEA: number
  projectedInterest: number
  horizonDays: 90 | 365
  onConfigure: () => void
}

type PocketKind = 'operating' | 'remunerated'

interface PocketCardData {
  kind: PocketKind
  title: string
  caption: string
  balance: number
  footer: string
  isLast: boolean
}

type PocketListTypes = {
  pocket: PocketCardData
}

function ratePercentLabel(rateEA: number): string {
  return Number((rateEA * 100).toFixed(2)).toString()
}

function PocketCard({
  data,
  width,
  height,
  onConfigure,
}: {
  data: PocketCardData
  width: number
  height: number
  onConfigure: () => void
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  const cardRef = useRef<ViewRef | null>(null)
  const isRemunerated = data.kind === 'remunerated'
  const balanceColor = isRemunerated
    ? colors.primary
    : data.balance < 0
      ? colors.error
      : colors.onSurface

  useAccessibility(
    cardRef,
    isRemunerated
      ? `Bolsillo remunerado. ${formatCOP(data.balance)}. ${data.caption} ${data.footer}. Configurar tasa.`
      : undefined,
    'button',
    true,
    false,
    onConfigure,
  )

  return (
    <Card
      variant="surface"
      padding={spacing.lg}
      onPress={isRemunerated ? onConfigure : undefined}
      viewRef={cardRef}
      layout={{ width, height, justifyContent: 'space-between' }}
    >
      <View layout={{ gap: spacing.xxs }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            numberOfLines={1}
            layout={{ flex: 1 }}
          >
            {data.title}
          </Text>
          {isRemunerated ? (
            <Image
              image={icons.arrow}
              resizeMode="contain"
              layout={{ width: 14, height: 14 }}
              style={{ tintColor: colors.onSurfaceVariant, rotate: 90 }}
            />
          ) : null}
        </View>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={1}
        >
          {data.caption}
        </Text>
      </View>

      <Text
        color={balanceColor}
        font={fonts.tabularBold}
        fontSize={typography.titleLg.fontSize}
        lineHeight={typography.titleLg.lineHeight}
        numberOfLines={1}
      >
        {formatCOP(data.balance)}
      </Text>

      <Text
        color={isRemunerated ? colors.primary : colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
        numberOfLines={1}
      >
        {data.footer}
      </Text>
    </Card>
  )
}

/**
 * Horizontal pocket cards inside the vertical screen list. The next card peeks
 * on purpose; it is the only scroll affordance, so no edge gradients are added.
 */
export function PocketCarousel({
  operatingBalance,
  remuneratedBalance,
  remuneratedRateEA,
  projectedInterest,
  horizonDays,
  onConfigure,
}: PocketCarouselProps) {
  const { spacing, typography } = useTheme()
  const [dataSource] = useState(() => createListDataSource<PocketListTypes>())
  const gap = spacing.md
  const cardHeight =
    Math.ceil(
      spacing.lg * 2 +
        typography.titleMd.lineHeight +
        spacing.xxs +
        typography.bodySm.lineHeight +
        spacing.md +
        typography.titleLg.lineHeight +
        spacing.sm +
        typography.bodySm.lineHeight,
    ) + spacing.xs

  const items = useMemo<ListItem<PocketListTypes, 'pocket'>[]>(() => {
    const horizonLabel = horizonDays === 90 ? '90 días' : '12 meses'
    return [
      {
        type: 'pocket',
        key: 'operating',
        width: CARD_WIDTH + gap,
        data: {
          kind: 'operating',
          title: 'Cuenta operativa',
          caption: '0% E.A.',
          balance: operatingBalance,
          footer: 'Gastos del día a día',
          isLast: false,
        },
      },
      {
        type: 'pocket',
        key: 'remunerated',
        width: CARD_WIDTH,
        data: {
          kind: 'remunerated',
          title: 'Bolsillo remunerado',
          caption: `${ratePercentLabel(remuneratedRateEA)}% E.A.`,
          balance: remuneratedBalance,
          footer: `${formatCOP(projectedInterest, { compact: true, signed: true })} est. en ${horizonLabel}`,
          isLast: true,
        },
      },
    ]
  }, [gap, horizonDays, operatingBalance, projectedInterest, remuneratedBalance, remuneratedRateEA])

  const renderers = useMemo<ListRenderers<PocketListTypes>>(
    () => ({
      pocket: ({ item }) => (
        <View
          layout={{
            width: item.data.isLast ? CARD_WIDTH : CARD_WIDTH + gap,
            paddingRight: item.data.isLast ? 0 : gap,
            justifyContent: 'center',
          }}
        >
          <PocketCard
            data={item.data}
            width={CARD_WIDTH}
            height={cardHeight}
            onConfigure={onConfigure}
          />
        </View>
      ),
    }),
    [cardHeight, gap, onConfigure],
  )

  useLayoutEffect(() => {
    dataSource.replaceData(items, false)
  }, [dataSource, items])

  return (
    <View layout={{ width: '100%', height: cardHeight }}>
      <List
        dataSource={dataSource}
        renderers={renderers}
        horizontal
        estimatedItemSize={CARD_WIDTH}
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        layout={{ flex: 0, flexShrink: 0, width: '100%', height: cardHeight }}
      />
    </View>
  )
}
