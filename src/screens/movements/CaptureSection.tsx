import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useMemo, useRef } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { AnimatedBadge, Button, EnteringView, useDisclosureChevron } from '../../components/ui'
import { IconTile } from '../../components/ui/TabSurface'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { useTheme } from '../../theme/tokens'

export interface CaptureSectionProps {
  expanded: boolean
  onToggle: () => void
  receiptOpenCount: number
  inboxPendingCount: number
  onOpenComprobantes: () => void
  onOpenAnalizarMensaje: () => void
  onOpenBandeja: () => void
}

interface CaptureRowData {
  key: string
  icon: IconName
  title: string
  caption: string
  count: number
  accessibilityLabel: string
  onPress: () => void
}

function CaptureRow({ row, isLast }: { row: CaptureRowData; isLast: boolean }) {
  const { colors, spacing, typography } = useTheme()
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
          paddingVertical: spacing.md,
        }}
      >
        <IconTile icon={row.icon} />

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

        <Icon
          name="arrow"
          resizeMode="contain"
          layout={{ width: 16, height: 16 }}
          style={{ tintColor: colors.onSurfaceVariant }}
        />
      </View>

      {!isLast ? (
        <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
      ) : null}
    </View>
  )
}

export function CaptureSection({
  expanded,
  onToggle,
  receiptOpenCount,
  inboxPendingCount,
  onOpenComprobantes,
  onOpenAnalizarMensaje,
  onOpenBandeja,
}: CaptureSectionProps) {
  const { colors, spacing } = useTheme()
  const chevronRef = useRef<ViewRef | null>(null)
  useDisclosureChevron(chevronRef, expanded)

  const rows = useMemo<CaptureRowData[]>(
    () => [
      {
        key: 'comprobantes',
        icon: 'receipt',
        title: receiptOpenCount ? 'Comprobantes por revisar' : 'Comprobantes',
        caption: 'Escanear o revisar comprobantes',
        count: receiptOpenCount,
        accessibilityLabel:
          receiptOpenCount > 0
            ? `Comprobantes. ${receiptOpenCount} por revisar.`
            : 'Comprobantes. Escanear o revisar capturas.',
        onPress: onOpenComprobantes,
      },
      {
        key: 'analizar',
        icon: 'clipboard',
        title: 'Analizar mensaje',
        caption: 'Convierte un mensaje en movimiento',
        count: 0,
        accessibilityLabel: 'Analizar mensaje bancario.',
        onPress: onOpenAnalizarMensaje,
      },
      {
        key: 'bandeja',
        icon: 'wallet',
        title: 'Movimientos detectados',
        caption: 'Revisa los avisos de tu banco',
        count: inboxPendingCount,
        accessibilityLabel:
          inboxPendingCount > 0
            ? `Movimientos detectados. ${inboxPendingCount} pendientes. Abrir bandeja.`
            : 'Movimientos detectados. Abrir bandeja.',
        onPress: onOpenBandeja,
      },
    ],
    [inboxPendingCount, onOpenAnalizarMensaje, onOpenBandeja, onOpenComprobantes, receiptOpenCount],
  )

  const pending = rows.filter((row) => row.count > 0)
  const optional = rows.filter((row) => row.count === 0)
  const title = pending.length ? 'Más formas de registrar' : 'Comprobantes y mensajes'
  return (
    <View>
      {pending.map((row, index) => (
        <CaptureRow key={row.key} row={row} isLast={index === pending.length - 1} />
      ))}
      <Button
        title={title}
        variant="ghost"
        accessibilityLabel={`${expanded ? 'Ocultar' : 'Mostrar'} ${title.toLowerCase()}`}
        onPress={onToggle}
        layout={{ paddingHorizontal: 0, justifyContent: 'space-between', minHeight: 44 }}
        rightIcon={
          <View ref={chevronRef} layout={{ width: spacing.md, height: spacing.md }}>
            <Icon
              name="arrow"
              layout={{ width: spacing.md, height: spacing.md }}
              style={{ tintColor: colors.primary }}
            />
          </View>
        }
      />
      {expanded && optional.length > 0 ? (
        <EnteringView>
          {optional.map((row, index) => (
            <CaptureRow key={row.key} row={row} isLast={index === optional.length - 1} />
          ))}
        </EnteringView>
      ) : null}
    </View>
  )
}
