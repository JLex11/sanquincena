import { Platform } from 'nitro-ui-core'
import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import {
  AmountSlider,
  Button,
  EnteringView,
  type FieldQuickAction,
  type SelectOption,
  SheetBackButton,
  SheetFormLayout,
} from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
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
import { DetailRow } from './MovementPresentation'
import { PocketQrViewerButton } from './PocketQrSection'
import { pocketColor } from './pocketColor'
import { pocketAmountStyle, pocketAmountWidth } from './pocketSizing'
import { TransferPreview } from './TransferPreview'
import { transferPreview, transferReserve } from './TransferPreviewModel'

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

function TransferPocketCard({
  name,
  balance,
  projected,
  segmentColor,
  accountLabel,
  source,
  isYield,
  disabled = false,
  onPress,
}: {
  name: string
  balance: number
  projected?: number
  segmentColor?: string
  accountLabel?: string
  source: boolean
  isYield: boolean
  disabled?: boolean
  onPress: () => void
}) {
  const { colors, spacing, typography, fonts, radii, fontScale } = useTheme()
  const { contentWidth } = useAdaptiveLayout()
  const column = Math.min(contentWidth, 560) - spacing.pageMargin * 2
  const cardSpace = (column - spacing.md) / 2 - spacing.md - spacing.xl
  // Android also scales the native text when laying out the themed font.
  const innerWidth = Platform.OS === 'android' ? cardSpace / fontScale : cardSpace
  const shown = projected ?? balance
  const amount = formatCOP(shown)
  const before = formatCOP(balance)
  const compactBefore =
    pocketAmountWidth(`Antes ${before}`, typography.bodySm.fontSize) > innerWidth
  const amountStyle = pocketAmountStyle(amount, innerWidth, [
    typography.headlineMd,
    typography.titleLg,
    typography.titleMd,
    typography.bodySm,
  ])
  const compact = pocketAmountWidth(amount, amountStyle.fontSize) > innerWidth
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress, enabled: !disabled })
  const baseDetail = `Saldo actual ${before}${projected === undefined ? '' : `. Después de transferir, ${amount}`}`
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
        flex: 1,
        paddingVertical: spacing.md,
        paddingLeft: source ? spacing.md : spacing.xl,
        paddingRight: source ? spacing.xl : spacing.md,
        gap: spacing.sm,
      }}
      style={{ background: colors.surfaceContainerLow, cornerRadius: radii.lg }}
    >
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
        <Icon
          name={isYield ? 'piggyBank' : 'wallet'}
          layout={{ width: spacing.lg, height: spacing.lg }}
          style={{ tintColor: segmentColor ?? colors.primary }}
        />
        <Text {...typography.labelMd} color={colors.onSurfaceVariant} layout={{ flex: 1 }}>
          {source ? 'Desde' : 'Hacia'}
        </Text>
        {disabled ? null : (
          <Icon
            name="arrow"
            layout={{ width: spacing.md, height: spacing.md }}
            style={{ tintColor: colors.onSurfaceVariant }}
          />
        )}
      </View>
      <View layout={{ flexGrow: 1, gap: spacing.xxs }}>
        <Text {...typography.titleMd} color={colors.onSurface} numberOfLines={2}>
          {name}
        </Text>
        {accountLabel ? (
          <Text {...typography.bodySm} color={colors.onSurfaceVariant} numberOfLines={1}>
            {accountLabel}
          </Text>
        ) : null}
      </View>
      <View layout={{ gap: spacing.xxs }}>
        <Text
          {...amountStyle}
          color={shown < 0 ? colors.error : colors.onSurface}
          font={fonts.tabularBold}
          numberOfLines={1}
        >
          {compact ? formatCOP(shown, { compact: true }) : amount}
        </Text>
        <Text {...typography.bodySm} color={colors.onSurfaceVariant} numberOfLines={1}>
          {projected === undefined
            ? 'Saldo actual'
            : `Antes ${compactBefore ? formatCOP(balance, { compact: true }) : before}`}
        </Text>
      </View>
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
  const amountInput = useRef<MoneyInputHandle | null>(null)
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
  const [swapRotation, setSwapRotation] = useState(0)

  const fromPocket = getPocket(state, from)
  const toPocket = getPocket(state, to)
  const hasDestination = to !== from && toPocket !== undefined
  const sourceBalance = pocketBalance(state, from)
  const availability = usePocketAvailability()
  const funding = availability.get(from)
  const { warning } = pocketFunding(funding, amount)
  const reserve = transferReserve(sourceBalance, funding?.remaining ?? sourceBalance, amount)
  const sourceColor = pocketColor(colors, state.pockets, from)
  const destinationColor = pocketColor(colors, state.pockets, to)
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

  const preview =
    !error && (canTransfer || (amount === 0 && hasDestination && sourceBalance >= 1))
      ? transferPreview(sourceBalance, destinationBalance, amount)
      : undefined
  // The divider (and its reserve strip) stays mounted while the amount exceeds
  // the source: the bar freezes at the last valid amount and the red reserved
  // strip keeps pointing at what the transfer would use.
  const transferBarVisible =
    hasDestination &&
    !error &&
    Number.isFinite(amount) &&
    sourceBalance > 0 &&
    destinationBalance >= 0 &&
    (amount > 0 || sourceBalance >= 1)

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

  const changeAmount = useCallback(
    (value: number) => {
      setAmount(value)
      if (!uncertain) setError('')
    },
    [uncertain],
  )

  const quickActions: ReadonlyArray<FieldQuickAction> = useMemo(() => {
    if (sourceBalance <= 0) return []
    return (
      [
        ['25%', 0.25],
        ['50%', 0.5],
        ['Todo', 1],
      ] as const
    ).map(([label, fraction]) => {
      const value = Math.min(Math.floor(sourceBalance), Math.round(sourceBalance * fraction))
      return {
        label,
        active: value > 0 && amount === value,
        disabled: value <= 0,
        onPress: () => changeAmount(value),
      }
    })
  }, [amount, sourceBalance, changeAmount])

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
        <EnteringView key="form" layout={{ gap: spacing.sm }}>
          {hasDestination && reserve.reserved > 0 ? (
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <View
                layout={{ height: spacing.xs, width: spacing.md }}
                style={{
                  background: canTransfer && warning ? colors.error : colors.onSurfaceVariant,
                  cornerRadius: radii.full,
                }}
              />
              <Text
                {...typography.bodySm}
                layout={{ flex: 1 }}
                color={canTransfer && warning ? colors.error : colors.onSurfaceVariant}
              >
                {canTransfer && warning
                  ? warning
                  : `${formatCOP(reserve.reserved)} reservados · ${formatCOP(Math.max(0, (preview?.sourceAfter ?? sourceBalance) - reserve.reserved))} libres`}
              </Text>
            </View>
          ) : null}
          <View layout={{ alignItems: 'center', justifyContent: 'center' }}>
            <View layout={{ width: '100%', flexDirection: 'row', gap: spacing.md }}>
              <TransferPocketCard
                name={sourceName}
                balance={sourceBalance}
                projected={amount > 0 ? preview?.sourceAfter : undefined}
                segmentColor={sourceColor}
                accountLabel={fromPocket ? maskedPocketAccountRef(fromPocket) : undefined}
                source
                isYield={(fromPocket?.rateEA ?? 0) > 0}
                disabled={active.length < 2}
                onPress={() => setPicker('from')}
              />
              {hasDestination ? (
                <TransferPocketCard
                  name={destinationName}
                  balance={destinationBalance}
                  projected={amount > 0 ? preview?.destinationAfter : undefined}
                  segmentColor={destinationColor}
                  accountLabel={toPocket ? maskedPocketAccountRef(toPocket) : undefined}
                  source={false}
                  isYield={(toPocket?.rateEA ?? 0) > 0}
                  onPress={() => setPicker('to')}
                />
              ) : (
                <View
                  layout={{ flex: 1, padding: spacing.md, justifyContent: 'center' }}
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
            </View>
            {hasDestination ? (
              <View
                layout={{ position: 'absolute', padding: spacing.xs }}
                style={{
                  background: colors.surfaceContainerLowest,
                  cornerRadius: radii.full,
                }}
              >
                <Button
                  variant="primary"
                  layout={{ width: 44, height: 44, paddingHorizontal: 0, paddingVertical: 0 }}
                  accessibilityLabel="Invertir origen y destino"
                  onPress={swap}
                  leftIcon={
                    <View ref={swapIconRef} layout={{ width: spacing.xl, height: spacing.xl }}>
                      <Icon
                        name="transfer"
                        resizeMode="contain"
                        layout={{ width: spacing.xl, height: spacing.xl }}
                        style={{ tintColor: colors.onPrimary }}
                      />
                    </View>
                  }
                />
              </View>
            ) : null}
          </View>
          {hasDestination && sourceBalance >= 1 && destinationBalance < 0 ? (
            // Keep the thumb clear of Android's system back gesture at either edge.
            <View layout={{ paddingHorizontal: spacing.xl }}>
              <AmountSlider
                label="Monto a transferir"
                externalInput={amountInput}
                value={amount}
                onChange={changeAmount}
                suggestedMax={Math.floor(sourceBalance)}
              />
            </View>
          ) : null}
          {transferBarVisible ? (
            <TransferPreview
              sourceColor={sourceColor}
              destinationColor={destinationColor}
              reserve={reserve}
              input={amountInput}
              onChange={changeAmount}
              destinationName={pocketDisplayLabelById(state, to)}
              sourceBalance={sourceBalance}
              destinationBalance={destinationBalance}
              amount={amount}
            />
          ) : null}
          <View layout={{ gap: spacing.xs }}>
            <View
              layout={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: spacing.sm,
              }}
            >
              <Text {...typography.labelMd} color={colors.onSurface}>
                Monto a transferir
              </Text>
              {transferBarVisible ? (
                <View layout={{ flexGrow: 1, alignItems: 'flex-end' }}>
                  <Button
                    variant="ghost"
                    size="sm"
                    layout={{ minHeight: 44, paddingHorizontal: 0 }}
                    disabled={!amount}
                    accessibilityLabel="Restablecer reparto inicial"
                    title="Reparto inicial"
                    onPress={() => {
                      amountInput.current?.blur()
                      hapticSelection()
                      changeAmount(0)
                    }}
                    leftIcon={
                      <View
                        layout={{ width: spacing.xxs, height: spacing.md }}
                        style={{ background: colors.onSurface }}
                      />
                    }
                  />
                </View>
              ) : null}
            </View>
            <MoneyInput
              ref={amountInput}
              accessibilityLabel="Monto a transferir"
              accessibilityIdentifier="transfer-amount"
              value={amount}
              onChangeValue={changeAmount}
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
          </View>
          {hasDestination && toPocket ? <PocketQrViewerButton pocket={toPocket} /> : null}
          <DetailRow icon="calendar" label="Fecha" value="Hoy" />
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
