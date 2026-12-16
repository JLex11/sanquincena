import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useCallback, useState } from 'react'
import { Icon } from '../../assets/icons'
import { Button, InlineNotice, ProgressBar, SheetFormLayout } from '../../components/ui'
import { formatCOP } from '../../domain/format'
import { getPocket } from '../../domain/pockets'
import {
  activeReceivableCollections,
  hasSplitCollection,
  normalizeDebtorKey,
  receivableCollectedAmount,
  receivableProgressFraction,
  receivableRemainingAmount,
} from '../../domain/receivable'
import { hapticNotification, hapticSelection } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialActions, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { useSheetBack } from '../useSheetDraft'
import { clearReceivableNoticeForDebtor } from './receivableNotice'
import { receivableMediumDate, receivablePercentLabel } from './receivablePresentation'

interface AccountFieldProps {
  label: string
  value: string
  valueColor?: string
  bold?: boolean
}

function AccountField({ label, value, valueColor, bold = false }: AccountFieldProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 30 }}>
      <Text {...typography.bodyMd} color={colors.onSurfaceVariant} layout={{ flex: 1 }}>
        {label}
      </Text>
      <Text
        {...typography.bodyMd}
        color={valueColor ?? colors.onSurface}
        font={bold ? fonts.tabularBold : fonts.tabularRegular}
      >
        {value}
      </Text>
    </View>
  )
}

interface CollectionEntryView {
  id: string
  amount: number
  meta: string
  legacy: boolean
}

