import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { Button, SheetFormLayout } from '../../components/ui'
import { VEHICLE_DOCUMENT_META } from '../../domain/vehicleDocuments'
import { hapticNotification } from '../../native/haptics'
import type {
  PlanStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useActiveVehicle, useFinancialActions, useTodayISO } from '../../state/financialSelectors'
import {
  captureVehicleDocumentFile,
  deleteVehicleDocumentFile,
  supportsVehicleDocumentScanner,
  type VehicleDocumentCaptureSource,
} from '../../state/vehicleDocumentFiles'
import { useTheme } from '../../theme/tokens'

export function VehicleDocumentCaptureSheet() {
  const navigation =
    useNavigation<StackNavigationProp<PlanStackParamList, 'VehicleDocumentCaptureSheet'>>()
  const route = useRoute<ScreenRouteProp<PlanStackParamList, 'VehicleDocumentCaptureSheet'>>()
  const vehicle = useActiveVehicle()
  const { setVehicleDocument } = useFinancialActions()
  const todayISO = useTodayISO()
  const { colors, spacing, typography } = useTheme()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const capturingRef = useRef(false)
  const showScanner = supportsVehicleDocumentScanner()

  const kind = route.params.kind
  const meta = VEHICLE_DOCUMENT_META[kind]

  if (vehicle === undefined) {
    return (
      <SheetFormLayout
        title={meta.label}
        onClose={() => navigation.goBack()}
        footer={<Button title="Volver" variant="primary" onPress={() => navigation.goBack()} />}
      >
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
        >
          Primero registra tu moto o carro para agregar sus documentos.
        </Text>
      </SheetFormLayout>
    )
  }

  const capture = async (source: VehicleDocumentCaptureSource) => {
    if (capturingRef.current) return
    capturingRef.current = true
    setBusy(true)
    setError(null)
    try {
      const fileName = await captureVehicleDocumentFile(source)
      if (fileName === null) return
      const prevFileName = vehicle.documents?.[kind]?.fileName
      const result = setVehicleDocument(vehicle.id, kind, { fileName, addedAtISO: todayISO })
      if (!result.ok) {
        void deleteVehicleDocumentFile(fileName)
        setError(result.error ?? 'No se pudo guardar el documento. Inténtalo de nuevo.')
        return
      }
      if (prevFileName !== undefined && prevFileName !== '' && prevFileName !== fileName) {
        void deleteVehicleDocumentFile(prevFileName)
      }
      hapticNotification('success')
      navigation.goBack()
    } catch {
      setError('No se pudo obtener el documento. Inténtalo de nuevo.')
    } finally {
      capturingRef.current = false
      setBusy(false)
    }
  }

  return (
    <SheetFormLayout
      title={meta.label}
      subtitle={`${vehicle.alias} · ${meta.detail}`}
      onClose={() => navigation.goBack()}
    >
      <View layout={{ gap: spacing.sm }}>
        <Button
          title="Elegir de la galería"
          variant="secondary"
          fullWidth
          disabled={busy}
          leftIcon={
            <Icon
              name="image"
              resizeMode="contain"
              layout={{ width: 18, height: 18 }}
              style={{ tintColor: colors.onSurface }}
            />
          }
          onPress={() => void capture('gallery')}
        />
        {showScanner ? (
          <Button
            title="Escanear documento"
            variant="secondary"
            fullWidth
            disabled={busy}
            leftIcon={
              <Icon
                name="receipt"
                resizeMode="contain"
                layout={{ width: 18, height: 18 }}
                style={{ tintColor: colors.onSurface }}
              />
            }
            onPress={() => void capture('scanner')}
          />
        ) : null}
        <Button
          title="Tomar foto"
          variant="secondary"
          fullWidth
          disabled={busy}
          leftIcon={
            <Icon
              name="camera"
              resizeMode="contain"
              layout={{ width: 18, height: 18 }}
              style={{ tintColor: colors.onSurface }}
            />
          }
          onPress={() => void capture('camera')}
        />
        {error !== null ? (
          <Text
            color={colors.error}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
          >
            {error}
          </Text>
        ) : null}
      </View>
    </SheetFormLayout>
  )
}
