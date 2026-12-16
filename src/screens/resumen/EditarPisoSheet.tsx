import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useRef, useState } from 'react'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import { Button, Card, SheetFormLayout } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { hapticNotification } from '../../native/haptics'
import type { ResumenStackParamList, StackNavigationProp } from '../../navigation/types'
import {
  useFinancialActions,
  useFinancialState,
  useProjection,
} from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { useSheetDraft } from '../useSheetDraft'

export function EditarPisoSheet() {
  const state = useFinancialState()
  const projection = useProjection()
  const { setLiquidityFloor } = useFinancialActions()
  const { colors, fonts, spacing, typography } = useTheme()
  const navigation = useNavigation<StackNavigationProp<ResumenStackParamList, 'EditarPisoSheet'>>()

  const [floorAmount, setFloorAmount] = useState<number>(() =>
    Math.max(0, Math.round(state.liquidityFloor)),
  )
  const floorRef = useRef<MoneyInputHandle>(null)
  const [empty, setEmpty] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const close = () => navigation.goBack()
  const { recovery, clearDraft } = useSheetDraft(
    'liquidity-floor',
    { floorAmount, empty },
    (saved) => {
      setFloorAmount(saved.floorAmount)
      setEmpty(saved.empty)
      setSubmitted(false)
    },
  )

  const impactPreview = useMemo(() => {
    if (floorAmount <= 0) {
      return {
        breachDays: 0,
        firstBreachDate: null as string | null,
        lowest: projection.lowestPoint,
      }
    }
    let breachDays = 0
    let firstBreachDate: string | null = null
    for (const pt of projection.points) {
      if (pt.total < floorAmount) {
        breachDays++
        if (firstBreachDate === null) {
          firstBreachDate = pt.dateISO
        }
      }
    }
    return {
      breachDays,
      firstBreachDate,
      lowest: projection.lowestPoint,
    }
  }, [floorAmount, projection.points, projection.lowestPoint])

  const handleSave = () => {
    if (empty) {
      hapticNotification('warning')
      setSubmitted(true)
      floorRef.current?.focus()
      return
    }
    setLiquidityFloor(Math.max(0, Math.round(floorAmount)))
    hapticNotification('success')
    clearDraft()
    navigation.goBack()
  }

  return (
    <SheetFormLayout
      title="Colchón"
      subtitle="Este dinero se descuenta de lo que puedes gastar."
      onClose={close}
      recovery={recovery}
      footer={
        <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button title="Cancelar" variant="secondary" layout={{ flex: 1 }} onPress={close} />
          <Button title="Guardar" variant="primary" layout={{ flex: 1 }} onPress={handleSave} />
        </View>
      }
    >
      <View layout={{ gap: spacing.sm }}>
        <MoneyInput
          ref={floorRef}
          onEmptyChange={setEmpty}
          error={
            submitted && empty ? 'Escribe un monto o ingresa $0 para quitar el colchón.' : undefined
          }
          label="¿Cuánto quieres reservar?"
          value={floorAmount}
          onChangeValue={setFloorAmount}
          initialEmptyIfZero={empty}
        />
        {state.liquidityFloor > 0 && (empty || floorAmount > 0) ? (
          <Button
            title="Quitar colchón"
            variant="ghost"
            onPress={() => {
              floorRef.current?.setAmount(0)
              setEmpty(false)
              setFloorAmount(0)
            }}
          />
        ) : null}
      </View>

      {!empty && floorAmount > 0 && impactPreview.lowest && !projection.error ? (
        <Card variant={impactPreview.breachDays > 0 ? 'warning' : 'low'} padding={spacing.md}>
          <View layout={{ gap: spacing.xs }}>
            <Text
              color={impactPreview.breachDays > 0 ? colors.onWarningContainer : colors.onSurface}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
            >
              {impactPreview.breachDays > 0
                ? `Tu saldo bajaría del colchón durante ${impactPreview.breachDays} día${impactPreview.breachDays > 1 ? 's' : ''}`
                : 'Tu saldo cubriría el colchón'}
            </Text>

            <Text
              color={
                impactPreview.breachDays > 0 ? colors.onWarningContainer : colors.onSurfaceVariant
              }
              font={fonts.tabularRegular}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
            >
              {impactPreview.firstBreachDate
                ? `Por primera vez el ${formatSpanishDate(impactPreview.firstBreachDate)} · Mínimo de ${formatCOP(impactPreview.lowest.total)}`
                : `Saldo más bajo de ${formatCOP(impactPreview.lowest.total)} el ${formatSpanishDate(impactPreview.lowest.dateISO)}`}
            </Text>
          </View>
        </Card>
      ) : null}
    </SheetFormLayout>
  )
}