export function PorCobrarCuentaSheet() {
  const navigation =
    useNavigation<StackNavigationProp<RootStackParamList, 'PorCobrarCuentaSheet'>>()
  const root = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { params } = useRoute<ScreenRouteProp<RootStackParamList, 'PorCobrarCuentaSheet'>>()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const { markReceivableCollected, reverseReceivableCollection } = useFinancialActions()
  const { colors, fonts, spacing, typography } = useTheme()
  const [actionError, setActionError] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const cancel = useCallback(() => setConfirmId(null), [])
  const onConfirmBack = confirmId ? cancel : undefined
  const close = useSheetBack(navigation, onConfirmBack, onConfirmBack)
  const receivable = state.receivables.find((item) => item.id === params.receivableId)

  if (!receivable) {
    return (
      <SheetFormLayout title="Me deben" onClose={close}>
        <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
          Este cobro ya no está disponible.
        </Text>
        <Button title="Cerrar" onPress={close} />
      </SheetFormLayout>
    )
  }

  const remaining = receivableRemainingAmount(receivable)
  const collected = receivableCollectedAmount(receivable)
  const amount = Math.max(0, Math.round(receivable.amount))
  const isCollected = receivable.collected || (amount > 0 && remaining <= 0)
  const progress = receivableProgressFraction(receivable)
  const isOverdue = !isCollected && receivable.expectedDateISO < todayISO
  const amountText = formatCOP(isCollected ? amount : remaining)
  const amountScale = amountText.length > 12 ? typography.headlineLg : typography.displayLgMobile
  const metaText = isCollected
    ? `Cobrado el ${receivableMediumDate(receivable.collectedAtISO ?? receivable.expectedDateISO)}`
    : isOverdue
      ? `Vencida el ${receivableMediumDate(receivable.expectedDateISO)}`
      : `Vence el ${receivableMediumDate(receivable.expectedDateISO)}`
  const metaColor = isOverdue
    ? colors.error
    : isCollected
      ? colors.primary
      : colors.onSurfaceVariant

  const activeCollections = activeReceivableCollections(receivable)
  const entries: CollectionEntryView[] = [...activeCollections]
    .reverse()
    .sort((a, b) => b.dateISO.localeCompare(a.dateISO))
    .map((entry) => ({
      id: entry.id,
      amount: entry.amount,
      legacy: false,
      meta: `${receivableMediumDate(entry.dateISO)} · ${
        entry.cashAffected
          ? (getPocket(state, entry.pocketId)?.name ?? 'Cuenta operativa')
          : 'Ya incluido en el saldo'
      }`,
    }))
  if (isCollected && activeCollections.length === 0) {
    const legacyDate = receivable.collectedAtISO ?? receivable.expectedDateISO
    const legacyDestination =
      (receivable.collectionCredit ?? 0) > 0
        ? (getPocket(state, 'operating')?.name ?? 'Cuenta operativa')
        : 'Ya incluido en el saldo'
    entries.push({
      id: '__legacy__',
      amount,
      legacy: true,
      meta: `${receivableMediumDate(legacyDate)} · ${legacyDestination}`,
    })
  }

  const revert = (entry: CollectionEntryView) => {
    setConfirmId(null)
    if (entry.legacy) {
      markReceivableCollected(receivable.id, false, true)
      clearReceivableNoticeForDebtor(normalizeDebtorKey(receivable.debtor))
      setActionError(null)
      hapticSelection()
      return
    }
    const result = reverseReceivableCollection(receivable.id, entry.id)
    if (!result.ok) {
      hapticNotification('error')
      setActionError(result.error ?? 'No se pudo revertir el abono.')
      return
    }
    clearReceivableNoticeForDebtor(normalizeDebtorKey(receivable.debtor))
    setActionError(null)
    hapticSelection()
  }

  const confirming = entries.find((entry) => entry.id === confirmId)
  if (confirming) {
    const total = state.ledger?.find(
      (item) => item.kind === 'receivable_collection' && item.sourceRecordId === confirming.id,
    )?.amount
    const parts = state.receivables.flatMap((row) =>
      activeReceivableCollections(row).filter((entry) => entry.id === confirming.id),
    )
    const extra = (total ?? 0) - parts.reduce((sum, part) => sum + part.amount, 0)
    const accounts = parts.length === 1 ? 'esta cuenta' : `las ${parts.length} cuentas`
    return (
      <SheetFormLayout title="Deshacer cobro completo" onClose={cancel}>
        <Text {...typography.bodyMd} color={colors.onSurface}>
          {`Al deshacer el cobro${total ? ` de ${formatCOP(total)}` : ''}, se quitará el abono de ${accounts}${extra > 0 ? ` y el ingreso extra de ${formatCOP(extra)}` : ''}.`}
        </Text>
        <Button
          title="Deshacer cobro completo"
          variant="destructive"
          fullWidth
          onPress={() => revert(confirming)}
        />
        <Button title="Cancelar" variant="ghost" fullWidth onPress={cancel} />
      </SheetFormLayout>
    )
  }

  const editButton = hasSplitCollection(receivable) ? null : (
    <Button
      title="Editar cobro"
      variant="ghost"
      fullWidth
      accessibilityLabel={`Editar ${receivable.title}`}
      leftIcon={
        <Icon
          name="edit"
          resizeMode="contain"
          layout={{ width: 16, height: 16 }}
          style={{ tintColor: colors.primary }}
        />
      }
      onPress={() =>
        root.navigate('PorCobrarFormSheet', { receivableId: receivable.id, origin: 'account' })
      }
    />
  )

  const footer = isCollected ? (
    <View layout={{ gap: spacing.xs }}>
      {editButton}
      <Button title="Cerrar" variant="ghost" fullWidth onPress={close} />
    </View>
  ) : (
    <View layout={{ gap: spacing.xs }}>
      <Button
        title={`Cobrar saldo ${formatCOP(remaining)}`}
        fullWidth
        leftIcon={
          <Icon
            name="check"
            resizeMode="contain"
            layout={{ width: 18, height: 18 }}
            style={{ tintColor: colors.onPrimary }}
          />
        }
        onPress={() =>
          root.navigate('RegistrarCobroSheet', {
            receivableId: receivable.id,
            debtorKey: normalizeDebtorKey(receivable.debtor),
            origin: 'account',
          })
        }
      />
      {editButton}
    </View>
  )

  return (
    <SheetFormLayout
      title={receivable.title}
      onClose={close}
      footerPlacement="fixed"
      footer={footer}
    >
      <View layout={{ gap: spacing.xs }}>
        <Text
          {...typography.bodySm}
          color={metaColor}
          fontWeight={isOverdue || isCollected ? 'semibold' : undefined}
        >
          {metaText}
        </Text>
        <Text
          {...typography.labelMd}
          color={colors.onSurfaceVariant}
          fontWeight="semibold"
          layout={{ marginTop: spacing.xs }}
        >
          {isCollected ? 'Monto cobrado' : 'Saldo por cobrar'}
        </Text>
        <Text
          fontSize={amountScale.fontSize}
          lineHeight={amountScale.lineHeight}
          font={fonts.tabularBold}
          color={colors.onSurface}
        >
          {amountText}
        </Text>
        <ProgressBar value={progress} height={8} layout={{ marginTop: spacing.sm }} />
      </View>

      <View>
        <AccountField
          label="Abonado"
          value={`${formatCOP(collected)} · ${receivablePercentLabel(collected, amount)}`}
        />
        {!isCollected ? (
          <>
            <AccountField
              label="Te faltan"
              value={formatCOP(remaining)}
              valueColor={colors.primary}
              bold
            />
            <AccountField
              label="Cobro estimado"
              value={receivableMediumDate(receivable.expectedDateISO)}
            />
          </>
        ) : null}
      </View>

      <View layout={{ gap: spacing.sm }}>
        <Text {...typography.titleLg} color={colors.onSurface}>
          {`Abonos registrados (${entries.length})`}
        </Text>
        {entries.length === 0 ? (
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            Aún no hay abonos registrados.
          </Text>
        ) : (
          entries.map((entry) => (
            <View
              key={entry.id}
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: spacing.sm,
              }}
            >
              <View layout={{ flex: 1, gap: spacing.xxs }}>
                <Text {...typography.bodyMd} font={fonts.tabularBold} color={colors.onSurface}>
                  {formatCOP(entry.amount)}
                </Text>
                <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                  {entry.meta}
                </Text>
              </View>
              {entry.id.startsWith('split:') ? (
                <Button
                  title="Deshacer cobro"
                  variant="ghost"
                  size="sm"
                  accessibilityLabel={`Deshacer cobro completo que incluye el abono de ${formatCOP(entry.amount)}`}
                  onPress={() => setConfirmId(entry.id)}
                />
              ) : (
                <Button
                  title="Revertir"
                  variant="ghost"
                  size="sm"
                  accessibilityLabel={`Revertir abono de ${formatCOP(entry.amount)} a ${receivable.title}`}
                  onPress={() => revert(entry)}
                />
              )}
            </View>
          ))
        )}
        {actionError ? <InlineNotice tone="error" message={actionError} /> : null}
      </View>
    </SheetFormLayout>
  )
}
