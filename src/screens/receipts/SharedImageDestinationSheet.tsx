import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Image, Text, View } from 'nitro-ui-renderer'
import { useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { Button, EnteringView, InlineNotice, SheetFormLayout } from '../../components/ui'
import type { VehicleDocumentKind } from '../../domain/types'
import { VEHICLE_DOCUMENT_KINDS, VEHICLE_DOCUMENT_META } from '../../domain/vehicleDocuments'
import { hapticNotification } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useActiveVehicle, useFinancialActions, useTodayISO } from '../../state/financialSelectors'
import { useReceipts } from '../../state/ReceiptStore'
import {
  adoptVehicleDocumentFromReceiptPage,
  deleteVehicleDocumentFile,
} from '../../state/vehicleDocumentFiles'
import { useTheme } from '../../theme/tokens'
import { VEHICLE_DOCUMENT_ICONS } from '../vehicle/VehicleDocumentsCard'
import { useReceiptImage } from './useReceiptImage'

/**
 * Destination chooser for a single freshly shared image. The receipt item is
 * held (OCR paused) until the user picks: a receipt goes to the regular
 * review flow; a vehicle document is adopted into the PocketQr store and
 * filed under its kind without OCR. Closing without choosing falls back to
 * the receipt flow, so a shared image is never lost.
 */
// NitroUI ignores nested navigation while a modal sheet is closing; give the
// dismiss a beat before switching tabs (same pattern as the assistant).
const DEEP_LINK_DELAY_MS = 350

type Step = 'choose' | 'document'

