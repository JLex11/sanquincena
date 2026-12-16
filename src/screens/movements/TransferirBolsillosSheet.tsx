import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Button,
  EnteringView,
  type FieldQuickAction,
  type SelectOption,
  SheetBackButton,
  SheetFormLayout,
} from '../../components/ui'
import { FormRow } from '../../components/ui/FormRow'
import { IconTile } from '../../components/ui/TabSurface'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import type { TransferHandoffPrefill } from '../../domain/chat/types'
import { formatCOP } from '../../domain/format'
import {
  activePockets,
  getPocket,
  maskedPocketAccountRef,
  OPERATING_POCKET_ID,
  pocketBalance,
  pocketDisplayLabelById,
  pocketName,
} from '../../domain/pockets'
import type { Pocket, PocketId } from '../../domain/types'
import { hapticNotification, hapticSelection } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import {
  useFinancialActions,
  useFinancialState,
  usePocketAvailability,
} from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { pocketFunding } from '../timeline/pocketFunding'
import { useSheetBack, useSheetDraft } from '../useSheetDraft'
import { FrequencyPicker } from './MovementPickers'
import { DetailRow, MovementAmount, MovementHeading } from './MovementPresentation'
import { PocketQrViewerButton } from './PocketQrSection'

export interface TransferirBolsillosSheetProps {
  navigation: StackNavigationProp<RootStackParamList, 'TransferirBolsillosSheet'>
  route: ScreenRouteProp<RootStackParamList, 'TransferirBolsillosSheet'>
}

type PickerSide = 'from' | 'to'

function pickInitialFrom(pockets: readonly Pocket[], prefill?: TransferHandoffPrefill): PocketId {
  if (prefill?.from && pockets.some((pocket) => pocket.id === prefill.from)) {
    return prefill.from
  }
  // Start with a pocket that can actually fund the transfer.
  const sources = pockets.filter((pocket) => pocket.id !== prefill?.to)
  const funded =
    sources.find((pocket) => pocket.balance > 0 && pocket.balance >= (prefill?.amount ?? 0)) ??
    sources.find((pocket) => pocket.balance > 0)
  return funded?.id ?? sources[0]?.id ?? pockets[0]?.id ?? OPERATING_POCKET_ID
}

function pickInitialTo(
  pockets: readonly Pocket[],
  from: PocketId,
  prefill?: TransferHandoffPrefill,
): PocketId {
  if (prefill?.to && prefill.to !== from && pockets.some((pocket) => pocket.id === prefill.to)) {
    return prefill.to
  }
  return pockets.find((pocket) => pocket.id !== from)?.id ?? from
}

function PocketRow({
  name,
  balance,
  accountLabel,
  source,
  isYield,
  disabled = false,
  onPress,
}: {
  name: string
  balance: number
  accountLabel?: string
  source: boolean
  isYield: boolean
  disabled?: boolean
  onPress: () => void
}) {
  const { colors, spacing, typography, fonts } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress, enabled: !disabled })
  const baseDetail = `Saldo actual ${formatCOP(balance)}`
  const detail = accountLabel ? `${baseDetail} · ${accountLabel}` : baseDetail

  useAccessibility(
    viewRef,
    `${source ? 'Origen' : 'Destino'}: ${name}. ${detail}${disabled ? '' : '. Cambiar bolsillo'}`,
    'button',
    !disabled,
    false,
    onPress,
  )

  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled={!disabled}
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        minHeight: 58,
      }}
    >
      <IconTile icon={isYield ? 'piggyBank' : 'wallet'} />
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.labelLg.fontSize}
          lineHeight={typography.labelLg.lineHeight}
          fontWeight="semibold"
          numberOfLines={1}
        >
          {source ? 'Desde' : 'Hacia'}
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          fontWeight={typography.bodySm.fontWeight}
          lineHeight={typography.bodySm.lineHeight}
          numberOfLines={2}
        >
          {accountLabel ? `${name} · ${accountLabel}` : name}
        </Text>
      </View>
      <Text
        color={colors.onSurface}
        font={fonts.tabularBold}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        textAlign="end"
        layout={{ maxWidth: '48%' }}
      >
        {formatCOP(balance)}
      </Text>
      {disabled ? null : (
        <Icon
          name="arrow"
          resizeMode="contain"
          layout={{ width: 14, height: 14 }}
          style={{ tintColor: colors.onSurfaceVariant }}
        />
      )}
    </View>
  )
}

