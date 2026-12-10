import { useNavigation } from 'nitro-ui-navigation'
import { Text, useKeyboardInset, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Button,
  Card,
  SegmentedControl,
  type SegmentedOption,
  SheetFormLayout,
} from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import {
  activePockets,
  isOperatingPocket,
  OPERATING_POCKET_ID,
  pocketDisplayLabel,
  totalPocketBalance,
} from '../../domain/pockets'
import type { PocketId } from '../../domain/types'
import type { ResumenStackParamList, StackNavigationProp } from '../../navigation/types'
import { useFinancialActions, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'

type ReconcileMode = 'total' | 'pockets'

const MODE_OPTIONS: ReadonlyArray<SegmentedOption<ReconcileMode>> = [
  { value: 'total', label: 'Saldo total' },
  { value: 'pockets', label: 'Por bolsillo' },
]

export function AjustarSaldoSheet() {
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const { reconcileBalanceToday } = useFinancialActions()
  const { colors, fonts, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
  const keyboardInset = useKeyboardInset()
  const navigation =
    useNavigation<StackNavigationProp<ResumenStackParamList, 'AjustarSaldoSheet'>>()

  const pockets = useMemo(() => activePockets(state), [state])
  const currentTotal = useMemo(() => totalPocketBalance(state), [state])
  // Total mode only edits the operating pocket: every other active pocket keeps
  // the balance it already has, so the preview subtracts that fixed sum.
  const otherPocketsTotal = useMemo(
    () =>
      pockets.reduce(
        (total, pocket) => (isOperatingPocket(pocket) ? total : total + pocket.balance),
        0,
      ),
    [pockets],
  )

  const [mode, setMode] = useState<ReconcileMode>('total')
  const [totalAmount, setTotalAmount] = useState<number>(() =>
    Math.max(0, Math.round(currentTotal)),
  )
  const [amounts, setAmounts] = useState<Record<PocketId, number>>(() => {
    const initial: Record<PocketId, number> = {}
    for (const pocket of pockets) initial[pocket.id] = Math.max(0, Math.round(pocket.balance))
    return initial
  })

  const sumAmounts = (values: Record<PocketId, number>): number => {
    let total = 0
    for (const pocket of pockets) total += values[pocket.id] ?? 0
    return total
  }

  const handleModeChange = (nextMode: ReconcileMode) => {
    if (nextMode === mode) return
    if (nextMode === 'pockets') {
      const next: Record<PocketId, number> = {}
      for (const pocket of pockets) {
        next[pocket.id] = isOperatingPocket(pocket)
          ? Math.max(0, totalAmount - otherPocketsTotal)
          : Math.max(0, Math.round(pocket.balance))
      }
      setAmounts(next)
    } else {
      setTotalAmount(Math.max(0, sumAmounts(amounts)))
    }
    setMode(nextMode)
  }

  const preview = useMemo(() => {
    if (mode === 'total') {
      const nextOperating = totalAmount - otherPocketsTotal
      return {
        nextOperating,
        nextTotal: totalAmount,
        delta: totalAmount - currentTotal,
      }
    }
    let nextTotal = 0
    for (const pocket of pockets) nextTotal += amounts[pocket.id] ?? 0
    return {
      nextOperating: amounts[OPERATING_POCKET_ID] ?? 0,
      nextTotal,
      delta: nextTotal - currentTotal,
    }
  }, [mode, totalAmount, amounts, pockets, otherPocketsTotal, currentTotal])

  const handleSave = () => {
    if (mode === 'total') {
      reconcileBalanceToday({ totalBalance: totalAmount })
    } else {
      reconcileBalanceToday({ pocketBalances: amounts })
    }
    navigation.goBack()
  }

  const keyboardOpen = keyboardInset > 0
  const summaryLabel = mode === 'total' ? 'Cuenta operativa resultante' : 'Saldo total resultante'
  const summaryValue = mode === 'total' ? preview.nextOperating : preview.nextTotal

  return (
    <SheetFormLayout
      title="Ajustar saldo real hoy"
      subtitle={`Ajusta tu saldo inicial y reconcilia tu punto de partida (${formatSpanishDate(todayISO, 'medium')}) sin registrarlo como ingreso y sin borrar movimientos futuros.`}
      bottomInset={insets.bottom}
      keyboardInset={keyboardInset}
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
            title="Guardar saldo"
            variant="primary"
            layout={{ flex: 1 }}
            onPress={handleSave}
          />
        </View>
      }
    >
      <SegmentedControl<ReconcileMode>
        options={MODE_OPTIONS}
        value={mode}
        onChange={handleModeChange}
        fullWidth
      />

      {mode === 'total' ? (
        <MoneyInput
          label="Saldo real total disponible hoy"
          value={totalAmount}
          onChangeValue={setTotalAmount}
          initialEmptyIfZero={false}
          hint={`Mantiene tus otros bolsillos (${formatCOP(otherPocketsTotal)}) y ajusta tu Cuenta operativa.`}
        />
      ) : (
        <View layout={{ gap: spacing.md }}>
          {pockets.map((pocket) => (
            <MoneyInput
              key={pocket.id}
              label={pocketDisplayLabel(pocket)}
              value={amounts[pocket.id] ?? 0}
              onChangeValue={(value) =>
                setAmounts((previous) => ({ ...previous, [pocket.id]: value }))
              }
              initialEmptyIfZero={false}
            />
          ))}
        </View>
      )}

      {mode === 'total' && preview.nextOperating < 0 ? (
        <Card variant="warning" padding={spacing.md}>
          <Text
            color={colors.onWarningContainer}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
          >
            Este saldo total es menor que la suma de tus otros bolsillos (
            {formatCOP(otherPocketsTotal)}); tu Cuenta operativa quedará en sobregiro (
            {formatCOP(preview.nextOperating)}). Si retiraste de otro bolsillo, usa "Por bolsillo".
          </Text>
        </Card>
      ) : null}

      <Card variant="low" padding={keyboardOpen ? spacing.sm : spacing.md}>
        <View layout={{ gap: keyboardOpen ? spacing.xs : spacing.sm }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
          >
            Resumen de reconciliación
          </Text>

          {!keyboardOpen ? (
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
                fontWeight={typography.bodySm.fontWeight}
              >
                Saldo actual registrado
              </Text>
              <Text
                color={colors.onSurfaceVariant}
                font={fonts.tabularRegular}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                {formatCOP(currentTotal)}
              </Text>
            </View>
          ) : null}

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
              fontWeight={typography.bodySm.fontWeight}
            >
              {summaryLabel}
            </Text>
            <Text
              color={summaryValue < 0 ? colors.error : colors.onSurface}
              font={fonts.tabularBold}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
            >
              {formatCOP(summaryValue)}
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
              color={colors.onSurface}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
            >
              Diferencia neta hoy
            </Text>
            <Text
              color={preview.delta >= 0 ? colors.primary : colors.error}
              font={fonts.tabularBold}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
            >
              {formatCOP(preview.delta, { signed: true })}
            </Text>
          </View>
        </View>
      </Card>
    </SheetFormLayout>
  )
}
