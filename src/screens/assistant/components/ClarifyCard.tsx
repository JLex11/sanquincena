import { Text, View } from 'nitro-ui-renderer'
import { Button, Card } from '../../../components/ui'
import type { ChatSlot } from '../../../domain/chat/types'
import { useTheme } from '../../../theme/tokens'

export interface ClarifyCardProps {
  missing: readonly ChatSlot[]
  onOpenForm: () => void
}

const SLOT_COPY: Record<ChatSlot, { title: string; body: string }> = {
  amount: {
    title: 'Falta el monto',
    body: 'Dime cuánto y lo registro en un toque.',
  },
  title: {
    title: 'Falta el nombre',
    body: '¿Cómo lo llamamos?',
  },
  startDate: {
    title: 'Falta la fecha',
    body: '¿Para qué día lo registro?',
  },
  frequency: {
    title: 'Falta la frecuencia',
    body: '¿Se repite cada mes?',
  },
  kind: {
    title: 'Falta un dato',
    body: 'Complétalo y lo registro.',
  },
  category: {
    title: 'Falta un dato',
    body: 'Complétalo y lo registro.',
  },
  pocket: {
    title: 'Falta un dato',
    body: 'Complétalo y lo registro.',
  },
}

export function ClarifyCard({ missing, onOpenForm }: ClarifyCardProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const slot = missing[0]
  const copy = slot
    ? SLOT_COPY[slot]
    : { title: 'Falta un dato', body: 'Complétalo y lo registro.' }

  return (
    <Card
      variant="low"
      padding={spacing.md}
      layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}
    >
      <View
        layout={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}
        style={{ background: colors.surfaceContainer, cornerRadius: radii.full }}
      >
        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
        >
          ?
        </Text>
      </View>

      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          numberOfLines={1}
        >
          {copy.title}
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={2}
        >
          {copy.body}
        </Text>
      </View>

      <Button
        variant="tonal"
        size="sm"
        title="Abrir formulario"
        accessibilityLabel="Abrir formulario para completar el dato"
        onPress={onOpenForm}
        layout={{ flexShrink: 0 }}
      />
    </Card>
  )
}
