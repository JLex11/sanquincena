import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import type { ReactNode } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { Button, Card } from '../../components/ui'
import { formatSpanishDate } from '../../domain/format'
import type { Vehicle, VehicleDocumentKind } from '../../domain/types'
import { VEHICLE_DOCUMENT_KINDS, VEHICLE_DOCUMENT_META } from '../../domain/vehicleDocuments'
import type { PlanStackParamList, StackNavigationProp } from '../../navigation/types'
import { useTheme } from '../../theme/tokens'
import { useVehiclePhotoImageState } from './useVehiclePhotoImage'

export const VEHICLE_DOCUMENT_ICONS: Record<VehicleDocumentKind, IconName> = {
  soat: 'shield',
  tecno: 'wrench',
  tarjeta_propiedad: 'receipt',
  licencia: 'user',
}

function VehicleDocumentRow({
  vehicle,
  kind,
  onAdd,
  onView,
}: {
  vehicle: Vehicle
  kind: VehicleDocumentKind
  onAdd: (kind: VehicleDocumentKind) => void
  onView: (kind: VehicleDocumentKind) => void
}) {
  const { colors, radii, spacing, typography } = useTheme()
  const meta = VEHICLE_DOCUMENT_META[kind]
  const saved = vehicle.documents?.[kind]
  const imageState = useVehiclePhotoImageState(saved?.fileName)

  let metaText: string
  let action: ReactNode = null
  if (saved === undefined) {
    metaText = `${meta.detail} · Sin guardar`
    action = <Button title="Agregar" variant="ghost" size="sm" onPress={() => onAdd(kind)} />
  } else if (imageState.status === 'missing') {
    metaText = 'Guardado en otro teléfono · no disponible aquí'
    action = (
      <Button title="Agregar de nuevo" variant="ghost" size="sm" onPress={() => onAdd(kind)} />
    )
  } else if (imageState.status === 'ready') {
    metaText =
      saved.addedAtISO !== undefined
        ? `Guardado · ${formatSpanishDate(saved.addedAtISO, 'medium')}`
        : 'Guardado'
    action = <Button title="Ver" variant="ghost" size="sm" onPress={() => onView(kind)} />
  } else {
    metaText = 'Guardado'
  }

  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <View
        layout={{
          width: 40,
          height: 40,
          flexShrink: 0,
          alignItems: 'center',
          justifyContent: 'center',
        }}
        style={{ background: colors.primaryContainer, cornerRadius: radii.full }}
      >
        <Icon
          name={VEHICLE_DOCUMENT_ICONS[kind]}
          resizeMode="contain"
          layout={{ width: 20, height: 20 }}
          style={{ tintColor: colors.onPrimaryContainer }}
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
          {meta.label}
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
        >
          {metaText}
        </Text>
      </View>
      {action}
    </View>
  )
}

export function VehicleDocumentsCard({ vehicle }: { vehicle: Vehicle }) {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MiMotoHome'>>()
  const { colors, spacing, typography } = useTheme()

  return (
    <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
      <Text
        color={colors.onSurface}
        fontSize={typography.titleLg.fontSize}
        lineHeight={typography.titleLg.lineHeight}
        fontWeight={typography.titleLg.fontWeight}
      >
        Documentos
      </Text>
      {VEHICLE_DOCUMENT_KINDS.map((kind) => (
        <VehicleDocumentRow
          key={kind}
          vehicle={vehicle}
          kind={kind}
          onAdd={(documentKind) =>
            navigation.navigate('VehicleDocumentCaptureSheet', { kind: documentKind })
          }
          onView={(documentKind) =>
            navigation.navigate('VehicleDocumentViewerSheet', { kind: documentKind })
          }
        />
      ))}
    </Card>
  )
}
