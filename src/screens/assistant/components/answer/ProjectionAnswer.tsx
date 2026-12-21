import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useCallback, useMemo, useRef, useState } from 'react'
import { Icon } from '../../../../assets/icons'
import { AmountSlider, Button } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { ChatAnswer } from '../../../../domain/chat/query/types'
import { formatCOP, formatSpanishDate } from '../../../../domain/format'
import { hapticSelection } from '../../../../native/haptics'
import { useTheme } from '../../../../theme/tokens'
import {
  AnswerAmount,
  AnswerDivider,
  AnswerFooter,
  AnswerFrame,
  MetricGridCell,
} from './answerParts'
import { useAnswerPulseEnabled } from './MetricAnswer'
import { ProjectionSparkline } from './ProjectionSparkline'
import {
  projectionFloorPresets,
  simulateProjectionScenario,
  suggestedProjectionPurchaseMax,
} from './projectionSparklineGeometry'

type ProjectionAnswerData = Extract<ChatAnswer, { kind: 'projection' }>

export interface ProjectionAnswerProps {
  answer: ProjectionAnswerData
  readOnly?: boolean
}

export function ProjectionAnswer({ answer, readOnly = false }: ProjectionAnswerProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const summaryRef = useRef<ViewRef | null>(null)
  const amountRef = useRef<ViewRef | null>(null)
  const pulseEnabled = useAnswerPulseEnabled()

  const baseFloor =
    answer.floor !== undefined && Number.isFinite(answer.floor) && answer.floor >= 0
      ? Math.round(answer.floor)
      : 0
  const [simulatorOpen, setSimulatorOpen] = useState(false)
  const [purchaseAmount, setPurchaseAmount] = useState(0)
  const [committedPurchase, setCommittedPurchase] = useState(0)
  // Last preview of the active slider gesture. The release can land in the
  // same frame as the final drag move, when AmountSlider reports the previous
  // frame's value; the last preview is the one the user saw on screen.
  const purchasePreviewRef = useRef<number | null>(null)
  const [floor, setFloor] = useState(baseFloor)
  const [selectedDateISO, setSelectedDateISO] = useState<string | undefined>(undefined)
  // Chart taps and drag-scrub tick only when the inspected day changes.
  const selectedDateRef = useRef<string | undefined>(undefined)
  const selectPoint = useCallback((next?: string) => {
    if ((next ?? undefined) === (selectedDateRef.current ?? undefined)) return
    hapticSelection()
    selectedDateRef.current = next
    setSelectedDateISO(next)
  }, [])

  const canSimulate = !readOnly && answer.points.length > 0
  const isModified = committedPurchase > 0 || floor !== baseFloor
  const floorPresets = useMemo(() => projectionFloorPresets(baseFloor), [baseFloor])
  const suggestedMax = useMemo(() => suggestedProjectionPurchaseMax(answer.points), [answer.points])
  // The slider is a preview: chart and totals follow the committed value and
  // settle when the drag ends (AmountSlider onChangeEnd).
  const simulated = useMemo(
    () => simulateProjectionScenario(answer.points, committedPurchase, floor),
    [answer.points, committedPurchase, floor],
  )

  const activePoints = simulated?.points ?? answer.points
  const endBalance = simulated && isModified ? simulated.endBalance : answer.endBalance
  const lowest = simulated && isModified ? simulated.lowest : answer.lowest
  const breaches = simulated && isModified ? simulated.breaches : answer.breaches

  const selectedPoint = selectedDateISO
    ? activePoints.find((point) => point.dateISO === selectedDateISO)
    : undefined

  const displayedAmount = selectedPoint ? selectedPoint.total : endBalance
  const displayedDateISO = selectedPoint ? selectedPoint.dateISO : answer.endDateISO
  const displayedLabel = formatCOP(displayedAmount)
  const displayedDateLabel = formatSpanishDate(displayedDateISO, 'medium')
  const lowestLabel = formatCOP(lowest.total)
  const lowestDateLabel = formatSpanishDate(lowest.dateISO, 'medium')

  const { useValuePulse } =
    require('../../../../components/ui/useValuePulse') as typeof import('../../../../components/ui/useValuePulse')
  useValuePulse(amountRef, {
    value:
      committedPurchase === purchaseAmount
        ? `${selectedDateISO ?? 'end'}|${committedPurchase}|${floor}`
        : undefined,
    enabled: pulseEnabled,
  })
  useAccessibility(
    summaryRef,
    `${answer.title}. Saldo proyectado al ${displayedDateLabel}: ${displayedLabel}. Punto más bajo: ${lowestLabel} el ${lowestDateLabel}.`,
    'text',
    true,
    false,
    () => {},
  )

  // Slider and chart settle on the same number: the last preview when the
  // gesture just ended, or the reported value for typed/restored amounts.
  const commitPurchase = (value: number) => {
    const final = purchasePreviewRef.current ?? value
    purchasePreviewRef.current = null
    setPurchaseAmount(final)
    setCommittedPurchase(final)
  }

  const selectFloor = (next: number) => {
    setFloor(next)
    setCommittedPurchase(purchaseAmount)
  }

  const resetSimulator = () => {
    purchasePreviewRef.current = null
    setPurchaseAmount(0)
    setCommittedPurchase(0)
    setFloor(baseFloor)
  }

  return (
    <AnswerFrame title={answer.title} headerRef={summaryRef}>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: spacing.sm,
        }}
      >
        <View layout={{ gap: spacing.xxs, flex: 1, flexShrink: 1 }}>
          <Text {...typography.labelMd} color={colors.onSurfaceVariant} numberOfLines={1}>
            {selectedPoint
              ? `Saldo el ${displayedDateLabel}`
              : `Saldo proyectado al ${displayedDateLabel}`}
          </Text>
          <View ref={amountRef} layout={{ alignSelf: 'flex-start' }}>
            <AnswerAmount label={displayedLabel} negative={displayedAmount < 0} />
          </View>
        </View>
        {selectedPoint ? (
          <Button
            variant="ghost"
            size="sm"
            title="Ver cierre"
            accessibilityLabel="Volver al saldo proyectado final"
            onPress={() => selectPoint(undefined)}
            layout={{ flexShrink: 0 }}
          />
        ) : null}
      </View>

      <ProjectionSparkline
        points={activePoints}
        floor={floor}
        selectedDateISO={selectedDateISO}
        onSelectPoint={answer.points.length > 0 ? selectPoint : undefined}
      />

      {answer.points.length > 1 && !selectedPoint ? (
        <Text {...typography.labelSm} color={colors.onSurfaceVariant}>
          Toca o desliza una barra para ver ese día.
        </Text>
      ) : null}

      <AnswerDivider />

      <View layout={{ flexDirection: 'row', gap: spacing.lg }}>
        <MetricGridCell
          label="Punto más bajo"
          value={lowestLabel}
          tone={lowest.total < 0 ? 'negative' : 'default'}
          caption={lowestDateLabel}
        />
        <MetricGridCell
          label="Bajo el piso"
          value={breaches === 0 ? '0 días' : breaches === 1 ? '1 día' : `${breaches} días`}
          tone={breaches > 0 ? 'negative' : 'positive'}
          tabular={false}
          caption={floor > 0 ? `Piso ${formatCOP(floor)}` : undefined}
        />
      </View>

      {breaches > 0 ? (
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: spacing.sm,
            padding: spacing.md,
          }}
          style={{ background: colors.warningContainer, cornerRadius: radii.md }}
        >
          <Icon
            name="alert"
            resizeMode="contain"
            layout={{ width: 16, height: 16, marginTop: 1 }}
            style={{ tintColor: colors.onWarningContainer }}
          />
          <Text
            color={colors.onWarningContainer}
            {...typography.bodySm}
            numberOfLines={3}
            layout={{ flexShrink: 1 }}
          >
            {breaches === 1
              ? 'El saldo queda 1 día por debajo del piso.'
              : `El saldo queda ${breaches} días por debajo del piso.`}
          </Text>
        </View>
      ) : null}

      {canSimulate ? (
        <View layout={{ gap: spacing.sm }}>
          <AnswerFooter>
            <Button
              variant="ghost"
              size="sm"
              title={simulatorOpen ? 'Ocultar simulador' : 'Simular compra o piso'}
              accessibilityLabel={
                simulatorOpen
                  ? 'Ocultar simulador de compra y piso'
                  : 'Simular una compra puntual o ajustar el piso de liquidez'
              }
              onPress={() => setSimulatorOpen((value) => !value)}
            />
          </AnswerFooter>

          {simulatorOpen ? (
            <View
              layout={{ gap: spacing.md, padding: spacing.md }}
              style={{ background: colors.surfaceContainerLow, cornerRadius: radii.md }}
            >
              <AmountSlider
                label="Compra puntual hipotética"
                value={purchaseAmount}
                suggestedMax={suggestedMax}
                onChange={(value) => {
                  purchasePreviewRef.current = value
                  setPurchaseAmount(value)
                }}
                onChangeEnd={commitPurchase}
              />

              <View layout={{ gap: spacing.xs }}>
                <Text {...typography.labelMd} color={colors.onSurfaceVariant} numberOfLines={1}>
                  Piso mínimo a conservar
                </Text>
                <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
                  {floorPresets.map((preset) => (
                    <Button
                      key={preset.label}
                      variant={floor === preset.amount ? 'tonal' : 'subtle'}
                      size="sm"
                      title={preset.label}
                      accessibilityLabel={`Usar piso ${preset.label}: ${formatCOP(preset.amount)}`}
                      onPress={() => selectFloor(preset.amount)}
                      layout={{ flex: 1 }}
                    />
                  ))}
                </View>
              </View>

              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing.sm,
                }}
              >
                <Text
                  {...typography.bodySm}
                  color={colors.onSurfaceVariant}
                  numberOfLines={2}
                  layout={{ flex: 1, flexShrink: 1 }}
                >
                  Simulación · No modifica tu proyección.
                </Text>
                {isModified ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    title="Restablecer"
                    accessibilityLabel="Restablecer simulación de proyección"
                    onPress={resetSimulator}
                    layout={{ flexShrink: 0 }}
                  />
                ) : null}
              </View>
            </View>
          ) : null}
        </View>
      ) : null}
    </AnswerFrame>
  )
}
