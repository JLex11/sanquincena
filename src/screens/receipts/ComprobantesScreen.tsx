import { useNavigation, useRoute } from 'nitro-ui-navigation'
import {
  Image,
  ScrollView,
  ScrollViewContent,
  Text,
  useSafeAreaInsets,
  View,
} from 'nitro-ui-renderer'
import { useEffect, useState } from 'react'
import { icons } from '../../assets/icons'
import { Button, EnteringView } from '../../components/ui'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useReceipts } from '../../state/ReceiptStore'
import type { ReceiptItem } from '../../storage/receiptRepository'
import { useTheme } from '../../theme/tokens'
import { ComprobanteRow } from './ComprobanteRow'

export function ComprobantesScreen() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const route = useRoute<ScreenRouteProp<RootStackParamList, 'Comprobantes'>>()
  const { items, settings, openCount, processingCount, pickImages } = useReceipts()
  const { colors, radii, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
  const [busy, setBusy] = useState(false)
  const notice = route.params?.notice
  const noticeKind = route.params?.noticeKind ?? 'info'
  const [message, setMessage] = useState(() => (noticeKind === 'info' ? (notice ?? '') : ''))
  const [error, setError] = useState(() => (noticeKind === 'error' ? (notice ?? '') : ''))

  useEffect(() => {
    if (notice === undefined || notice === '') return
    if (noticeKind === 'error') {
      setMessage('')
      setError(notice)
      return
    }
    setError('')
    setMessage(notice)
  }, [notice, noticeKind])

  const openItems = items.filter(
    (item) => item.status !== 'ignored' && item.status !== 'registered',
  )
  const failedCount = items.filter((item) => item.status === 'failed').length
  const registeredItems = items.filter((item) => item.status === 'registered').slice(0, 10)

  const addFromGallery = async () => {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const summary = await pickImages(10)
      if (summary.duplicates > 0) {
        setMessage(
          summary.added.length > 0
            ? `${summary.added.length} agregadas. ${summary.duplicates} ya estaban en la lista.`
            : 'Esas capturas ya estaban en la lista.',
        )
      }
    } catch {
      setError('No se pudieron abrir las imágenes. Intenta de nuevo.')
    } finally {
      setBusy(false)
    }
  }

  const openItem = (item: ReceiptItem) => {
    navigation.navigate('ComprobanteReview', { itemId: item.id })
  }

  const subtitle =
    processingCount > 0
      ? `Procesando ${processingCount} ${processingCount === 1 ? 'comprobante' : 'comprobantes'}…`
      : openCount > 0
        ? `${openCount} ${openCount === 1 ? 'comprobante' : 'comprobantes'} por revisar`
        : failedCount > 0
          ? `${failedCount} ${failedCount === 1 ? 'comprobante con error' : 'comprobantes con error'}`
          : 'Escanea una tirilla o sube una captura.'

  const empty = openItems.length === 0 && registeredItems.length === 0

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      <View
        layout={{
          paddingTop: insets.top + spacing.xl,
          paddingHorizontal: spacing.pageMargin,
          paddingBottom: spacing.sm,
          gap: spacing.xs,
        }}
      >
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.sm,
          }}
        >
          <Button
            variant="icon"
            accessibilityLabel="Cerrar comprobantes"
            leftIcon={
              <Image
                image={icons.close}
                resizeMode="contain"
                layout={{ width: 18, height: 18 }}
                style={{ tintColor: colors.onSurface }}
              />
            }
            onPress={() => navigation.goBack()}
          />
          <Button
            title={settings.autoRegister ? 'Auto' : 'Manual'}
            variant="subtle"
            size="sm"
            accessibilityLabel={
              settings.autoRegister
                ? 'Registro automático activo. Abrir ajustes'
                : 'Registro automático desactivado. Abrir ajustes'
            }
            leftIcon={
              <View
                layout={{ width: 6, height: 6 }}
                style={{
                  background: settings.autoRegister ? colors.primary : colors.onSurfaceVariant,
                  cornerRadius: radii.full,
                }}
              />
            }
            onPress={() => navigation.navigate('PerfilConfig')}
          />
        </View>

        <Text
          color={colors.onSurface}
          fontSize={typography.headlineLg.fontSize}
          lineHeight={typography.headlineLg.lineHeight}
          fontWeight={typography.headlineLg.fontWeight}
          numberOfLines={1}
        >
          Comprobantes
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          fontWeight={typography.bodySm.fontWeight}
          lineHeight={typography.bodySm.lineHeight}
          numberOfLines={2}
        >
          {subtitle}
        </Text>

        {message !== '' ? (
          <Text
            color={colors.primary}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
          >
            {message}
          </Text>
        ) : null}
        {error !== '' ? (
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

      <ScrollView
        layout={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
      >
        <ScrollViewContent
          layout={{
            paddingBottom: spacing.lg,
            ...(empty ? ({ flexGrow: 1, justifyContent: 'center' } as const) : {}),
          }}
        >
          {empty ? (
            <View
              layout={{
                alignItems: 'center',
                paddingHorizontal: spacing.xl,
                gap: spacing.md,
              }}
            >
              <View
                layout={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
                style={{ background: colors.primaryContainer, cornerRadius: radii.full }}
              >
                <Image
                  image={icons.camera}
                  resizeMode="contain"
                  layout={{ width: 22, height: 22 }}
                  style={{ tintColor: colors.primary }}
                />
              </View>
              <View layout={{ alignItems: 'center', gap: spacing.xs }}>
                <Text
                  color={colors.onSurface}
                  fontSize={typography.titleLg.fontSize}
                  lineHeight={typography.titleLg.lineHeight}
                  fontWeight={typography.titleLg.fontWeight}
                  textAlign="center"
                >
                  Escanea tu primer comprobante
                </Text>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodyMd.fontSize}
                  fontWeight={typography.bodyMd.fontWeight}
                  lineHeight={typography.bodyMd.lineHeight}
                  textAlign="center"
                >
                  Detectamos el total, la fecha y el comercio por ti. Nada sale de tu teléfono.
                </Text>
              </View>
            </View>
          ) : null}

          {openItems.length > 0 ? (
            <View>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight={typography.labelMd.fontWeight}
                layout={{
                  paddingHorizontal: spacing.pageMargin,
                  paddingTop: spacing.lg,
                  paddingBottom: spacing.xs,
                }}
              >
                Pendientes
              </Text>
              {openItems.map((item, index) => (
                <EnteringView key={item.id}>
                  <ComprobanteRow
                    item={item}
                    isLast={index === openItems.length - 1}
                    onOpen={openItem}
                  />
                </EnteringView>
              ))}
            </View>
          ) : null}

          {registeredItems.length > 0 ? (
            <View>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight={typography.labelMd.fontWeight}
                layout={{
                  paddingHorizontal: spacing.pageMargin,
                  paddingTop: spacing.lg,
                  paddingBottom: spacing.xs,
                }}
              >
                Recientes
              </Text>
              {registeredItems.map((item, index) => (
                <EnteringView key={item.id}>
                  <ComprobanteRow
                    item={item}
                    isLast={index === registeredItems.length - 1}
                    onOpen={openItem}
                  />
                </EnteringView>
              ))}
            </View>
          ) : null}
        </ScrollViewContent>
      </ScrollView>

      <View
        layout={{
          flexDirection: 'row',
          gap: spacing.sm,
          paddingHorizontal: spacing.pageMargin,
          paddingTop: spacing.sm,
          paddingBottom: Math.max(insets.bottom, spacing.md),
        }}
        style={{ background: colors.background }}
      >
        <View
          layout={{
            position: 'absolute',
            top: 0,
            left: spacing.pageMargin,
            right: spacing.pageMargin,
            height: 1,
          }}
          style={{ background: colors.outlineVariant }}
        />
        <Button
          title="Escanear"
          variant="primary"
          layout={{ flex: 1 }}
          disabled={busy}
          onPress={() => navigation.navigate('EscanearComprobante')}
        />
        <Button
          title={busy ? 'Abriendo…' : 'Subir'}
          variant="secondary"
          layout={{ flex: 1 }}
          disabled={busy}
          onPress={() => void addFromGallery()}
        />
      </View>
    </View>
  )
}
