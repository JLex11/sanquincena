import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Image, Text, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { Button, SheetFormLayout } from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import type { VehicleDocumentKind } from '../../domain/types'
import { VEHICLE_DOCUMENT_META } from '../../domain/vehicleDocuments'
import { hapticNotification } from '../../native/haptics'
import type {
  PlanStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useActiveVehicle, useFinancialActions } from '../../state/financialSelectors'
import { deleteVehicleDocumentFile } from '../../state/vehicleDocumentFiles'
import { useTheme } from '../../theme/tokens'
import { useVehiclePhotoImageState } from './useVehiclePhotoImage'

const DOCUMENT_ICONS: Record<VehicleDocumentKind, IconName> = {
  soat: 'shield',
  tecno: 'wrench',
  tarjeta_propiedad: 'receipt',
  licencia: 'user',
}

export function VehicleDocumentViewerSheet() {
  const navigation =
    useNavigation<StackNavigationProp<PlanStackParamList, 'VehicleDocumentViewerSheet'>>()
  const route = useRoute<ScreenRouteProp<PlanStackParamList, 'VehicleDocumentViewerSheet'>>()
  const vehicle = useActiveVehicle()
  const { adaptive, usableHeight } = useAdaptiveLayout()
  const previewHeight = adaptive ? Math.max(180, Math.min(680, usableHeight - 180)) : 420
  const { setVehicleDocument } = useFinancialActions()
  const { colors, radii, spacing, typography } = useTheme()
  const [confirmDelete, setConfirmDelete] = useState(false)

  const kind = route.params.kind
  const meta = VEHICLE_DOCUMENT_META[kind]
  const saved = vehicle?.documents?.[kind]
  const imageState = useVehiclePhotoImageState(saved?.fileName)

  if (vehicle === undefined || saved === undefined) {
    return (
      <SheetFormLayout
        title={meta.label}
        onClose={() => navigation.goBack()}
        footer={
          vehicle !== undefined ? (
            <Button
              title="Agregar documento"
              variant="primary"
              fullWidth
              onPress={() => navigation.navigate('VehicleDocumentCaptureSheet', { kind })}
            />
          ) : undefined
        }
      >
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
        >
          Todavía no guardas este documento.
        </Text>
      </SheetFormLayout>
    )
  }

  const handleDelete = () => {
    setVehicleDocument(vehicle.id, kind, null)
    void deleteVehicleDocumentFile(saved.fileName)
    hapticNotification('success')
    setConfirmDelete(false)
    navigation.goBack()
  }

  return (
    <SheetFormLayout
      wide
      title={meta.label}
      onClose={() => navigation.goBack()}
      footer={
        confirmDelete ? (
          <View layout={{ gap: spacing.sm }}>
            <Text {...typography.titleMd} color={colors.error}>
              {`¿Borrar ${meta.label}?`}
            </Text>
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              Se eliminará la copia guardada de este teléfono. Podrás agregar otra cuando quieras.
            </Text>
            <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
              <Button
                title="Cancelar"
                variant="secondary"
                layout={{ flex: 1 }}
                onPress={() => setConfirmDelete(false)}
              />
              <Button
                title="Confirmar"
                variant="destructive"
                layout={{ flex: 1 }}
                onPress={handleDelete}
              />
            </View>
          </View>
        ) : (
          <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
            <Button
              title="Reemplazar"
              variant="secondary"
              layout={{ flex: 1 }}
              onPress={() => navigation.navigate('VehicleDocumentCaptureSheet', { kind })}
            />
            <Button
              title="Borrar"
              variant="destructiveGhost"
              layout={{ flex: 1 }}
              onPress={() => {
                hapticNotification('warning')
                setConfirmDelete(true)
              }}
            />
          </View>
        )
      }
    >
      {imageState.status === 'ready' ? (
        <Image
          image={imageState.image}
          resizeMode="contain"
          layout={{ width: '100%', height: previewHeight }}
        />
      ) : imageState.status === 'missing' ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
        >
          Este archivo se guardó en otro teléfono y no está en este. Agrega una copia nueva o
          quítalo de aquí.
        </Text>
      ) : (
        <View
          layout={{
            width: '100%',
            height: previewHeight,
            alignItems: 'center',
            justifyContent: 'center',
          }}
          style={{ background: colors.surfaceContainerLow, cornerRadius: radii.lg }}
        >
          <Icon
            name={DOCUMENT_ICONS[kind]}
            resizeMode="contain"
            layout={{ width: 44, height: 44 }}
            style={{ tintColor: colors.onSurfaceVariant }}
          />
        </View>
      )}
    </SheetFormLayout>
  )
}
