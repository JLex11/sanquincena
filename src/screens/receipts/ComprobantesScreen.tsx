import { useNavigation, useRoute } from 'nitro-ui-navigation'
import {
  createListDataSource,
  List,
  type ListItem,
  type ListRenderers,
  ScrollView,
  ScrollViewContent,
  Text,
  useSafeAreaInsets,
  View,
} from 'nitro-ui-renderer'
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { Icon } from '../../assets/icons'
import { Button, InlineNotice, SheetBackButton, TextField } from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useReceipts } from '../../state/ReceiptStore'
import type { ReceiptItem } from '../../storage/receiptRepository'
import { useTheme } from '../../theme/tokens'
import { ComprobanteRow } from './ComprobanteRow'
import { receiptGroups } from './receiptFeed'
import { receiptLayout } from './receiptLayout'

type ReceiptListTypes = {
  label: { text: string; year: string }
  receipt: { item: ReceiptItem; isLast: boolean }
}

export function ComprobantesScreen() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const route = useRoute<ScreenRouteProp<RootStackParamList, 'Comprobantes'>>()
  const { items, settings, openCount, processingCount, pickImages } = useReceipts()
  const { colors, radii, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
  const layout = useAdaptiveLayout()
  const { adaptive } = layout
  const { splitFeed: supportsColumns } = receiptLayout(layout)
  const [busy, setBusy] = useState(false)
  const notice = route.params?.notice
  const noticeKind = route.params?.noticeKind ?? 'info'
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (notice === undefined || notice === '') return
    if (noticeKind === 'error') {
      setMessage('')
      setError(notice)
    } else {
      setError('')
      setMessage(notice)
    }
    // Consume the route notice once so it does not reappear on back navigation.
    navigation.setParams({ notice: undefined, noticeKind: undefined })
  }, [navigation, notice, noticeKind])

  const [query, setQuery] = useState('')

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

  const openItem = useCallback(
    (item: ReceiptItem) => {
      navigation.navigate('ComprobanteReview', { itemId: item.id })
    },
    [navigation],
  )

  const failedCount = items.filter((item) => item.status === 'failed').length
  const subtitle =
    processingCount > 0
      ? `Procesando ${processingCount} ${processingCount === 1 ? 'comprobante' : 'comprobantes'}…`
      : openCount > 0
        ? `${openCount} ${openCount === 1 ? 'comprobante' : 'comprobantes'} por revisar`
        : failedCount > 0
          ? `${failedCount} ${failedCount === 1 ? 'comprobante con error' : 'comprobantes con error'}`
          : ''
  const listItems = useMemo<ListItem<ReceiptListTypes>[]>(() => {
    const list: ListItem<ReceiptListTypes>[] = []
    for (const { key, title, year, entries } of receiptGroups(items, query)) {
      list.push({ type: 'label', key: `label-${key}`, data: { text: title, year } })
      entries.forEach((item, index) => {
        list.push({
          type: 'receipt',
          key: `receipt-${item.id}`,
          data: { item, isLast: index === entries.length - 1 },
        })
      })
    }
    return list
  }, [items, query])
  const empty = listItems.length === 0

  const [dataSource] = useState(() =>
    createListDataSource<ReceiptListTypes>({
      isContentEqualByType: {
        label: (oldItem, newItem) => oldItem.data.text === newItem.data.text,
        receipt: (oldItem, newItem) =>
          oldItem.data.item === newItem.data.item && oldItem.data.isLast === newItem.data.isLast,
      },
    }),
  )
  useLayoutEffect(() => {
    dataSource.replaceData(listItems, false)
  }, [dataSource, listItems])
  useEffect(() => {
    return () => {
      dataSource.release()
    }
  }, [dataSource])

  const renderers: ListRenderers<ReceiptListTypes> = {
    label: ({ item }) => (
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: spacing.pageMargin,
          paddingVertical: spacing.sm,
        }}
      >
        <Text {...typography.headlineMd} color={colors.onSurface}>
          {item.data.text}
        </Text>
        <Text {...typography.labelMd} color={colors.primary}>
          {item.data.year}
        </Text>
      </View>
    ),
    receipt: ({ item }) => (
      <ComprobanteRow item={item.data.item} isLast={item.data.isLast} onOpen={openItem} />
    ),
  }

  const controls = (
    <View
      layout={{
        paddingTop: insets.top + spacing.sm,
        paddingHorizontal: spacing.pageMargin,
        paddingBottom: spacing.lg,
        gap: spacing.sm,
      }}
    >
      <View
        layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
      >
        <View layout={{ width: supportsColumns ? 44 : 78 }}>
          <SheetBackButton label="Cerrar comprobantes" onPress={() => navigation.goBack()} />
        </View>
        <Text
          {...typography.titleLg}
          color={colors.onSurface}
          textAlign="center"
          layout={{ flex: 1 }}
        >
          Comprobantes
        </Text>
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
          onPress={() => navigation.navigate('PerfilConfig', { tab: 'captura' })}
        />
      </View>

      <TextField
        value={query}
        onChangeText={setQuery}
        placeholder="Buscar comprobantes"
        accessibilityLabel="Buscar comprobantes"
      />
      {subtitle ? (
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          {subtitle}
        </Text>
      ) : null}

      {message !== '' ? (
        <InlineNotice
          message={message}
          tone="success"
          action={{
            label: 'Descartar',
            accessibilityLabel: 'Descartar aviso',
            onPress: () => setMessage(''),
          }}
        />
      ) : null}
      {error !== '' ? (
        <InlineNotice
          message={error}
          tone="error"
          action={{
            label: 'Descartar',
            accessibilityLabel: 'Descartar error',
            onPress: () => setError(''),
          }}
        />
      ) : null}
    </View>
  )
  const results = (
    <View layout={{ flex: 1 }}>
      <View
        isUserInteractionEnabled={false}
        layout={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: radii.xl + spacing.xs,
        }}
        style={{ background: colors.canvas }}
      />
      <View
        layout={{
          flex: 1,
          paddingTop: supportsColumns ? insets.top + spacing.lg : spacing.lg,
          paddingBottom: supportsColumns ? insets.bottom : 0,
          overflow: 'hidden',
        }}
        style={{ background: colors.canvas, cornerRadius: radii.xl + spacing.xs }}
      >
        {empty ? (
          <ScrollView
            layout={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            contentInsetAdjustmentBehavior="never"
          >
            <ScrollViewContent
              layout={{ paddingBottom: spacing.lg, flexGrow: 1, justifyContent: 'center' }}
            >
              <View
                layout={{
                  alignItems: 'center',
                  paddingHorizontal: spacing.xl,
                  gap: spacing.md,
                }}
              >
                <View
                  layout={{
                    width: 48,
                    height: 48,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  style={{ background: colors.primaryContainer, cornerRadius: radii.full }}
                >
                  <Icon
                    name="camera"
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
                    {query.trim() ? 'Sin resultados' : 'Escanea tu primer comprobante'}
                  </Text>
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodyMd.fontSize}
                    fontWeight={typography.bodyMd.fontWeight}
                    lineHeight={typography.bodyMd.lineHeight}
                    textAlign="center"
                  >
                    {query.trim()
                      ? 'Prueba con otro nombre, mes o monto.'
                      : 'Tus comprobantes se guardan en este teléfono.'}
                  </Text>
                </View>
              </View>
            </ScrollViewContent>
          </ScrollView>
        ) : (
          <List
            dataSource={dataSource}
            renderers={renderers}
            showsVerticalScrollIndicator={false}
            estimatedItemSize={80}
            contentPadding={{ bottom: spacing.lg }}
            layout={{ flex: 1 }}
          />
        )}
      </View>
    </View>
  )
  const actions = (
    <View
      layout={{
        flexDirection: 'row',
        gap: spacing.sm,
        paddingHorizontal: spacing.pageMargin,
        paddingTop: spacing.sm,
        paddingBottom: Math.max(insets.bottom, spacing.md),
      }}
      style={{ background: colors.surface }}
    >
      <Button
        leftIcon={
          <Icon
            name="camera"
            layout={{ width: 20, height: 20 }}
            style={{ tintColor: colors.onPrimary }}
          />
        }
        title={supportsColumns ? 'Escanear' : 'Escanear comprobante'}
        variant="primary"
        layout={{ flex: 1 }}
        disabled={busy}
        onPress={() => navigation.navigate('EscanearComprobante')}
      />
      <Button
        accessibilityLabel={busy ? 'Abriendo…' : 'Subir desde galería'}
        leftIcon={
          <Icon
            name="image"
            layout={{ width: 22, height: 22 }}
            style={{ tintColor: colors.primary }}
          />
        }
        variant="tonal"
        disabled={busy}
        onPress={() => void addFromGallery()}
      />
    </View>
  )
  return (
    <View
      layout={{
        flex: 1,
        ...(adaptive ? { paddingLeft: insets.left, paddingRight: insets.right } : {}),
        flexDirection: supportsColumns ? 'row' : 'column',
      }}
      style={{ background: colors.primaryContainer }}
    >
      {supportsColumns ? (
        <ScrollView
          layout={{ width: '40%', minWidth: 280, maxWidth: 440 }}
          contentInsetAdjustmentBehavior="never"
        >
          <ScrollViewContent layout={{ flexGrow: 1, justifyContent: 'space-between' }}>
            {controls}
            {actions}
          </ScrollViewContent>
        </ScrollView>
      ) : (
        controls
      )}
      {results}
      {supportsColumns ? null : actions}
    </View>
  )
}
