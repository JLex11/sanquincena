import { Image, Text, View } from 'nitro-ui-renderer'
import { useMemo, useRef, useState } from 'react'
import { icons } from '../../assets/icons'
import { MoneyInput } from '../../components/MoneyInput'
import { Button, type FieldQuickAction, SheetFormLayout } from '../../components/ui'
import { formatCOP } from '../../domain/format'
import type { PocketId } from '../../domain/types'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialStore } from '../../state/FinancialStore'
import { useTheme } from '../../theme/tokens'

export interface TransferirBolsillosSheetProps {
  navigation: StackNavigationProp<RootStackParamList, 'TransferirBolsillosSheet'>
  route: ScreenRouteProp<RootStackParamList, 'TransferirBolsillosSheet'>
}

function PocketRow({
  pocket,
  balance,
  source,
}: {
  pocket: PocketId
  balance: number
  source: boolean
}) {
  const { colors, radii, spacing, typography } = useTheme()
  const name = pocket === 'operating' ? 'Cuenta operativa' : 'Bolsillo remunerado'
  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        minHeight: 58,
        padding: spacing.md,
      }}
      style={{ background: colors.surfaceContainerLow, cornerRadius: radii.md }}
    >
      <View
        layout={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}
        style={{ background: colors.primaryContainer, cornerRadius: radii.full }}
      >
        <Image
          image={pocket === 'operating' ? icons.wallet : icons.loan}
          resizeMode="contain"
          layout={{ width: 17, height: 17 }}
          style={{ tintColor: colors.primary }}
        />
      </View>
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.labelLg.fontSize}
          lineHeight={typography.labelLg.lineHeight}
          fontWeight="semibold"
        >
          {name}
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          fontWeight={typography.bodySm.fontWeight}
          lineHeight={typography.bodySm.lineHeight}
        >
          {source && balance >= 0
            ? `Disponible ${formatCOP(balance)}`
            : `Saldo actual ${formatCOP(balance)}`}
        </Text>
      </View>
    </View>
  )
}

