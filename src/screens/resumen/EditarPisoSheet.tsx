import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useRef, useState } from 'react'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import { Button, Card, SheetFormLayout } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { ResumenStackParamList, StackNavigationProp } from '../../navigation/types'
import {
  useFinancialActions,
  useFinancialState,
  useProjection,
} from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { useSheetDraft } from '../useSheetDraft'

const FLOOR_PRESETS = [0, 500_000, 1_000_000, 2_000_000, 5_000_000] as const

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
      setSubmitted(true)
      floorRef.current?.focus()
      return
    }
    setLiquidityFloor(Math.max(0, Math.round(floorAmount)))
    clearDraft()
    navigation.goBack()
  }

  return (
    <SheetFormLayout
      title="Piso mínimo de liquidez"
      subtitle="Define el saldo mínimo que quieres proteger durante tu proyección."
      onClose={close}
      recovery={recovery}
      footer={
        <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button title="Cancelar" variant="secondary" layout={{ flex: 1 }} onPress={close} />
          <Button
            title="Guardar piso"
            variant="primary"
            layout={{ flex: 1 }}
            onPress={handleSave}
          />
        </View>
      }
    >
      <View layout={{ gap: spacing.sm }}>
        <MoneyInput
          ref={floorRef}
          onEmptyChange={setEmpty}
          error={submitted && empty ? 'Escribe el piso o elige «Sin piso».' : undefined}
          label="Umbral mínimo de liquidez *"
          value={floorAmount}
          onChangeValue={setFloorAmount}
          initialEmptyIfZero={empty}
          hint="Usa $0 para desactivar las alertas de piso mínimo."
        />
        <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
          {FLOOR_PRESETS.map((preset) => {
            const active = !empty && floorAmount === preset
            const label = preset === 0 ? 'Sin piso' : formatCOP(preset, { compact: true })
            return (
              <Button
                key={preset}
                title={label}
                size="sm"
                layout={{ minWidth: 44, paddingHorizontal: spacing.sm }}
                variant={active ? 'tonal' : 'subtle'}
                accessibilityLabel={`${preset === 0 ? label : formatCOP(preset)}${active ? ', seleccionado' : ''}`}
                onPress={() => {
                  floorRef.current?.setAmount(preset)
                  setEmpty(false)
                  setFloorAmount(preset)
                }}
              />
            )
          })}
        </View>
      </View>

      {!empty ? (
        <Card variant={impactPreview.breachDays > 0 ? 'warning' : 'low'} padding={spacing.md}>
          <View layout={{ gap: spacing.xs }}>
            <Text
              color={impactPreview.breachDays > 0 ? colors.onWarningContainer : colors.onSurface}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
            >
              {floorAmount <= 0
                ? 'Sin piso: no se marca ningún día.'
                : impactPreview.breachDays > 0
                  ? `${impactPreview.breachDays} día${impactPreview.breachDays > 1 ? 's' : ''} bajo este piso`
                  : 'Tu curva actual respeta este piso'}
            </Text>

            {floorAmount > 0 && impactPreview.lowest ? (
              <Text
                color={
                  impactPreview.breachDays > 0 ? colors.onWarningContainer : colors.onSurfaceVariant
                }
                font={fonts.tabularRegular}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                {impactPreview.firstBreachDate
                  ? `Primer cruce: ${formatSpanishDate(impactPreview.firstBreachDate, 'medium')} · Mínimo: ${formatCOP(impactPreview.lowest.total)}`
                  : `Mínimo proyectado: ${formatCOP(impactPreview.lowest.total)} (${formatSpanishDate(impactPreview.lowest.dateISO, 'short')})`}
              </Text>
            ) : null}
          </View>
        </Card>
      ) : null}
    </SheetFormLayout>
  )
}
