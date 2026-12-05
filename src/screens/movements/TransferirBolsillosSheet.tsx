import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Button,
  Card,
  type FieldQuickAction,
  SegmentedControl,
  SheetFormLayout,
} from '../../components/ui'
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

export function TransferirBolsillosSheet({ navigation, route }: TransferirBolsillosSheetProps) {
  const prefill = route.params?.prefill
  const { state, transferBetweenPockets } = useFinancialStore()
  const { colors, fonts, spacing, typography } = useTheme()

  const [from, setFrom] = useState<PocketId>(
    () =>
      prefill?.from ??
      (state.pockets.operatingBalance <= 0 && state.pockets.remuneratedBalance > 0
        ? 'remunerated'
        : 'operating'),
  )
  const [amount, setAmount] = useState(() => prefill?.amount ?? 0)
  const [error, setError] = useState('')

  const sourceBalance =
    from === 'operating' ? state.pockets.operatingBalance : state.pockets.remuneratedBalance

  const quickActions: ReadonlyArray<FieldQuickAction> = useMemo(() => {
    if (sourceBalance <= 0) return []
    const p25 = Math.round(sourceBalance * 0.25)
    const p50 = Math.round(sourceBalance * 0.5)
    const p100 = Math.round(sourceBalance)
    return [
      {
        label: '25%',
        active: amount === p25,
        onPress: () => {
          setAmount(p25)
          setError('')
        },
      },
      {
        label: '50%',
        active: amount === p50,
        onPress: () => {
          setAmount(p50)
          setError('')
        },
      },
      {
        label: 'Todo',
        active: amount === p100,
        onPress: () => {
          setAmount(p100)
          setError('')
        },
      },
    ]
  }, [amount, sourceBalance])

  const nextOperating =
    from === 'operating'
      ? state.pockets.operatingBalance - amount
      : state.pockets.operatingBalance + amount
  const nextRemunerated =
    from === 'remunerated'
      ? state.pockets.remuneratedBalance - amount
      : state.pockets.remuneratedBalance + amount

  const isExceeding = amount > sourceBalance
  const canTransfer = Number.isFinite(amount) && amount > 0 && !isExceeding && sourceBalance > 0

  const save = () => {
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Ingresa un monto mayor a $0.')
      return
    }
    if (amount > sourceBalance) {
      setError('El monto supera el saldo disponible en el bolsillo de origen.')
      return
    }
    const result = transferBetweenPockets({
      from,
      to: from === 'operating' ? 'remunerated' : 'operating',
      amount,
    })
    if (!result.ok) {
      setError(result.error ?? 'No se pudo realizar la transferencia.')
      return
    }
    navigation.goBack()
  }

  return (
    <SheetFormLayout
      title="Transferir entre bolsillos"
      subtitle="La transferencia se registra hoy sin costo."
      onClose={() => navigation.goBack()}
      footer={
        <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button
            title="Cancelar"
            variant="secondary"
            layout={{ flex: 1 }}
            onPress={() => navigation.goBack()}
          />
          <Button
            title="Transferir ahora"
            variant="primary"
            layout={{ flex: 1 }}
            disabled={!canTransfer}
            onPress={save}
          />
        </View>
      }
    >
      <View layout={{ gap: spacing.xs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.labelMd.fontSize}
          lineHeight={typography.labelMd.lineHeight}
          fontWeight={typography.labelMd.fontWeight}
        >
          Desde
        </Text>
        <SegmentedControl<PocketId>
          options={[
            { value: 'operating', label: 'Operativa' },
            { value: 'remunerated', label: 'Remunerado' },
          ]}
          value={from}
          onChange={(nextFrom) => {
            setFrom(nextFrom)
            setError('')
          }}
          fullWidth
        />
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
        >
          {`Saldo disponible: ${formatCOP(sourceBalance)}. Destino: ${from === 'operating' ? 'bolsillo remunerado' : 'cuenta operativa'}.`}
        </Text>
      </View>

      <MoneyInput
        label="Monto a transferir"
        value={amount}
        onChangeValue={(nextAmount) => {
          setAmount(nextAmount)
          if (error) setError('')
        }}
        quickActions={quickActions}
        error={
          error || (isExceeding ? `Supera el disponible (${formatCOP(sourceBalance)}).` : undefined)
        }
      />

      <Card variant="low" padding={spacing.md} layout={{ gap: spacing.xs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.labelMd.fontSize}
          lineHeight={typography.labelMd.lineHeight}
          fontWeight={typography.labelMd.fontWeight}
        >
          Resultado después de transferir
        </Text>

        <View
          layout={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            Cuenta operativa
          </Text>
          <Text
            color={nextOperating < 0 ? colors.error : colors.onSurface}
            font={fonts.tabularBold}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            {formatCOP(nextOperating)}
          </Text>
        </View>

        <View
          layout={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            Bolsillo remunerado
          </Text>
          <Text
            color={nextRemunerated < 0 ? colors.error : colors.primary}
            font={fonts.tabularBold}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            {formatCOP(nextRemunerated)}
          </Text>
        </View>
      </Card>
    </SheetFormLayout>
  )
}
