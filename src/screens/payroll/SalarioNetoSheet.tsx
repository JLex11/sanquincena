import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { Badge, Button, Card, EmptyStateCard, SheetFormLayout } from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import { formatCOP } from '../../domain/format'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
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
  const { colors, spacing, typography } = useTheme()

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
