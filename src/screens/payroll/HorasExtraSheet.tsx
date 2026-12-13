import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Button,
  Card,
  FormChapter,
  SegmentedControl,
  type SegmentedOption,
  SheetFormLayout,
  sanitizeDecimalInput,
  TextField,
} from '../../components/ui'
import type { MovementDraft } from '../../domain/chat/types'
import { formatCOP } from '../../domain/format'
import {
  calculateOvertime,
  HOUR_RATES,
  type HourKind,
  MAX_WEEKLY_EXTRA_HOURS,
  monthlyHoursForWeekly,
} from '../../domain/overtime'
import { OPERATING_POCKET_ID } from '../../domain/pockets'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { usePayCycle } from '../../state/financialSelectors'
import { usePayrollView } from '../../state/payrollSelectors'
import { useTheme } from '../../theme/tokens'
import { PayrollColumns } from './PayrollColumns'

type ScheduleValue = '42' | '44' | '46' | '47' | '48'

const SCHEDULE_OPTIONS: ReadonlyArray<SegmentedOption<ScheduleValue>> = [
  { value: '42', label: '42 h' },
  { value: '44', label: '44 h' },
  { value: '46', label: '46 h' },
  { value: '47', label: '47 h' },
  { value: '48', label: '48 h' },
]

const SHORT_LABEL: Record<HourKind, string> = {
  extra_day: 'Extra diurna',
  extra_night: 'Extra nocturna',
  sunday_day: 'Domingo o festivo diurna',
  sunday_night: 'Domingo o festivo nocturna',
  extra_sunday_day: 'Extra diurna en domingo o festivo',
  extra_sunday_night: 'Extra nocturna en domingo o festivo',
  night_surcharge: 'Recargo nocturno (jornada normal)',
}

const GROUPS: ReadonlyArray<{ title: string; helper: string; kinds: readonly HourKind[] }> = [
  {
    title: 'Horas extra',
    helper: 'Pagan la hora completa más el recargo.',
    kinds: ['extra_day', 'extra_night'],
  },
  {
    title: 'Domingo o festivo',
    helper: 'Pagan la hora completa más el 90% del dominical.',
    kinds: ['sunday_day', 'sunday_night'],
  },
  {
    title: 'Extra en domingo o festivo',
    helper: 'Suman el dominical y el recargo de hora extra.',
    kinds: ['extra_sunday_day', 'extra_sunday_night'],
  },
  {
    title: 'Recargo nocturno',
    helper: 'Solo suma el 35%: la hora ya está en tu salario.',
    kinds: ['night_surcharge'],
  },
]

const ALL_KINDS = HOUR_RATES.map((rate) => rate.kind)

function parseHours(text: string): number {
  const parsed = Number.parseFloat(text.replace(',', '.'))
  if (!Number.isFinite(parsed)) return 0
  return Math.max(0, parsed)
}

function multiplierFor(kind: HourKind): number {
  const rate = HOUR_RATES.find((item) => item.kind === kind)
  if (rate === undefined) return 0
  return rate.paysFullHour ? 1 + rate.surcharge : rate.surcharge
}

function HourField({
  kind,
  value,
  onChange,
}: {
  kind: HourKind
  value: string
  onChange: (text: string) => void
}) {
  const { colors, spacing, typography } = useTheme()
  const percent = Math.round(multiplierFor(kind) * 100)
  return (
    <View layout={{ gap: spacing.xxs }}>
      <TextField
        label={`${SHORT_LABEL[kind]} · ${percent}%`}
        value={value}
        placeholder="0"
        keyboardType="decimal"
        accessibilityLabel={`Horas de ${SHORT_LABEL[kind].toLowerCase()}`}
        onBeforeTextChange={(edit) => sanitizeDecimalInput(edit.text, edit.proposedText)}
        onChangeText={onChange}
      />
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.labelSm.fontSize}
        lineHeight={typography.labelSm.lineHeight}
      >
        {kind === 'night_surcharge'
          ? 'Solo el recargo: tu salario ya incluye la hora.'
          : 'Hora completa más el recargo.'}
      </Text>
    </View>
  )
}

