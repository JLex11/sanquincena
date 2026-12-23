import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { Button, ProgressBar, SheetFormLayout } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type {
  PlanStackParamList,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useVehicleSummary } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { MotoAmount } from './MotoSavingsCards'
import { vehicleLabels } from './vehicleCopy'

function PlanField({ label, value }: { label: string; value: string }) {
  const { colors, spacing, typography } = useTheme()
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 30 }}>
      <Text {...typography.bodyMd} color={colors.onSurfaceVariant} layout={{ flex: 1 }}>
        {label}
      </Text>
      <Text {...typography.bodyMd} color={colors.onSurface}>
        {value}
      </Text>
    </View>
  )
}

export function MotoDetalleSheet() {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MotoDetalleSheet'>>()
  const root = useNavigation<StackNavigationProp<RootStackParamList>>()
  const {
    params: { ruleId },
  } = useRoute<ScreenRouteProp<PlanStackParamList, 'MotoDetalleSheet'>>()
  const { colors, fonts, spacing, typography } = useTheme()
  const summary = useVehicleSummary()
  const labels = vehicleLabels(summary?.vehicle.kind)
  const plan = summary?.savingsPlan
  const item = plan?.items.find((entry) => entry.ruleId === ruleId)
  const close = () => navigation.goBack()
  if (!item || !plan) {
    const title = summary?.rules.find((rule) => rule.id === ruleId)?.title
    return (
      <SheetFormLayout title={title ?? 'Detalle del pago'} onClose={close}>
        <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
          Este gasto ya no tiene pagos pendientes.
        </Text>
        <Button title={`Volver a ${labels.title}`} onPress={close} />
      </SheetFormLayout>
    )
  }
  const occurrenceKey = `${ruleId}:${item.occurrenceDateISO}`
  const progress = item.amount > 0 ? Math.min(1, item.saved / item.amount) : 1
  const ready = item.remaining === 0
  const payday = formatSpanishDate(plan.nextPaydayISO, 'short').toLowerCase()
  const configure = () => navigation.navigate('MotoAhorroSheet', { mode: 'configure', ruleId })
  const monthYear = formatSpanishDate(item.dueDateISO, 'monthYear')
    .toLowerCase()
    .replace(' ', ' de ')
  const paymentDate = `${Number(item.dueDateISO.slice(-2))} de ${monthYear}`
  const pay = () =>
    root.navigate('MarcarPagoSheet', {
      occurrenceKey,
      fallbackTitle: item.title,
      fallbackAmount: item.amount,
      fallbackDateISO: item.dueDateISO,
    })
  const shortTitle = item.title === 'SOAT' ? 'Aportar al SOAT' : 'Aportar'
  return (
    <SheetFormLayout
      title={item.title}
      onClose={close}
      showFooterDivider={false}
      footer={
        <View layout={{ gap: spacing.xs }}>
          {!ready ? (
            <Button
              title={item.goalId ? shortTitle : 'Crear meta'}
              accessibilityLabel={`${item.goalId ? 'Aportar a' : 'Crear meta para'} ${item.title}`}
              onPress={
                item.goalId
                  ? () => navigation.navigate('MotoAhorroSheet', { mode: 'contribute', ruleId })
                  : configure
              }
            />
          ) : null}
          <Button title="Registrar pago" variant={ready ? 'primary' : 'ghost'} onPress={pay} />
          <View
            layout={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              justifyContent: 'center',
              gap: spacing.xs,
            }}
          >
            {item.goalId ? (
              <>
                <Button
                  title="Ajustar ahorro"
                  variant="ghost"
                  size="sm"
                  layout={{ minHeight: 44 }}
                  onPress={configure}
                />
                <Button
                  title="Ver meta"
                  variant="ghost"
                  size="sm"
                  layout={{ minHeight: 44 }}
                  onPress={() => root.navigate('MetaFormSheet', { goalId: item.goalId })}
                />
              </>
            ) : null}
            <Button
              title="Ver movimiento"
              variant="ghost"
              size="sm"
              layout={{ minHeight: 44 }}
              onPress={() => navigation.replace('MovimientoDetalle', { occurrenceKey })}
            />
          </View>
        </View>
      }
    >
      <Text
        {...typography.bodyMd}
        color={item.overdue ? colors.error : colors.onSurfaceVariant}
      >{`${item.overdue ? 'Venció el' : 'Pago del'} ${paymentDate}`}</Text>
      <Text
        {...(formatCOP(item.amount).length > 12 ? typography.headlineLg : typography.displayLg)}
        color={colors.onSurface}
        font={fonts.tabularBold}
      >
        {formatCOP(item.amount)}
      </Text>
      <ProgressBar value={progress} height={spacing.sm} />
      <MotoAmount label={`Ahorrado · ${Math.floor(progress * 100)} %`} amount={item.saved} />
      {ready ? (
        <Text color={colors.primary} {...typography.titleLg}>
          Dinero listo
        </Text>
      ) : (
        <MotoAmount label="Te faltan" amount={item.remaining} strong />
      )}
      <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Text {...typography.headlineMd} color={colors.onSurface} layout={{ flex: 1 }}>
          Plan de ahorro
        </Text>
        <Button
          title="Editar gasto"
          variant="ghost"
          layout={{ paddingHorizontal: 0, minHeight: 44 }}
          onPress={() => root.navigate('MovimientoFormSheet', { ruleId })}
        />
      </View>
      <PlanField
        label="Tener listo el"
        value={formatSpanishDate(item.targetDateISO).toLowerCase()}
      />
      {!ready ? (
        <>
          <PlanField
            label={plan.estimated ? 'Cobros estimados' : 'Cobros disponibles'}
            value={String(item.paydaysRemaining)}
          />
          {item.immediate > 0 ? (
            <MotoAmount label="Completar hoy" amount={item.immediate} strong />
          ) : item.nextContribution > 0 ? (
            <MotoAmount label={`Aporte del ${payday}`} amount={item.nextContribution} strong />
          ) : (
            <Text color={colors.primary} {...typography.titleMd}>
              Aporte de hoy cubierto
            </Text>
          )}
          {!item.goalId ? (
            <Text color={colors.onSurfaceVariant} {...typography.bodySm}>
              Esta estimación aún no tiene una meta vinculada.
            </Text>
          ) : null}
        </>
      ) : null}
    </SheetFormLayout>
  )
}