export function SharedImageDestinationSheet() {
  const navigation =
    useNavigation<StackNavigationProp<RootStackParamList, 'SharedImageDestinationSheet'>>()
  const route = useRoute<ScreenRouteProp<RootStackParamList, 'SharedImageDestinationSheet'>>()
  const { itemId, preselectedDocument } = route.params
  const { items, releaseSharedDestination, ignore } = useReceipts()
  const vehicle = useActiveVehicle()
  const { setVehicleDocument } = useFinancialActions()
  const todayISO = useTodayISO()
  const { colors, radii, spacing, typography } = useTheme()
  const [step, setStep] = useState<Step>(preselectedDocument === true ? 'document' : 'choose')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const busyRef = useRef(false)
  const resolvedRef = useRef(false)

  const item = items.find((entry) => entry.id === itemId)
  const preview = useReceiptImage(item?.thumbnailFileNames[0])

  const goToReceipt = () => {
    if (resolvedRef.current) return
    resolvedRef.current = true
    releaseSharedDestination(itemId)
    navigation.replace('ComprobanteReview', { itemId })
  }

  const handleClose = () => {
    // A save in flight owns the outcome; a plain dismiss means "receipt".
    if (busyRef.current) return
    goToReceipt()
  }

  const fail = (message: string) => {
    hapticNotification('error')
    setError(message)
  }

  const saveAsDocument = async (kind: VehicleDocumentKind) => {
    if (busyRef.current || vehicle === undefined || item === undefined) return
    const pageFileName = item.pageFileNames[0]
    if (pageFileName === undefined) {
      fail('Esta imagen no está disponible.')
      return
    }
    busyRef.current = true
    setBusy(true)
    setError(null)
    try {
      const adopted = await adoptVehicleDocumentFromReceiptPage(pageFileName)
      if (adopted === null) {
        fail('No se pudo guardar la imagen como documento.')
        return
      }
      const result = setVehicleDocument(vehicle.id, kind, {
        fileName: adopted,
        addedAtISO: todayISO,
      })
      if (!result.ok) {
        void deleteVehicleDocumentFile(adopted)
        fail(result.error ?? 'No se pudo guardar el documento.')
        return
      }
      resolvedRef.current = true
      hapticNotification('success')
      // The adopted copy is filed; drop the held receipt and its files.
      ignore(itemId)
      navigation.goBack()
      setTimeout(() => {
        const navigateNested = navigation.navigate as unknown as (
          name: string,
          params: unknown,
        ) => void
        navigateNested('MainTabs', {
          screen: 'PlanTab',
          params: { screen: 'MiMotoHome' },
        })
      }, DEEP_LINK_DELAY_MS)
    } catch {
      fail('No se pudo guardar la imagen como documento. Inténtalo de nuevo.')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  if (item === undefined) {
    return (
      <SheetFormLayout
        title="Imagen compartida"
        onClose={handleClose}
        footer={
          <Button
            title="Volver"
            variant="primary"
            fullWidth
            onPress={() => {
              resolvedRef.current = true
              navigation.goBack()
            }}
          />
        }
      >
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
        >
          Esta imagen ya no está pendiente.
        </Text>
      </SheetFormLayout>
    )
  }

  const iconTint = { tintColor: colors.onSurface }

  return (
    <SheetFormLayout
      title={step === 'choose' ? 'Imagen compartida' : 'Documento de la moto'}
      subtitle={
        step === 'choose'
          ? '¿Qué quieres hacer con esta foto?'
          : 'Se guarda tal cual, sin pasar por el OCR.'
      }
      onClose={handleClose}
      footer={
        step === 'document' ? (
          <Button
            title="Es un comprobante"
            variant="ghost"
            fullWidth
            disabled={busy}
            onPress={goToReceipt}
          />
        ) : undefined
      }
    >
      <View layout={{ gap: spacing.md }}>
        <View
          layout={{
            width: '100%',
            height: 200,
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
          style={{ background: colors.surfaceContainerLow, cornerRadius: radii.lg }}
        >
          {preview !== undefined ? (
            <Image image={preview} resizeMode="contain" layout={{ width: '100%', height: 200 }} />
          ) : (
            <Icon
              name="image"
              resizeMode="contain"
              layout={{ width: 44, height: 44 }}
              style={{ tintColor: colors.onSurfaceVariant }}
            />
          )}
        </View>

        <EnteringView key={step} layout={{ gap: spacing.sm }}>
          {step === 'choose' ? (
            <View layout={{ gap: spacing.sm }}>
              <Button
                title="Es un comprobante"
                variant="secondary"
                fullWidth
                leftIcon={
                  <Icon
                    name="receipt"
                    resizeMode="contain"
                    layout={{ width: 18, height: 18 }}
                    style={iconTint}
                  />
                }
                onPress={goToReceipt}
              />
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                Se escanea y queda en tu lista de comprobantes, como siempre.
              </Text>
              {vehicle !== undefined ? (
                <>
                  <Button
                    title="Documento de la moto"
                    variant="secondary"
                    fullWidth
                    leftIcon={
                      <Icon
                        name="moto"
                        resizeMode="contain"
                        layout={{ width: 18, height: 18 }}
                        style={iconTint}
                      />
                    }
                    onPress={() => setStep('document')}
                  />
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                  >
                    SOAT, revisión técnico-mecánica, tarjeta de propiedad o licencia, sin OCR.
                  </Text>
                </>
              ) : (
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                >
                  Registra tu moto para guardar documentos aquí.
                </Text>
              )}
            </View>
          ) : vehicle === undefined ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodyMd.fontSize}
              lineHeight={typography.bodyMd.lineHeight}
            >
              Registra tu moto para guardar documentos aquí.
            </Text>
          ) : (
            <View layout={{ gap: spacing.sm }}>
              {VEHICLE_DOCUMENT_KINDS.map((kind) => (
                <Button
                  key={kind}
                  title={VEHICLE_DOCUMENT_META[kind].label}
                  variant="secondary"
                  fullWidth
                  disabled={busy}
                  leftIcon={
                    <Icon
                      name={VEHICLE_DOCUMENT_ICONS[kind]}
                      resizeMode="contain"
                      layout={{ width: 18, height: 18 }}
                      style={iconTint}
                    />
                  }
                  onPress={() => void saveAsDocument(kind)}
                />
              ))}
            </View>
          )}
        </EnteringView>

        {error !== null ? (
          <EnteringView key={`error-${error}`}>
            <InlineNotice message={error} tone="error" />
          </EnteringView>
        ) : null}
      </View>
    </SheetFormLayout>
  )
}
