import { Text, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { Icon } from '../../assets/icons'
import { Badge, Button, Card, EmptyStateCard, SheetFormLayout } from '../../components/ui'
import { formatPayrollReceiptText, type PayrollRunLine } from '../../domain/businessPayroll/run'
import { PAYROLL_NOVELTY_LABELS } from '../../domain/businessPayroll/types'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { hapticNotification } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useBusinessPayrollSummary } from '../../state/businessPayrollSelectors'
import { useFinancialActions, useProfileName } from '../../state/financialSelectors'
import { copyTextToClipboard } from '../../state/pocketQrFiles'
import { useTheme } from '../../theme/tokens'

export interface CorridaNominaSheetProps {
  navigation: StackNavigationProp<RootStackParamList, 'CorridaNominaSheet'>
  route: ScreenRouteProp<RootStackParamList, 'CorridaNominaSheet'>
}

export function CorridaNominaSheet({ navigation }: CorridaNominaSheetProps) {
  const { currentPeriod, run } = useBusinessPayrollSummary()
  const {
    payEmployeePayroll,
    payPendingPayrollBatch,
    reverseEmployeePayroll,
    removePayrollNovelty,
  } = useFinancialActions()
  const businessName = useProfileName()
  const { colors, spacing, typography, fonts } = useTheme()
  const [notice, setNotice] = useState<{ message: string; isError?: boolean } | undefined>()
  const [confirmUndoId, setConfirmUndoId] = useState<string | undefined>()

  const handlePayOne = (line: PayrollRunLine) => {
    const result = payEmployeePayroll({
      employeeId: line.employee.id,
      period: line.period,
      pocketId: line.employee.pocketId,
    })
    if (!result.ok) {
      setNotice({ message: result.error, isError: true })
      return
    }
    hapticNotification('success')
    setNotice({ message: `Pago registrado para ${line.employee.name}.` })
  }

  const handlePayBatch = () => {
    const result = payPendingPayrollBatch({ period: currentPeriod })
    if (!result.ok) {
      setNotice({ message: result.error, isError: true })
      return
    }
    hapticNotification('success')
    setNotice({
      message:
        result.paidCount === 1
          ? '1 pago registrado.'
          : `${result.paidCount} pagos registrados en el historial.`,
    })
  }

  const handleUndo = (line: PayrollRunLine) => {
    if (!line.paidPayment) return
    if (confirmUndoId !== line.paidPayment.id) {
      setConfirmUndoId(line.paidPayment.id)
      return
    }
    setConfirmUndoId(undefined)
    const result = reverseEmployeePayroll(line.paidPayment.id)
    if (!result.ok) {
      setNotice({ message: result.error, isError: true })
      return
    }
    setNotice({ message: `Se deshizo el pago de ${line.employee.name}.` })
  }

  const handleCopy = async (line: PayrollRunLine) => {
    const text = formatPayrollReceiptText(line, line.period.label, businessName)
    const ok = await copyTextToClipboard(text)
    setNotice({
      message: ok
        ? `Comprobante de ${line.employee.name} copiado.`
        : 'No se pudo copiar al portapapeles.',
      isError: !ok,
    })
  }

  return (
    <SheetFormLayout
      title={currentPeriod.label}
      onClose={() => navigation.goBack()}
      footerPlacement="fixed"
      footer={
        <Button
          title={
            run.pendingCount > 0 ? `Pagar pendientes (${formatCOP(run.totalPendingNet)})` : 'Listo'
          }
          fullWidth
          onPress={run.pendingCount > 0 ? handlePayBatch : () => navigation.goBack()}
        />
      }
    >
      <View layout={{ gap: spacing.lg }}>
        <View layout={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md }}>
          <View layout={{ gap: spacing.xxs }}>
            <Text {...typography.labelSm} color={colors.onSurfaceVariant}>
              Fecha de pago
            </Text>
            <Text {...typography.titleMd} color={colors.onSurface}>
              {formatSpanishDate(currentPeriod.payDateISO, 'medium')}
            </Text>
          </View>
          <View layout={{ alignItems: 'flex-end', gap: spacing.xxs }}>
            <Text {...typography.labelSm} color={colors.onSurfaceVariant}>
              Total periodo
            </Text>
            <Text {...typography.titleMd} color={colors.onSurface} font={fonts.tabularBold}>
              {formatCOP(run.totalNet)}
            </Text>
          </View>
        </View>

        {notice ? (
          <Card variant={notice.isError ? 'warning' : 'container'} padding={spacing.sm}>
            <Text {...typography.bodySm} color={colors.onSurface}>
              {notice.message}
            </Text>
          </Card>
        ) : null}

        {run.lines.length === 0 ? (
          <EmptyStateCard
            icon={
              <Icon
                name="briefcase"
                layout={{ width: 24, height: 24 }}
                style={{ tintColor: colors.primary }}
              />
            }
            title="No hay personas activas"
            description="Agrega empleados o contratistas para calcular la nómina de este periodo."
            primaryAction={{
              label: 'Agregar persona',
              onPress: () => navigation.navigate('EmpleadoFormSheet', {}),
            }}
          />
        ) : (
          <View layout={{ gap: spacing.md }}>
            {run.lines.map((line) => (
              <Card key={line.employee.id} variant="container" padding={spacing.md}>
                <View layout={{ gap: spacing.sm }}>
                  <View
                    layout={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: spacing.sm,
                    }}
                  >
                    <View layout={{ flex: 1, gap: spacing.xxs }}>
                      <Text {...typography.titleLg} color={colors.onSurface} numberOfLines={1}>
                        {line.employee.name}
                      </Text>
                      <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                        Base {formatCOP(line.baseSalary)}
                        {line.transportAllowance > 0
                          ? ` + Transp. ${formatCOP(line.transportAllowance)}`
                          : ''}
                        {line.legalDeductions > 0
                          ? ` − Salud y pensión ${formatCOP(line.legalDeductions)}`
                          : ''}
                      </Text>
                    </View>
                    <Badge
                      label={line.isPaid ? 'Pagado' : 'Pendiente'}
                      tone={line.isPaid ? 'positive' : 'neutral'}
                    />
                  </View>

                  {line.novelties.length > 0 ? (
                    <View layout={{ gap: spacing.xs }}>
                      {line.novelties.map((nov) => {
                        const positive =
                          nov.kind === 'overtime' ||
                          nov.kind === 'bonus' ||
                          nov.kind === 'commission'
                        return (
                          <View
                            key={nov.id}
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
                              layout={{ flex: 1 }}
                            >
                              {PAYROLL_NOVELTY_LABELS[nov.kind]}
                              {nov.note ? ` · ${nov.note}` : ''}:{' '}
                              {formatCOP(positive ? nov.amount : -nov.amount, { signed: true })}
                            </Text>
                            {!line.isPaid ? (
                              <Button
                                title="Quitar"
                                variant="ghost"
                                size="sm"
                                layout={{ minHeight: 44 }}
                                onPress={() => {
                                  const res = removePayrollNovelty(nov.id)
                                  if (!res.ok) setNotice({ message: res.error, isError: true })
                                }}
                              />
                            ) : null}
                          </View>
                        )
                      })}
                    </View>
                  ) : null}

                  <View
                    layout={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: spacing.sm,
                    }}
                  >
                    <Text
                      {...typography.headlineMd}
                      color={colors.onSurface}
                      font={fonts.tabularBold}
                    >
                      {formatCOP(line.paidPayment ? line.paidPayment.netPaid : line.netPay)}
                    </Text>
                    <View layout={{ flexDirection: 'row', gap: spacing.xs }}>
                      {line.isPaid ? (
                        <>
                          <Button
                            title="Colilla"
                            accessibilityLabel={`Copiar colilla de ${line.employee.name}`}
                            variant="secondary"
                            size="sm"
                            onPress={() => {
                              setConfirmUndoId(undefined)
                              void handleCopy(line)
                            }}
                          />
                          <Button
                            title={
                              confirmUndoId === line.paidPayment?.id ? '¿Confirmar?' : 'Deshacer'
                            }
                            accessibilityLabel={
                              confirmUndoId === line.paidPayment?.id
                                ? `Confirmar deshacer pago de ${line.employee.name}`
                                : `Deshacer pago de ${line.employee.name}`
                            }
                            variant={confirmUndoId === line.paidPayment?.id ? 'tonal' : 'ghost'}
                            size="sm"
                            onPress={() => handleUndo(line)}
                          />
                        </>
                      ) : (
                        <>
                          <Button
                            title="Novedad"
                            variant="secondary"
                            size="sm"
                            onPress={() =>
                              navigation.navigate('NovedadNominaSheet', {
                                employeeId: line.employee.id,
                                periodKey: line.period.periodKey,
                              })
                            }
                          />
                          <Button title="Pagar" size="sm" onPress={() => handlePayOne(line)} />
                        </>
                      )}
                    </View>
                  </View>
                </View>
              </Card>
            ))}
          </View>
        )}
      </View>
    </SheetFormLayout>
  )
}