export function HorasExtraSheet() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList, 'HorasExtraSheet'>>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const payroll = usePayrollView()
  const cycle = usePayCycle()
  const { colors, spacing, typography } = useTheme()

  const [salary, setSalary] = useState(() => {
    const resolved = payroll.resolution?.monthlySalary ?? 0
    if (resolved > 0) return resolved
    if (payroll.detectedMonthly > 0) return payroll.detectedMonthly
    return 0
  })
  const [schedule, setSchedule] = useState<ScheduleValue>('42')
  const [hours, setHours] = useState<Record<HourKind, string>>(
    () => Object.fromEntries(ALL_KINDS.map((kind) => [kind, ''])) as Record<HourKind, string>,
  )

  const monthlyHours = monthlyHoursForWeekly(Number(schedule))
  const numericHours = useMemo(() => {
    const result: Partial<Record<HourKind, number>> = {}
    for (const kind of ALL_KINDS) {
      const value = parseHours(hours[kind])
      if (value > 0) result[kind] = value
    }
    return result
  }, [hours])

  const result = useMemo(
    () =>
      calculateOvertime({
        monthlySalary: salary,
        monthlyHours,
        hours: numericHours,
      }),
    [monthlyHours, numericHours, salary],
  )

  const handleRegister = () => {
    if (result.total <= 0) return
    const draft: MovementDraft = {
      kind: 'income',
      title: 'Horas extra',
      amount: result.total,
      frequency: 'once',
      startDateISO: cycle.nextPaydayISO,
      pocketId: OPERATING_POCKET_ID,
      provenance: {},
      ambiguousAmount: false,
    }
    rootNavigation.navigate('MovimientoFormSheet', { draft })
  }

  return (
    <SheetFormLayout
      wide
      title="Horas extra y recargos"
      subtitle="Calcula lo que te deben pagar por trabajar de noche, en domingo o por fuera de tu jornada."
      footerPlacement="fixed"
      onClose={() => navigation.goBack()}
      footer={
        <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button title="Cerrar" variant="secondary" onPress={() => navigation.goBack()} />
          <Button
            layout={{ flex: 1 }}
            title={
              result.total > 0 ? `Registrar ${formatCOP(result.total)}` : 'Registrar como ingreso'
            }
            variant="primary"
            disabled={result.total <= 0}
            onPress={handleRegister}
          />
        </View>
      }
    >
      <PayrollColumns
        first={
          <>
            <MoneyInput
              label="Salario mensual"
              value={salary}
              onChangeValue={setSalary}
              hint="Tu salario bruto mensual, antes de deducciones."
            />

            <View layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight={typography.labelMd.fontWeight}
              >
                Jornada semanal
              </Text>
              <SegmentedControl<ScheduleValue>
                options={SCHEDULE_OPTIONS}
                value={schedule}
                onChange={setSchedule}
                fullWidth
              />
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                {`${monthlyHours} horas al mes · hora ordinaria ${formatCOP(result.ordinaryHour)}. La jornada de 42 h rige desde el 15 de julio de 2026.`}
              </Text>
            </View>

            {GROUPS.map((group) => (
              <Card
                key={group.title}
                variant="surface"
                padding={spacing.lg}
                layout={{ gap: spacing.md }}
              >
                <View layout={{ gap: spacing.xxs }}>
                  <FormChapter title={group.title} />
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.labelSm.fontSize}
                    lineHeight={typography.labelSm.lineHeight}
                  >
                    {group.helper}
                  </Text>
                </View>
                {group.kinds.map((kind) => (
                  <HourField
                    key={kind}
                    kind={kind}
                    value={hours[kind]}
                    onChange={(text) => setHours((previous) => ({ ...previous, [kind]: text }))}
                  />
                ))}
              </Card>
            ))}
          </>
        }
        second={
          <>
            {result.exceedsWeeklyCap ? (
              <Card variant="warning" padding={spacing.lg}>
                <Text
                  color={colors.onWarningContainer}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                >
                  {`Llevas ${result.extraHours} horas extra. El máximo legal es ${MAX_WEEKLY_EXTRA_HOURS} por semana (Ley 2466 de 2025).`}
                </Text>
              </Card>
            ) : null}

            <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
              <View layout={{ gap: spacing.xxs }}>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.labelSm.fontSize}
                  lineHeight={typography.labelSm.lineHeight}
                >
                  Total de estas horas
                </Text>
                <Text
                  color={colors.primary}
                  fontSize={typography.titleLg.fontSize}
                  lineHeight={typography.titleLg.lineHeight}
                  fontWeight={typography.titleLg.fontWeight}
                >
                  {formatCOP(result.total)}
                </Text>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                >
                  {result.totalHours === 0
                    ? salary <= 0
                      ? 'Escribe tu salario para calcular el pago.'
                      : 'Escribe las horas que trabajaste para ver el pago.'
                    : `${result.totalHours} horas en total. Se pagan en tu próximo pago.`}
                </Text>
              </View>

              {result.lines.map((line) => (
                <View
                  key={line.kind}
                  layout={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: spacing.sm,
                  }}
                >
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                    layout={{ flex: 1 }}
                  >
                    {`${line.hours} h · ${SHORT_LABEL[line.kind]} (${formatCOP(line.hourlyPay)}/h)`}
                  </Text>
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                    fontWeight={typography.labelMd.fontWeight}
                  >
                    {formatCOP(line.total)}
                  </Text>
                </View>
              ))}
            </Card>

            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelSm.fontSize}
              lineHeight={typography.labelSm.lineHeight}
            >
              Cálculo orientativo según el Código Sustantivo del Trabajo. El recargo nocturno solo
              suma el 35%; las horas extra y las dominicales pagan la hora completa.
            </Text>
          </>
        }
      />
    </SheetFormLayout>
  )
}