export function TransferirBolsillosSheet({ navigation, route }: TransferirBolsillosSheetProps) {
  const { state, transferBetweenPockets } = useFinancialStore()
  const { colors, radii, spacing, typography, fonts } = useTheme()
  const prefill = route.params?.prefill
  const [from, setFrom] = useState<PocketId>(
    () =>
      prefill?.from ??
      (state.pockets.operatingBalance <= 0 && state.pockets.remuneratedBalance > 0
        ? 'remunerated'
        : 'operating'),
  )
  const [amount, setAmount] = useState(prefill?.amount ?? 0)
  const [error, setError] = useState('')
  const [uncertain, setUncertain] = useState(false)
  const [, setQuickOpen] = useState(false)
  const [completed, setCompleted] = useState<{ from: PocketId; amount: number } | null>(null)
  const saving = useRef(false)

  const to: PocketId = from === 'operating' ? 'remunerated' : 'operating'
  const sourceBalance =
    from === 'operating' ? state.pockets.operatingBalance : state.pockets.remuneratedBalance
  const destinationBalance =
    to === 'operating' ? state.pockets.operatingBalance : state.pockets.remuneratedBalance
  const exceeds = amount > 0 && amount > sourceBalance
  const canTransfer =
    Number.isFinite(amount) && amount > 0 && sourceBalance > 0 && !exceeds && !uncertain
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

  const save = () => {
    if (saving.current || !canTransfer) return
    saving.current = true
    try {
      const result = transferBetweenPockets({ from, to, amount })
      if (!result.ok) {
        setError(result.error ?? 'No se pudo realizar la transferencia.')
        saving.current = false
        return
      }
      setCompleted({ from, amount })
    } catch {
      setUncertain(true)
      setError(
        'No se pudo confirmar el resultado. Revisa tus movimientos antes de volver a intentarlo.',
      )
      saving.current = false
    }
  }
  const nextOperating = state.pockets.operatingBalance + (from === 'operating' ? -amount : amount)
  const nextRemunerated =
    state.pockets.remuneratedBalance + (from === 'remunerated' ? -amount : amount)
  const noFundsMessage =
    sourceBalance < 0
      ? destinationBalance > 0
        ? 'No puedes transferir desde un bolsillo con saldo negativo. Puedes invertir la dirección.'
        : 'No hay saldo disponible para transferir entre tus bolsillos.'
      : destinationBalance > 0
        ? 'No hay saldo disponible en este bolsillo. Puedes invertir la dirección.'
        : 'Ambos bolsillos están sin saldo disponible.'

  return (
    <SheetFormLayout
      title={completed ? 'Transferencia registrada' : 'Transferir entre bolsillos'}
      onClose={() => navigation.goBack()}
    >
      {completed ? (
        <>
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <View
              layout={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}
              style={{ background: colors.primaryContainer, cornerRadius: radii.full }}
            >
              <Image
                image={icons.check}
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
                {completed.from === 'operating'
                  ? 'Operativa → Remunerado'
                  : 'Remunerado → Operativa'}{' '}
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
          <Button title="Listo" fullWidth onPress={() => navigation.goBack()} />
        </>
      ) : (
        <>
          <View layout={{ gap: spacing.xs }}>
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <Text
                color={colors.onSurface}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight="semibold"
              >
                Desde
              </Text>
              <Button
                variant="icon"
                accessibilityLabel="Invertir origen y destino"
                onPress={() => {
                  setFrom(to)
                  if (!uncertain) setError('')
                  setQuickOpen(false)
                }}
                leftIcon={
                  <Image
                    image={icons.transfer}
                    resizeMode="contain"
                    layout={{ width: 18, height: 18 }}
                    style={{ tintColor: colors.primary }}
                  />
                }
              />
            </View>
            <PocketRow pocket={from} balance={sourceBalance} source />
            <Text
              color={colors.onSurface}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight="semibold"
            >
              Hacia
            </Text>
            <PocketRow pocket={to} balance={destinationBalance} source={false} />
          </View>
          <MoneyInput
            label="Monto a transferir"
            value={amount}
            onChangeValue={(value) => {
              setAmount(value)
              if (!uncertain) setError('')
            }}
            quickActions={quickActions}
            compactQuickActions
            quickActionsResetKey={from}
            onQuickActionsOpenChange={setQuickOpen}
            hideClear
            error={
              exceeds && sourceBalance > 0
                ? `Supera el saldo disponible de ${formatCOP(sourceBalance)}.`
                : undefined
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
            <View
              layout={{ gap: spacing.xs, padding: spacing.md }}
              style={{ background: colors.primaryContainer, cornerRadius: radii.md }}
            >
              <Text
                color={colors.onPrimaryContainer}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight="semibold"
              >
                Así quedarán tus saldos
              </Text>
              {(
                [
                  ['Cuenta operativa', nextOperating],
                  ['Bolsillo remunerado', nextRemunerated],
                ] as const
              ).map(([name, balance]) => (
                <View
                  key={name}
                  layout={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: spacing.sm,
                  }}
                >
                  <Text
                    color={colors.onPrimaryContainer}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                    fontWeight={typography.bodySm.fontWeight}
                    layout={{ flexShrink: 1 }}
                  >
                    {name}
                  </Text>
                  <Text
                    color={colors.onPrimaryContainer}
                    font={fonts.tabularBold}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                  >
                    {formatCOP(balance)}
                  </Text>
                </View>
              ))}
            </View>
          ) : (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              fontWeight={typography.bodySm.fontWeight}
              lineHeight={typography.bodySm.lineHeight}
            >
              {sourceBalance <= 0
                ? noFundsMessage
                : exceeds
                  ? 'Reduce el monto o cambia el bolsillo de origen.'
                  : 'Se registra hoy y mueve dinero entre tus bolsillos.'}
            </Text>
          )}
          <Button
            title="Transferir ahora"
            fullWidth
            disabled={!canTransfer || saving.current}
            onPress={save}
          />
        </>
      )}
    </SheetFormLayout>
  )
}
