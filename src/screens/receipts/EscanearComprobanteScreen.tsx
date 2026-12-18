import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { Button, EnteringView } from '../../components/ui'
import { AdaptiveContent, useAdaptiveLayout } from '../../components/ui/Adaptive'
import { hapticNotification } from '../../native/haptics'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { useReceipts } from '../../state/ReceiptStore'
import { useTheme } from '../../theme/tokens'

export interface EscanearComprobanteScreenProps {
  navigation: StackNavigationProp<RootStackParamList, 'EscanearComprobante'>
}

type Phase = 'opening' | 'fallback' | 'duplicate'

export function EscanearComprobanteScreen({ navigation }: EscanearComprobanteScreenProps) {
  const { supportsCamera, scanDocument, pickImages } = useReceipts()
  const { colors, radii, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
  const { adaptive } = useAdaptiveLayout()
  const [phase, setPhase] = useState<Phase>(supportsCamera ? 'opening' : 'fallback')
  const [message, setMessage] = useState('')
  const startedRef = useRef(false)

  const openReview = useCallback(
    (itemId: string) => {
      navigation.replace('ComprobanteReview', { itemId })
    },
    [navigation],
  )

  const runScanner = useCallback(async () => {
    setMessage('')
    setPhase('opening')
    try {
      const summary = await scanDocument(10)
      if (summary.added.length > 0) {
        const first = summary.added[0]
        if (first !== undefined) openReview(first)
        return
      }
      if (summary.duplicates > 0) {
        hapticNotification('warning')
        setPhase('duplicate')
        return
      }
      navigation.goBack()
    } catch {
      setPhase('fallback')
      setMessage('No se pudo abrir el escáner. Puedes subir una captura.')
    }
  }, [navigation, openReview, scanDocument])

  useEffect(() => {
    if (startedRef.current) return
    startedRef.current = true
    if (!supportsCamera) return
    void runScanner()
  }, [runScanner, supportsCamera])

  const addFromGallery = async () => {
    setMessage('')
    try {
      const summary = await pickImages(10)
      if (summary.added.length === 1) {
        const first = summary.added[0]
        if (first !== undefined) openReview(first)
        return
      }
      if (summary.added.length > 1) {
        navigation.replace('Comprobantes')
        return
      }
      if (summary.duplicates > 0) {
        hapticNotification('warning')
        setPhase('duplicate')
        return
      }
      setMessage('No se agregó ninguna captura.')
    } catch {
      setMessage('No se pudieron abrir las imágenes. Intenta de nuevo.')
    }
  }

  const fallbackTitle =
    phase === 'duplicate' ? 'Ese comprobante ya estaba en la lista' : 'La cámara no está disponible'
  const fallbackDescription =
    phase === 'duplicate'
      ? 'Puedes volver a Comprobantes o subir otra captura.'
      : message !== ''
        ? message
        : 'Puedes elegir una imagen de tu galería.'

  const content = (
    <>
      <View
        layout={{
          paddingTop: insets.top + spacing.xl,
          paddingHorizontal: spacing.pageMargin,
        }}
      >
        <Button
          variant="icon"
          accessibilityLabel="Cerrar escáner"
          leftIcon={
            <Icon
              name="close"
              resizeMode="contain"
              layout={{ width: 18, height: 18 }}
              style={{ tintColor: colors.onSurface }}
            />
          }
          onPress={() => navigation.goBack()}
        />
      </View>

      {phase === 'opening' ? (
        <EnteringView
          key="opening"
          layout={{
            ...(adaptive ? { flexGrow: 1 } : { flex: 1 }),
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: spacing.xl,
            gap: spacing.md,
          }}
        >
          <View
            layout={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
            style={{ background: colors.primaryContainer, cornerRadius: radii.full }}
          >
            <Icon
              name="camera"
              resizeMode="contain"
              layout={{ width: 22, height: 22 }}
              style={{ tintColor: colors.primary }}
            />
          </View>
          <Text
            color={colors.onSurface}
            fontSize={typography.headlineMd.fontSize}
            lineHeight={typography.headlineMd.lineHeight}
            fontWeight={typography.headlineMd.fontWeight}
            textAlign="center"
          >
            Abriendo cámara…
          </Text>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodyMd.fontSize}
            fontWeight={typography.bodyMd.fontWeight}
            lineHeight={typography.bodyMd.lineHeight}
            textAlign="center"
          >
            Apunta al comprobante. Puedes tomar hasta 10 fotos.
          </Text>
        </EnteringView>
      ) : (
        <EnteringView
          key={phase}
          layout={{
            ...(adaptive ? { flexGrow: 1 } : { flex: 1 }),
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: spacing.xl,
            gap: spacing.md,
          }}
        >
          <View
            layout={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
            style={{
              background: phase === 'duplicate' ? colors.warningContainer : colors.primaryContainer,
              cornerRadius: radii.full,
            }}
          >
            <Icon
              name={phase === 'duplicate' ? 'alert' : 'camera'}
              resizeMode="contain"
              layout={{ width: 22, height: 22 }}
              style={{
                tintColor: phase === 'duplicate' ? colors.onWarningContainer : colors.primary,
              }}
            />
          </View>
          <View layout={{ alignItems: 'center', gap: spacing.xs }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.headlineMd.fontSize}
              lineHeight={typography.headlineMd.lineHeight}
              fontWeight={typography.headlineMd.fontWeight}
              textAlign="center"
            >
              {fallbackTitle}
            </Text>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodyMd.fontSize}
              fontWeight={typography.bodyMd.fontWeight}
              lineHeight={typography.bodyMd.lineHeight}
              textAlign="center"
            >
              {fallbackDescription}
            </Text>
          </View>
          <View layout={{ width: '100%', gap: spacing.sm, marginTop: spacing.xs }}>
            <Button
              title={phase === 'duplicate' ? 'Subir otra' : 'Subir captura'}
              variant="primary"
              fullWidth
              onPress={() => void addFromGallery()}
            />
            {phase === 'fallback' && supportsCamera ? (
              <Button
                title="Reintentar"
                variant="secondary"
                fullWidth
                onPress={() => void runScanner()}
              />
            ) : null}
            <Button
              title="Volver"
              variant="secondary"
              fullWidth
              onPress={() => navigation.goBack()}
            />
          </View>
        </EnteringView>
      )}
    </>
  )
  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      {adaptive ? (
        <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
          <ScrollViewContent
            layout={{
              flexGrow: 1,
              paddingLeft: insets.left,
              paddingRight: insets.right,
              paddingBottom: insets.bottom + spacing.md,
            }}
          >
            <AdaptiveContent maxWidth={560}>{content}</AdaptiveContent>
          </ScrollViewContent>
        </ScrollView>
      ) : (
        content
      )}
    </View>
  )
}
