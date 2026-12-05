import { Image, Text, View } from 'nitro-ui-renderer'
import { icons } from '../../assets/icons'
import { EmptyStateCard, SheetFormLayout } from '../../components/ui'
import { isOpenInboxItem } from '../../domain/inbox/inboxItem'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { useFinancialStore } from '../../state/FinancialStore'
import { useInbox } from '../../state/InboxStore'
import { useTheme } from '../../theme/tokens'
import { BandejaItemCard } from './BandejaItemCard'

export interface BandejaSheetProps {
  navigation: StackNavigationProp<RootStackParamList, 'BandejaSheet'>
}

export function BandejaSheet({ navigation }: BandejaSheetProps) {
  const { items, settings, pendingCount, confirm, ignore, undo } = useInbox()
  const { state } = useFinancialStore()
  const { colors, spacing, typography } = useTheme()

  const openItems = items.filter(isOpenInboxItem)
  const registeredItems = items.filter((item) => item.status === 'registered').slice(0, 5)

  const subtitle =
    pendingCount > 0
      ? `${pendingCount} ${pendingCount === 1 ? 'mensaje por revisar' : 'mensajes por revisar'}. Confirma o ignora cada uno.`
      : 'Movimientos detectados en las notificaciones de tus bancos.'

  return (
    <SheetFormLayout title="Bandeja" subtitle={subtitle} onClose={() => navigation.goBack()}>
      {openItems.length === 0 && registeredItems.length === 0 ? (
        <EmptyStateCard
          title="Bandeja vacía"
          description={
            settings.captureEnabled
              ? 'Cuando tu banco envíe una notificación de compra o ingreso, aparecerá aquí para registrarla.'
              : 'Activa la detección de transacciones en Perfil para capturar las notificaciones de tus bancos.'
          }
          icon={
            <Image
              image={icons.movements}
              layout={{ width: 22, height: 22 }}
              style={{ tintColor: colors.primary }}
            />
          }
        />
      ) : null}

      {openItems.length > 0 ? (
        <View layout={{ gap: spacing.md }}>
          {openItems.map((item) => (
            <BandejaItemCard
              key={item.id}
              item={item}
              anchorDateISO={state.anchorDateISO}
              onConfirm={(itemId, affectsCash, allowDuplicate) =>
                confirm(itemId, { affectsCash, allowDuplicate })
              }
              onIgnore={ignore}
              onUndo={undo}
            />
          ))}
        </View>
      ) : null}

      {registeredItems.length > 0 ? (
        <View layout={{ gap: spacing.md }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.headlineMd.fontSize}
            lineHeight={typography.headlineMd.lineHeight}
            fontWeight={typography.headlineMd.fontWeight}
            numberOfLines={1}
          >
            Registrados recientemente
          </Text>
          {registeredItems.map((item) => (
            <BandejaItemCard
              key={item.id}
              item={item}
              anchorDateISO={state.anchorDateISO}
              onConfirm={(itemId, affectsCash, allowDuplicate) =>
                confirm(itemId, { affectsCash, allowDuplicate })
              }
              onIgnore={ignore}
              onUndo={undo}
            />
          ))}
        </View>
      ) : null}
    </SheetFormLayout>
  )
}
