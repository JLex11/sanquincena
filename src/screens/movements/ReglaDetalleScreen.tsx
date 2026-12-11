import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useCallback, useLayoutEffect } from 'react'
import {
  Badge,
  Button,
  Card,
  EmptyStateCard,
  getFloatingBottomContentOffset,
} from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { describeRuleSchedule, frequencyLabel } from '../../domain/frequency'
import { pocketName } from '../../domain/pockets'
import type {
  PlataStackParamList,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialState, useProjection, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'

export interface ReglaDetalleScreenProps {
  navigation?: StackNavigationProp<PlataStackParamList, 'ReglaDetalle'>
  route?: ScreenRouteProp<PlataStackParamList, 'ReglaDetalle'>
}

interface DetailRowProps {
  label: string
  value: string
  isLast?: boolean
}

function DetailRow({ label, value, isLast = false }: DetailRowProps) {
  const { colors, spacing, typography } = useTheme()

  return (
    <View>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingVertical: spacing.md,
          gap: spacing.md,
        }}
      >
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
          fontWeight={typography.bodyMd.fontWeight}
        >
          {label}
        </Text>
        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          textAlign="end"
          layout={{ flexShrink: 1 }}
        >
          {value}
        </Text>
      </View>
      {!isLast ? (
        <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
      ) : null}
    </View>
  )
}

export function ReglaDetalleScreen({
  navigation: propNavigation,
  route: propRoute,
}: ReglaDetalleScreenProps) {
  const hookNavigation = useNavigation<StackNavigationProp<PlataStackParamList, 'ReglaDetalle'>>()
  const hookRoute = useRoute<ScreenRouteProp<PlataStackParamList, 'ReglaDetalle'>>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const navigation = propNavigation ?? hookNavigation
  const route = propRoute ?? hookRoute

  const { ruleId } = route.params
  const insets = useSafeAreaInsets()
  const { colors, radii, spacing, typography, fonts } = useTheme()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const fullYearProjection = useProjection('year')

  const rule = state.rules.find((r) => r.id === ruleId)

  useLayoutEffect(() => {
    navigation.setOptions({
      title: rule ? rule.title : 'Detalle del movimiento',
    })
  }, [navigation, rule])

  const handleEdit = useCallback(() => {
    if (!rule) return
    rootNavigation.navigate('MovimientoFormSheet', { ruleId: rule.id })
  }, [rootNavigation, rule])

  if (!rule) {
    return (
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        layout={{ flex: 1 }}
        style={{ background: colors.background }}
      >
        <ScrollViewContent
          layout={{
            paddingHorizontal: spacing.pageMargin,
            paddingTop: spacing.xl,
            paddingBottom: insets.bottom + spacing.xl,
          }}
        >
          <EmptyStateCard
            title="Movimiento no encontrado"
            description="Esta regla ya no está en tu lista de ingresos y gastos."
            primaryAction={{
              label: 'Volver',
              onPress: () => navigation.goBack(),
            }}
          />
        </ScrollViewContent>
      </ScrollView>
    )
  }

  const signedAmount = formatCOP(rule.kind === 'income' ? rule.amount : -rule.amount, {
    signed: true,
  })

  let nextOccurrenceISO: string | undefined
  if (rule.active) {
    for (const event of fullYearProjection.timelineEvents) {
      if (event.ruleId !== rule.id || event.dateISO < todayISO) continue
      if (nextOccurrenceISO === undefined || event.dateISO < nextOccurrenceISO) {
        nextOccurrenceISO = event.dateISO
      }
    }
  }

  const detailRows: DetailRowProps[] = [
    { label: 'Categoría', value: rule.category },
    { label: 'Bolsillo', value: pocketName(state, rule.pocketId) },
    { label: 'Frecuencia', value: frequencyLabel(rule.frequency) },
  ]
  if (rule.frequency !== 'once') {
    detailRows.push({
      label: 'Fecha de inicio',
      value: formatSpanishDate(rule.startDateISO, 'medium'),
    })
  }
  if (rule.endDateISO) {
    detailRows.push({
      label: 'Fecha de fin',
      value: formatSpanishDate(rule.endDateISO, 'medium'),
    })
  }
  if (nextOccurrenceISO) {
    detailRows.push({
      label: 'Próxima ocurrencia',
      value: formatSpanishDate(nextOccurrenceISO, 'medium'),
    })
  }

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      layout={{ flex: 1 }}
      style={{ background: colors.background }}
    >
      <ScrollViewContent
        layout={{
          paddingHorizontal: spacing.pageMargin,
          paddingTop: spacing.lg,
          paddingBottom: getFloatingBottomContentOffset(insets.bottom),
          gap: spacing.lg,
        }}
      >
        <View
          layout={{
            padding: spacing.lg,
            gap: spacing.md,
          }}
          style={{
            background: colors.surface,
            cornerRadius: radii.lg,
          }}
        >
          <View
            layout={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: spacing.xs,
            }}
          >
            <Badge
              label={rule.kind === 'income' ? 'Ingreso' : 'Gasto'}
              tone={rule.kind === 'income' ? 'primary' : 'neutral'}
            />
            <Badge label={rule.category} tone="neutral" />
            {!rule.active ? <Badge label="Inactivo" tone="warning" /> : null}
          </View>

          <View layout={{ gap: spacing.xs }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.headlineMd.fontSize}
              lineHeight={typography.headlineMd.lineHeight}
              fontWeight={typography.headlineMd.fontWeight}
            >
              {rule.title}
            </Text>
            <Text
              color={rule.kind === 'income' ? colors.primary : colors.onSurface}
              font={fonts.tabularBold}
              fontSize={typography.displayLgMobile.fontSize}
              lineHeight={typography.displayLgMobile.lineHeight}
            >
              {signedAmount}
            </Text>
          </View>

          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
            fontWeight={typography.bodyMd.fontWeight}
          >
            {describeRuleSchedule(rule)}
          </Text>
        </View>

        <Card variant="surface" padding={spacing.lg}>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            layout={{ marginBottom: spacing.xs }}
          >
            Desglose del movimiento
          </Text>
          {detailRows.map((row, idx) => (
            <DetailRow
              key={row.label}
              label={row.label}
              value={row.value}
              isLast={idx === detailRows.length - 1}
            />
          ))}
        </Card>

        <Button title="Editar movimiento" variant="primary" fullWidth onPress={handleEdit} />
      </ScrollViewContent>
    </ScrollView>
  )
}
