import { Image, Text, View } from 'nitro-ui-renderer'
import { icons } from '../../../assets/icons'
import { Button, Card } from '../../../components/ui'
import type { ChatReceipt } from '../../../state/chatActions'
import { useTheme } from '../../../theme/tokens'

export interface ReceiptCardProps {
  receipt: ChatReceipt
  label: string
  undone: boolean
  onUndo: () => void
  onMarkPaid?: () => void
}

export function ReceiptCard({ receipt, label, undone, onUndo, onMarkPaid }: ReceiptCardProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const title =
    receipt.undo.kind === 'register_and_pay'
      ? 'Registrado y pagado'
      : receipt.undo.kind === 'delete_rule'
        ? 'Registrado'
        : 'Pagado'
  const canMarkPaid = receipt.markPaid !== undefined && !undone && onMarkPaid !== undefined

  return (
    <Card
      variant="surface"
      padding={14}
      layout={{ flexDirection: 'column', gap: spacing.sm }}
      style={{ opacity: undone ? 0.55 : 1 }}
    >
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View
          layout={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}
          style={{
            background: undone ? colors.surfaceContainer : colors.primaryContainer,
            cornerRadius: radii.full,
          }}
        >
          <Image
            image={icons.check}
            resizeMode="contain"
            layout={{ width: 16, height: 16 }}
            style={{ tintColor: undone ? colors.onSurfaceVariant : colors.primary }}
          />
        </View>

        <View layout={{ flex: 1, gap: 2 }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
            numberOfLines={1}
          >
            {title}
          </Text>
          <Text
            color={colors.onSurface}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
            fontWeight={typography.bodyMd.fontWeight}
            numberOfLines={2}
          >
            {label}
          </Text>
        </View>

        {undone ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
            numberOfLines={1}
            layout={{ flexShrink: 0 }}
          >
            Deshecho
          </Text>
        ) : canMarkPaid ? null : (
          <Button
            variant="ghost"
            size="sm"
            title="Deshacer"
            accessibilityLabel="Deshacer registro"
            onPress={onUndo}
            layout={{ flexShrink: 0 }}
          />
        )}
      </View>

      {canMarkPaid ? (
        <View layout={{ flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm }}>
          <Button
            variant="subtle"
            size="sm"
            title="Marcar pagado"
            accessibilityLabel="Marcar registro como pagado"
            onPress={onMarkPaid}
          />
          <Button
            variant="ghost"
            size="sm"
            title="Deshacer"
            accessibilityLabel="Deshacer registro"
            onPress={onUndo}
          />
        </View>
      ) : null}
    </Card>
  )
}
