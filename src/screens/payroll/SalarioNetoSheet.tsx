import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { Badge, Button, Card, EmptyStateCard, SheetFormLayout } from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import { formatCOP } from '../../domain/format'
import { estimateMonthlyWithholding } from '../../domain/payroll/calculate'
import { hapticNotification } from '../../native/haptics'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { useFinancialActions } from '../../state/financialSelectors'
import { usePayrollView } from '../../state/payrollSelectors'
import { useTheme } from '../../theme/tokens'
import { PayrollColumns } from './PayrollColumns'

function Row({
  label,
  value,
  strong = false,
  negative = false,
}: {
  label: string
  value: string
  strong?: boolean
  negative?: boolean
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  const { adaptive } = useAdaptiveLayout()
  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.md,
        paddingVertical: spacing.xs,
      }}
    >
      <Text
        color={strong ? colors.onSurface : colors.onSurfaceVariant}
        fontSize={strong ? typography.titleMd.fontSize : typography.bodySm.fontSize}
        lineHeight={strong ? typography.titleMd.lineHeight : typography.bodySm.lineHeight}
        fontWeight={strong ? typography.titleMd.fontWeight : typography.bodySm.fontWeight}
        numberOfLines={adaptive ? undefined : 1}
        layout={adaptive ? { flexShrink: 1 } : undefined}
      >
        {label}
      </Text>
      <Text
        color={negative ? colors.error : colors.onSurface}
        font={strong ? fonts.tabularBold : undefined}
        fontSize={strong ? typography.titleLg.fontSize : typography.bodySm.fontSize}
        lineHeight={strong ? typography.titleLg.lineHeight : typography.bodySm.lineHeight}
        fontWeight={strong ? undefined : typography.bodySm.fontWeight}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  )
}

export function SalarioNetoSheet() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const view = usePayrollView()
  const { savePayroll } = useFinancialActions()
  const { colors, spacing, typography } = useTheme()
  const [showUvtEstimate, setShowUvtEstimate] = useState(false)
  const [appliedEstimate, setAppliedEstimate] = useState(false)

  if (!view.isConfigured || !view.calculation) {
    return (
      <SheetFormLayout title="Salario neto" onClose={() => navigation.goBack()}>
        <EmptyStateCard
          title="Sin salario configurado"
          description="Configura tus prestaciones para ver el desglose de tu salario."
          primaryAction={{
            label: 'Configurar',
            onPress: () => navigation.navigate('PrestacionesConfigSheet', { firstRun: true }),
          }}
        />
      </SheetFormLayout>
    )
  }

  const net = view.calculation.netSalary
  const mandatoryContributions = net.health + net.pension + net.fsp
  const uvtEstimate = estimateMonthlyWithholding(
    net.gross + net.variable,
    view.calculation.parameters.uvt,
    mandatoryContributions,
  )
  const applyEstimate = () => {
    if (!view.profile) return
    savePayroll({
      ...view.profile,
      monthlyWithholding: uvtEstimate.estimatedMonthlyCop,
    })
    setAppliedEstimate(true)
    hapticNotification('success')
  }
  return (
    <SheetFormLayout
      wide
      title="Salario neto"
      subtitle={`Estimación mensual · ${view.calculation.currentYear}`}
      onClose={() => navigation.goBack()}
      footer={
        <Button title="Cerrar" variant="secondary" fullWidth onPress={() => navigation.goBack()} />
      }
    >
      <PayrollColumns
        first={
          <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.sm }}>
            <Row label="Salario bruto" value={formatCOP(net.gross)} />
            {net.variable > 0 ? (
              <Row label="Pago variable promedio" value={formatCOP(net.variable)} />
            ) : null}
            <Row label="Auxilio de transporte" value={formatCOP(net.transportAllowance)} />
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <Row label="IBC (salud y pensión)" value={formatCOP(net.ibc)} />
            {net.cappedIbc ? (
              <Badge label="IBC topado a 25 SMMLV" tone="neutral" size="sm" />
            ) : null}
            <Row label="Salud (4%)" value={formatCOP(-net.health)} negative={net.health > 0} />
            <Row label="Pensión (4%)" value={formatCOP(-net.pension)} negative={net.pension > 0} />
            <Row
              label={`FSP (${Number((net.fspRate * 100).toFixed(1))
                .toString()
                .replace('.', ',')}%)`}
              value={formatCOP(-net.fsp)}
              negative={net.fsp > 0}
            />
            <Row
              label="Retención en la fuente"
              value={formatCOP(-net.withholding)}
              negative={net.withholding > 0}
            />
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <Row label="Neto estimado" value={formatCOP(net.net)} strong />
          </Card>
        }
        second={
          <>
            <View layout={{ gap: spacing.sm }}>
              <Button
                title={
                  showUvtEstimate ? 'Ocultar estimación UVT' : 'Estimar con tabla UVT (Art. 383)'
                }
                variant="secondary"
                fullWidth
                onPress={() => {
                  setAppliedEstimate(false)
                  setShowUvtEstimate((open) => !open)
                }}
              />
              {showUvtEstimate ? (
                <Card variant="low" padding={spacing.md} layout={{ gap: spacing.xs }}>
                  <Row
                    label="Base gravable mensual"
                    value={formatCOP(uvtEstimate.monthlyTaxableCop)}
                  />
                  <Row label="Base en UVT" value={`${uvtEstimate.taxableUvt.toFixed(1)} UVT`} />
                  <Row label="Tramo Art. 383" value={uvtEstimate.bracketLabel} />
                  <Row
                    label="Retención estimada"
                    value={formatCOP(uvtEstimate.estimatedMonthlyCop)}
                    strong
                  />
                  {view.profile && uvtEstimate.estimatedMonthlyCop !== net.withholding ? (
                    <Button
                      title={appliedEstimate ? 'Estimación aplicada' : 'Aplicar estimación'}
                      variant="tonal"
                      fullWidth
                      onPress={applyEstimate}
                    />
                  ) : null}
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.labelSm.fontSize}
                    lineHeight={typography.labelSm.lineHeight}
                    fontWeight={typography.labelSm.fontWeight}
                  >
                    {`Referencia informativa según tabla UVT (${view.calculation.currentYear}, Art. 383 E.T.) con renta exenta laboral del 25 %. No reemplaza el cálculo de tu empleador ni constituye asesoría tributaria.`}
                  </Text>
                </Card>
              ) : null}
            </View>
            {net.withholding === 0 ? (
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                No incluye retención en la fuente. Si la conoces, agrégala en la configuración para
                acercar el neto a tu descuento real.
              </Text>
            ) : null}
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelSm.fontSize}
              lineHeight={typography.labelSm.lineHeight}
              fontWeight={typography.labelSm.fontWeight}
            >
              Estimación con salud 4 %, pensión 4 % y FSP por tramos. Tu nómina puede incluir otros
              descuentos.
            </Text>
          </>
        }
      />
    </SheetFormLayout>
  )
}
