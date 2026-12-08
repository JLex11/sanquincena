import { Image, type ImageProps, Text, View } from 'nitro-ui-renderer'
import { useMemo } from 'react'
import { icons } from '../../assets/icons'
import { AnimatedBadge, Card } from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { useTheme } from '../../theme/tokens'

export interface CaptureSectionProps {
  receiptOpenCount: number
  inboxPendingCount: number
  onOpenComprobantes: () => void
  onOpenAnalizarMensaje: () => void
  onOpenBandeja: () => void
}

interface CaptureRowData {
  key: string
  icon: ImageProps['image']
  title: string
  caption: string
  count: number
  accessibilityLabel: string
  onPress: () => void
}

function CaptureRow({ row, isLast }: { row: CaptureRowData; isLast: boolean }) {
  const { colors, radii, spacing, typography } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: row.onPress,
    pressedScale: 0.985,
  })
  useAccessibility(viewRef, row.accessibilityLabel, 'button', true, false, row.onPress)

  return (
    <View>
      <View
        ref={viewRef}
        gestureRecognizers={gestureRecognizers}
        isUserInteractionEnabled
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.md,
        }}
      >
        <View
          layout={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}
          style={{ background: colors.surfaceContainer, cornerRadius: radii.full }}
        >
          <Image
            image={row.icon}
            resizeMode="contain"
            layout={{ width: 18, height: 18 }}
            style={{ tintColor: colors.onSurface }}
          />
        </View>

        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            numberOfLines={1}
          >
            {row.title}
          </Text>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
            numberOfLines={1}
          >
            {row.caption}
          </Text>
        </View>

        <AnimatedBadge
          visible={row.count > 0}
          label={String(row.count)}
          tone="primary"
          size="sm"
          pulseValue={row.count}
        />

        <Image
          image={icons.arrow}
          resizeMode="contain"
          layout={{ width: 16, height: 16 }}
          style={{ tintColor: colors.onSurfaceVariant, rotate: 90 }}
        />
      </View>

      {!isLast ? (
        <View
          layout={{ height: 1, marginHorizontal: spacing.lg }}
          style={{ background: colors.outlineVariant }}
        />
      ) : null}
    </View>
  )
}

/** One menu card for every capture and detection entry point in the tab. */
export function CaptureSection({
  receiptOpenCount,
  inboxPendingCount,
  onOpenComprobantes,
  onOpenAnalizarMensaje,
  onOpenBandeja,
}: CaptureSectionProps) {
  const { colors, spacing, typography } = useTheme()

  const rows = useMemo<CaptureRowData[]>(
    () => [
      {
        key: 'comprobantes',
        icon: icons.receipt,
        title: 'Comprobantes',
        caption: 'Escanear o revisar capturas',
        count: receiptOpenCount,
        accessibilityLabel:
          receiptOpenCount > 0
            ? `Comprobantes. ${receiptOpenCount} por revisar.`
            : 'Comprobantes. Escanear o revisar capturas.',
        onPress: onOpenComprobantes,
      },
      {
        key: 'analizar',
        icon: icons.clipboard,
        title: 'Analizar mensaje',
        caption: 'Convierte un mensaje en movimiento',
        count: 0,
        accessibilityLabel: 'Analizar mensaje bancario.',
        onPress: onOpenAnalizarMensaje,
      },
      {
        key: 'bandeja',
        icon: icons.wallet,
        title: 'Abrir bandeja',
        caption: 'Movimientos detectados en tus bancos',
        count: inboxPendingCount,
        accessibilityLabel:
          inboxPendingCount > 0
            ? `Abrir bandeja. ${inboxPendingCount} pendientes.`
            : 'Abrir bandeja. Movimientos detectados en tus bancos.',
        onPress: onOpenBandeja,
      },
    ],
    [inboxPendingCount, onOpenAnalizarMensaje, onOpenBandeja, onOpenComprobantes, receiptOpenCount],
  )

  return (
    <View layout={{ gap: spacing.md }}>
      <Text
        color={colors.onSurface}
        fontSize={typography.headlineMd.fontSize}
        lineHeight={typography.headlineMd.lineHeight}
        fontWeight={typography.headlineMd.fontWeight}
        numberOfLines={1}
      >
        Captura y detección
      </Text>

      <Card variant="low" padding={0}>
        {rows.map((row, index) => (
          <CaptureRow key={row.key} row={row} isLast={index === rows.length - 1} />
        ))}
      </Card>
    </View>
  )
}
