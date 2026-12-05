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
  onEdit?: () => void
}

function receiptTitle(receipt: ChatReceipt): string {
  switch (receipt.undo.kind) {
    case 'register_and_pay':
      return 'Registrado y pagado'
    case 'delete_rule':
      return 'Registrado'
    case 'uncollect_receivable':
      return 'Cobrado'
    case 'undo_debt_installment':
      return 'Cuota pagada'
    case 'unpay_occurrence':
      return 'Pagado'
    case 'reverse_transfer':
      return 'Transferencia'
  }
}

export function ReceiptCard({
  receipt,
  label,
  undone,
  onUndo,
  onMarkPaid,
  onEdit,
}: ReceiptCardProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const title = receiptTitle(receipt)
  const canMarkPaid = receipt.markPaid !== undefined && !undone && onMarkPaid !== undefined
  const canEdit = receipt.ruleId !== undefined && !undone && onEdit !== undefined
  const showActionRow = canMarkPaid || canEdit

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
        ) : showActionRow ? null : (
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

      {showActionRow ? (
        <View layout={{ flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm }}>
          {canEdit ? (
            <Button
              variant="ghost"
              size="sm"
              title="Editar"
              accessibilityLabel="Editar movimiento"
              onPress={() => onEdit?.()}
            />
          ) : null}
          {canMarkPaid ? (
            <Button
              variant="subtle"
              size="sm"
              title="Marcar pagado"
              accessibilityLabel="Marcar registro como pagado"
              onPress={onMarkPaid}
            />
          ) : null}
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