export function TransferirBolsillosSheet({ navigation, route }: TransferirBolsillosSheetProps) {
  const state = useFinancialState()
  const { transferBetweenPockets } = useFinancialActions()
  const { colors, motion, radii, spacing, typography, fonts } = useTheme()
  const prefill = route.params?.prefill
  const active = activePockets(state)

  const [initialPair] = useState(() => {
    const from = pickInitialFrom(active, prefill)
    return { from, to: pickInitialTo(active, from, prefill) }
  })
  const [from, setFrom] = useState<PocketId>(initialPair.from)
  const [to, setTo] = useState<PocketId>(initialPair.to)
  const [amount, setAmount] = useState(prefill?.amount ?? 0)
  const [error, setError] = useState('')
  const [uncertain, setUncertain] = useState(false)
  const [picker, setPicker] = useState<PickerSide | null>(null)
  const [completed, setCompleted] = useState<{
    from: PocketId
    to: PocketId
    amount: number
  } | null>(null)
  const saving = useRef(false)
  const swapIconRef = useRef<ViewRef | null>(null)
  const firstSwapRenderRef = useRef(true)
  const [swapRotation, setSwapRotation] = useState(90)

  const fromPocket = getPocket(state, from)
  const toPocket = getPocket(state, to)
  const hasDestination = to !== from && toPocket !== undefined
  const sourceBalance = pocketBalance(state, from)
  const availability = usePocketAvailability()
  const { warning } = pocketFunding(availability.get(from), amount)
  const destinationBalance = pocketBalance(state, to)
  const sourceName = pocketName(state, from)
  const destinationName = pocketName(state, to)
  const exceeds = amount > 0 && amount > sourceBalance
  const canTransfer =
    hasDestination &&
    Number.isFinite(amount) &&
    amount > 0 &&
    sourceBalance > 0 &&
    !exceeds &&
    !uncertain

  const cancelPicker = useCallback(() => setPicker(null), [])
  const leavePicker = picker ? cancelPicker : undefined
  const close = useSheetBack(navigation, leavePicker, leavePicker)
  const { recovery, clearDraft } = useSheetDraft(
    `transfer:${JSON.stringify(prefill ?? null)}`,
    { from, to, amount },
    (saved) => {
      setAmount(saved.amount)
      if (
        !active.some((item) => item.id === saved.from) ||
        !active.some((item) => item.id === saved.to)
      ) {
        setError('Un bolsillo del borrador ya no está activo. Revisa el origen y el destino.')
        return
      }
      setFrom(saved.from)
      setTo(saved.to)
      setError('')
    },
  )

  useLayoutEffect(() => {
    const view = swapIconRef.current
    if (!view) return
    if (firstSwapRenderRef.current) {
      firstSwapRenderRef.current = false
      view.setRotation(swapRotation)
      return
    }
    view
      .animate(motion.stateChange, motion.curve, () => {
        view.setRotation(swapRotation)
      })
      .startAnimation()
  }, [motion.curve, motion.stateChange, swapRotation])

  const quickActions: ReadonlyArray<FieldQuickAction> = useMemo(() => {
    if (sourceBalance <= 0) return []
    return (
      [
        ['25%', 0.25],
        ['50%', 0.5],
        ['Todo', 1],
      ] as const
    ).map(([label, fraction]) => {
      const value = Math.round(sourceBalance * fraction)
      return {
        label,
        active: value > 0 && amount === value,
        disabled: value <= 0,
        onPress: () => {
          setAmount(value)
          if (!uncertain) setError('')
        },
      }
    })
  }, [amount, sourceBalance, uncertain])

  const pickerOptions: ReadonlyArray<SelectOption<PocketId>> = active
    .filter((pocket) => pocket.id !== (picker === 'from' ? to : from))
    .map((pocket) => {
      const masked = maskedPocketAccountRef(pocket)
      return {
        value: pocket.id,
        label: pocket.name,
        detail: masked
          ? `${masked} · Saldo ${formatCOP(pocket.balance)}`
          : `Saldo ${formatCOP(pocket.balance)}`,
      }
    })

  const applyPickedPocket = (pocketId: PocketId) => {
    if (picker === 'from') {
      setFrom(pocketId)
      if (to === pocketId) {
        const next = active.find((pocket) => pocket.id !== pocketId)
        if (next) setTo(next.id)
      }
    } else if (picker === 'to') {
      setTo(pocketId)
    }
    setPicker(null)
    setError('')
  }

  const swap = () => {
    if (!hasDestination) return
    hapticSelection()
    setSwapRotation((prev) => prev + 180)
    setFrom(to)
    setTo(from)
    if (!uncertain) setError('')
  }

  const save = () => {
    if (saving.current || !canTransfer) return
    saving.current = true
    try {
      const result = transferBetweenPockets({ from, to, amount })
      if (!result.ok) {
        hapticNotification('error')
        setError(result.error ?? 'No se pudo registrar la transferencia.')
        saving.current = false
        return
      }
      hapticNotification('success')
      clearDraft()
      setCompleted({ from, to, amount })
    } catch {
      // A retry could duplicate a transfer that already went through.
      clearDraft()
      hapticNotification('warning')
      setUncertain(true)
    }
  }

  const nextSourceBalance = sourceBalance - amount
  const nextDestinationBalance = destinationBalance + amount
  const noFundsMessage = !hasDestination
    ? 'Necesitas al menos dos bolsillos activos para transferir.'
    : sourceBalance < 0
      ? destinationBalance > 0
        ? `No puedes transferir desde ${sourceName} porque tiene saldo negativo. Puedes invertir la dirección.`
        : 'No hay saldo disponible para transferir entre tus bolsillos.'
      : destinationBalance > 0
        ? `No hay saldo disponible en ${sourceName}. Puedes invertir la dirección.`
        : 'Los bolsillos seleccionados están sin saldo disponible.'

  const title = uncertain
    ? 'Resultado sin confirmar'
    : completed
      ? 'Transferencia registrada'
      : picker === 'from'
        ? 'Bolsillo de origen'
        : picker === 'to'
          ? 'Bolsillo de destino'
          : 'Registrar transferencia'

  return (
    <SheetFormLayout
      wide
      recovery={picker || uncertain || completed ? null : recovery}
      title={title}
      subtitle={
        picker
          ? 'Elige uno de tus bolsillos activos'
          : uncertain || completed
            ? undefined
            : 'Este registro solo cambia los saldos en la app.'
      }
      onClose={close}
      footerPlacement="fixed"
      footer={
        picker ? undefined : uncertain || completed ? (
          <Button title={uncertain ? 'Entendido' : 'Listo'} fullWidth onPress={close} />
        ) : (
          <Button
            title="Guardar registro"
            leftIcon={
              <Icon
                name="transfer"
                layout={{ width: 18, height: 18 }}
                style={{ tintColor: colors.onPrimary }}
                resizeMode="contain"
              />
            }
            fullWidth
            disabled={!canTransfer || saving.current}
            onPress={save}
          />
        )
      }
      closeLabel={picker ? 'Atrás' : 'Cerrar'}
      leftAction={picker ? <SheetBackButton label="Volver" onPress={cancelPicker} /> : undefined}
    >
      {uncertain ? (
        <EnteringView key="uncertain" layout={{ gap: spacing.lg }}>
          <Text
            {...typography.titleMd}
            color={colors.onSurface}
          >{`${formatCOP(amount)} · ${sourceName} → ${destinationName}`}</Text>
          <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
            La transferencia pudo haberse registrado. Revisa tus movimientos y los saldos de ambos
            bolsillos antes de repetirla.
          </Text>
        </EnteringView>
      ) : completed ? (
        <EnteringView key="completed" layout={{ gap: spacing.lg }}>
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <View
              layout={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}
              style={{ background: colors.primaryContainer, cornerRadius: radii.full }}
            >
              <Icon
                name="check"
                resizeMode="contain"
                layout={{ width: 18, height: 18 }}
                style={{ tintColor: colors.primary }}
              />
            </View>
            <View layout={{ flex: 1, gap: spacing.xs }}>
              <Text
                color={colors.onSurface}
                font={fonts.tabularBold}
                fontSize={typography.titleLg.fontSize}
                lineHeight={typography.titleLg.lineHeight}
              >
                {formatCOP(completed.amount)}
              </Text>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                {`${pocketDisplayLabelById(state, completed.from)} → ${pocketDisplayLabelById(state, completed.to)}`}{' '}
                · Hoy
              </Text>
            </View>
          </View>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
          >
            Tus saldos se actualizaron. El total de tu dinero no cambia.
          </Text>
        </EnteringView>
      ) : picker ? (
        <EnteringView key={`picker-${picker}`} layout={{ gap: spacing.lg }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
            fontWeight={typography.bodyMd.fontWeight}
          >
            {picker === 'from' ? 'De dónde sale el dinero.' : 'Dónde recibirás el dinero.'}
          </Text>
          <FrequencyPicker
            key={picker}
            options={pickerOptions}
            value={picker === 'from' ? from : to}
            onSelect={applyPickedPocket}
          />
        </EnteringView>
      ) : (
        <EnteringView key="form" layout={{ gap: spacing.lg }}>
          <MovementAmount
            label="Entre tus bolsillos"
            amount={formatCOP(amount)}
            color={colors.onSurface}
          />
          <FormRow
            minimum={304}
            first={
              <View layout={{ gap: spacing.xs }}>
                <PocketRow
                  name={sourceName}
                  balance={sourceBalance}
                  accountLabel={fromPocket ? maskedPocketAccountRef(fromPocket) : undefined}
                  source
                  isYield={(fromPocket?.rateEA ?? 0) > 0}
                  disabled={active.length < 2}
                  onPress={() => setPicker('from')}
                />
                <Button
                  variant="tonal"
                  title="Intercambiar"
                  fullWidth
                  accessibilityLabel="Invertir origen y destino"
                  disabled={!hasDestination}
                  onPress={swap}
                  leftIcon={
                    <View ref={swapIconRef} layout={{ width: 18, height: 18 }}>
                      <Icon
                        name="transfer"
                        resizeMode="contain"
                        layout={{ width: 18, height: 18 }}
                        style={{ tintColor: colors.primary }}
                      />
                    </View>
                  }
                />
                {hasDestination ? (
                  <PocketRow
                    name={destinationName}
                    balance={destinationBalance}
                    accountLabel={toPocket ? maskedPocketAccountRef(toPocket) : undefined}
                    source={false}
                    isYield={(toPocket?.rateEA ?? 0) > 0}
                    onPress={() => setPicker('to')}
                  />
                ) : (
                  <View
                    layout={{ minHeight: 58, padding: spacing.md, justifyContent: 'center' }}
                    style={{ background: colors.surfaceContainerLow, cornerRadius: radii.md }}
                  >
                    <Text
                      color={colors.onSurfaceVariant}
                      fontSize={typography.bodySm.fontSize}
                      lineHeight={typography.bodySm.lineHeight}
                      fontWeight={typography.bodySm.fontWeight}
                    >
                      Crea otro bolsillo para transferir.
                    </Text>
                  </View>
                )}
                {hasDestination && toPocket ? <PocketQrViewerButton pocket={toPocket} /> : null}
              </View>
            }
            second={
              <>
                <MoneyInput
                  label="Monto a transferir"
                  accessibilityIdentifier="transfer-amount"
                  value={amount}
                  onChangeValue={(value) => {
                    setAmount(value)
                    if (!uncertain) setError('')
                  }}
                  quickActions={quickActions}
                  compactQuickActions
                  quickActionsResetKey={from}
                  hideClear
                  error={
                    exceeds && sourceBalance > 0
                      ? `Faltan ${formatCOP(amount - sourceBalance)} en ${sourceName}.`
                      : undefined
                  }
                />
                <DetailRow icon="calendar" label="Fecha" value="Hoy" />
              </>
            }
          />
          {error ? (
            <View
              layout={{ gap: spacing.xs, padding: spacing.md }}
              style={{ background: colors.errorContainer, cornerRadius: radii.md }}
            >
              <Text
                color={colors.onErrorContainer}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight="semibold"
              >
                No se pudo transferir
              </Text>
              <Text
                color={colors.onErrorContainer}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
              >
                {error}
              </Text>
            </View>
          ) : canTransfer ? (
            <EnteringView key={`summary-${from}-${to}`}>
              {warning ? (
                <Text {...typography.bodySm} color={colors.onSurface}>
                  {warning}
                </Text>
              ) : null}
              <MovementHeading title="Así quedarán tus saldos" />
              <DetailRow
                label={pocketDisplayLabelById(state, from)}
                icon="wallet"
                value={formatCOP(nextSourceBalance)}
                tabular
              />
              <DetailRow
                label={pocketDisplayLabelById(state, to)}
                icon="piggyBank"
                value={formatCOP(nextDestinationBalance)}
                tabular
              />
            </EnteringView>
          ) : !hasDestination || sourceBalance <= 0 || exceeds ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              fontWeight={typography.bodySm.fontWeight}
              lineHeight={typography.bodySm.lineHeight}
            >
              {!hasDestination || sourceBalance <= 0
                ? noFundsMessage
                : 'Reduce el monto o cambia el bolsillo de origen.'}
            </Text>
          ) : null}
        </EnteringView>
      )}
    </SheetFormLayout>
  )
}
