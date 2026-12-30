import { BackupFiles } from 'app-backupfiles'
import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useRef, useState } from 'react'
import { describeBackupFileError } from '../../components/backupError'
import {
  Button,
  Card,
  InlineNotice,
  type InlineNoticeTone,
  SegmentedControl,
  type SegmentedOption,
  SheetFormLayout,
} from '../../components/ui'
import { buildAnnualSummary } from '../../domain/annualSummary'
import { buildBusinessYearCsv, computeBusinessYearSummary } from '../../domain/businessSummary'
import { exportMovementsCsv } from '../../domain/csvExport'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { hapticNotification } from '../../native/haptics'
import type { PlanStackParamList, StackNavigationProp } from '../../navigation/types'
import { useFinancialState, useProfileName, useTodayISO } from '../../state/financialSelectors'
import { useProfileRegistry } from '../../state/ProfileStore'
import { useTheme } from '../../theme/tokens'

function SummaryRow({
  label,
  detail,
  value,
  tone,
  divider = true,
}: {
  label: string
  detail?: string
  value: string
  tone?: 'primary' | 'positive' | 'error'
  divider?: boolean
}) {
  const { colors, fonts, fontScale, spacing, typography } = useTheme()
  const valueColor =
    tone === 'error'
      ? colors.error
      : tone === 'positive'
        ? colors.positive
        : tone === 'primary'
          ? colors.primary
          : colors.onSurface

  return (
    <View>
      <View
        layout={{
          flexDirection: fontScale > 1.3 ? 'column' : 'row',
          alignItems: fontScale > 1.3 ? 'flex-start' : 'center',
          justifyContent: 'space-between',
          gap: spacing.xs,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.md,
        }}
      >
        <View layout={{ flexShrink: 1, gap: spacing.xxs }}>
          <Text {...typography.bodyMd} color={colors.onSurface} numberOfLines={2}>
            {label}
          </Text>
          {detail !== undefined ? (
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              {detail}
            </Text>
          ) : null}
        </View>
        <Text
          {...typography.titleMd}
          font={fonts.tabularBold}
          color={valueColor}
          textAlign={fontScale > 1.3 ? 'start' : 'end'}
        >
          {value}
        </Text>
      </View>
      {divider ? (
        <View
          layout={{ height: 1, marginHorizontal: spacing.lg }}
          style={{ background: colors.outlineVariant }}
        />
      ) : null}
    </View>
  )
}

export function ResumenAnualSheet() {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'ResumenAnualSheet'>>()
  const state = useFinancialState()
  const { isBusiness } = useProfileRegistry()
  const profileName = useProfileName()
  const todayISO = useTodayISO()
  const { colors, fonts, fontScale, spacing, typography } = useTheme()

  const defaultYear = useMemo(() => {
    const parsed = Number.parseInt(todayISO.slice(0, 4), 10)
    return Number.isInteger(parsed) && parsed >= 1900 ? parsed : new Date().getFullYear()
  }, [todayISO])

  const [selectedYear, setSelectedYear] = useState<number>(defaultYear)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ tone: InlineNoticeTone; message: string } | null>(null)
  const locked = useRef(false)
  const files = useRef<BackupFiles | null>(null)

  const summary = useMemo(() => buildAnnualSummary(state, selectedYear), [state, selectedYear])
  const businessYear = useMemo(
    () => (isBusiness ? computeBusinessYearSummary(state, selectedYear) : undefined),
    [isBusiness, state, selectedYear],
  )
  const availableYears = businessYear?.availableYears ?? summary.availableYears
  const activeYear = businessYear?.year ?? summary.year

  const yearOptions: ReadonlyArray<SegmentedOption<string>> = useMemo(
    () => availableYears.map((year) => ({ value: String(year), label: String(year) })),
    [availableYears],
  )

  const netLabel = formatCOP(businessYear ? businessYear.operatingMargin : summary.netFlowCop, {
    signed: true,
  })
  const scaledLength = netLabel.length * fontScale

  const getFiles = () => {
    if (files.current === null) files.current = new BackupFiles()
    return files.current
  }

  const handleSelectYear = (year: number) => {
    setSelectedYear(year)
    setNotice(null)
  }

  const exportYearCsv = async () => {
    if (locked.current) return
    if (businessYear) {
      if (businessYear.movementCount === 0) {
        setNotice({
          tone: 'neutral',
          message: `No hay movimientos registrados en ${businessYear.year} para exportar.`,
        })
        return
      }
      locked.current = true
      setBusy(true)
      setNotice(null)
      try {
        const backupFiles = getFiles()
        if (typeof backupFiles.exportCsv !== 'function') {
          hapticNotification('error')
          setNotice({ tone: 'error', message: 'Actualiza la app para guardar archivos CSV.' })
          return
        }
        const { csv, suggestedFileName } = buildBusinessYearCsv(businessYear, {
          businessName: profileName,
        })
        const saved = await backupFiles.exportCsv(csv, suggestedFileName)
        if (saved) hapticNotification('success')
        setNotice({
          tone: saved ? 'success' : 'neutral',
          message: saved
            ? `P&G anual ${businessYear.year} guardado en CSV.`
            : 'Exportación CSV cancelada.',
        })
      } catch (cause) {
        hapticNotification('error')
        setNotice({ tone: 'error', message: describeBackupFileError(cause, 'write') })
      } finally {
        locked.current = false
        setBusy(false)
      }
      return
    }
    const result = exportMovementsCsv(state, todayISO, { year: summary.year })
    if (result.rowCount === 0) {
      setNotice({
        tone: 'neutral',
        message: `No hay movimientos registrados en ${summary.year} para exportar.`,
      })
      return
    }
    locked.current = true
    setBusy(true)
    setNotice(null)
    try {
      const backupFiles = getFiles()
      if (typeof backupFiles.exportCsv !== 'function') {
        hapticNotification('error')
        setNotice({
          tone: 'error',
          message: 'Actualiza la app para guardar archivos CSV.',
        })
        return
      }
      const saved = await backupFiles.exportCsv(result.csv, result.suggestedFileName)
      const countLabel = result.rowCount === 1 ? '1 movimiento' : `${result.rowCount} movimientos`
      if (saved) hapticNotification('success')
      setNotice({
        tone: saved ? 'success' : 'neutral',
        message: saved
          ? `Archivo CSV de ${summary.year} guardado (${countLabel}).`
          : 'Exportación CSV cancelada.',
      })
    } catch (cause) {
      hapticNotification('error')
      setNotice({
        tone: 'error',
        message: describeBackupFileError(cause, 'write'),
      })
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  const movementRows: Array<{
    key: string
    label: string
    value: string
    tone?: 'primary' | 'error'
  }> = [
    {
      key: 'income',
      label: 'Ingresos',
      value: formatCOP(summary.totalIncomeCop),
      tone: summary.totalIncomeCop > 0 ? 'primary' : undefined,
    },
    {
      key: 'expense',
      label: 'Gastos',
      value: formatCOP(summary.totalExpenseCop),
    },
    {
      key: 'yield',
      label: 'Rendimientos',
      value: formatCOP(summary.yieldEarnedCop),
      tone: summary.yieldEarnedCop > 0 ? 'primary' : undefined,
    },
    {
      key: 'debts',
      label: 'Abonos a deudas',
      value: formatCOP(summary.debtPaymentsCop),
    },
    ...(summary.receivablesCollectedCop > 0
      ? [
          {
            key: 'receivables',
            label: 'Cobros recibidos',
            value: formatCOP(summary.receivablesCollectedCop),
            tone: 'primary' as const,
          },
        ]
      : []),
  ]

  const referenceRows: Array<{
    key: string
    label: string
    detail?: string
    value: string
  }> = [
    {
      key: 'pockets',
      label: 'Saldo actual en bolsillos',
      value: formatCOP(summary.totalPocketBalanceCop),
    },
    ...(summary.estimatedAnnualWithholdingCop > 0
      ? [
          {
            key: 'withholding',
            label: 'Retención anual estimada',
            detail: 'Según tu configuración laboral',
            value: formatCOP(summary.estimatedAnnualWithholdingCop),
          },
        ]
      : []),
  ]

  const businessRows: Array<{
    key: string
    label: string
    value: string
    tone?: 'primary' | 'positive' | 'error'
  }> = businessYear
    ? [
        {
          key: 'income',
          label: 'Ingresos',
          value: formatCOP(businessYear.income),
          tone: businessYear.income > 0 ? 'positive' : undefined,
        },
        {
          key: 'expense',
          label: 'Gastos',
          value: formatCOP(businessYear.expense),
        },
        ...(businessYear.payrollExpense > 0
          ? [
              {
                key: 'payroll',
                label: 'Nómina pagada',
                value: formatCOP(businessYear.payrollExpense),
              },
            ]
          : []),
        ...(businessYear.ownerDraws > 0
          ? [
              {
                key: 'ownerDraws',
                label: 'Retiros del dueño',
                value: formatCOP(businessYear.ownerDraws),
              },
            ]
          : []),
      ]
    : []

  if (businessYear) {
    return (
      <SheetFormLayout
        wide
        title="P&G anual del negocio"
        subtitle={yearOptions.length <= 1 ? `Año ${businessYear.year}` : undefined}
        onClose={() => navigation.goBack()}
        footer={
          <View layout={{ gap: spacing.sm }}>
            {notice ? <InlineNotice tone={notice.tone} message={notice.message} /> : null}
            <Button
              title="Exportar P&G anual (CSV)"
              accessibilityLabel={`Exportar P&G anual de ${businessYear.year} a CSV`}
              variant="primary"
              fullWidth
              disabled={busy}
              onPress={exportYearCsv}
            />
          </View>
        }
      >
        {yearOptions.length > 1 ? (
          yearOptions.length <= 4 ? (
            <SegmentedControl<string>
              options={yearOptions}
              value={String(activeYear)}
              onChange={(value) => handleSelectYear(Number(value))}
              fullWidth
              variant="tonal"
            />
          ) : (
            <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
              {availableYears.map((year) => {
                const active = year === activeYear
                return (
                  <Button
                    key={year}
                    title={String(year)}
                    size="sm"
                    variant={active ? 'tonal' : 'subtle'}
                    accessibilityLabel={`Ver P&G del año ${year}${active ? ', seleccionado' : ''}`}
                    onPress={() => handleSelectYear(year)}
                  />
                )
              })}
            </View>
          )
        ) : null}

        <View layout={{ alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.sm }}>
          <Text {...typography.labelLg} color={colors.onSurfaceVariant} textAlign="center">
            {`Resultado operativo ${businessYear.year}`}
          </Text>
          <Text
            {...(scaledLength > 13 ? typography.headlineLg : typography.displayLg)}
            font={fonts.tabularBold}
            color={
              businessYear.operatingMargin < 0
                ? colors.error
                : businessYear.operatingMargin > 0
                  ? colors.positive
                  : colors.onSurface
            }
            textAlign="center"
          >
            {netLabel}
          </Text>
          <Text {...typography.bodySm} color={colors.onSurfaceVariant} textAlign="center">
            {businessYear.movementCount === 0
              ? `Sin movimientos registrados en ${businessYear.year}`
              : `${businessYear.marginPct !== null ? `${businessYear.marginPct}% margen · ` : ''}${
                  businessYear.movementCount === 1
                    ? '1 movimiento'
                    : `${businessYear.movementCount} movimientos`
                }`}
          </Text>
        </View>

        <View layout={{ gap: spacing.xs }}>
          <Text {...typography.labelLg} color={colors.onSurfaceVariant}>
            Resumen del año
          </Text>
          <Card variant="low" padding={0}>
            {businessRows.map((row, index) => (
              <SummaryRow
                key={row.key}
                label={row.label}
                value={row.value}
                tone={row.tone}
                divider={index < businessRows.length - 1}
              />
            ))}
          </Card>
        </View>

        {businessYear.months.length > 0 ? (
          <View layout={{ gap: spacing.xs }}>
            <Text {...typography.labelLg} color={colors.onSurfaceVariant}>
              Mes a mes
            </Text>
            <Card variant="low" padding={0}>
              {businessYear.months.map((month, index) => {
                let label = month.monthKey
                try {
                  label = formatSpanishDate(`${month.monthKey}-01`, 'monthYear')
                } catch {
                  // Keep YYYY-MM fallback.
                }
                return (
                  <SummaryRow
                    key={month.monthKey}
                    label={label}
                    detail={`Ingresos ${formatCOP(month.income)} · Gastos ${formatCOP(month.expense)}`}
                    value={formatCOP(month.operatingMargin, { signed: true })}
                    tone={
                      month.operatingMargin < 0
                        ? 'error'
                        : month.operatingMargin > 0
                          ? 'positive'
                          : undefined
                    }
                    divider={index < businessYear.months.length - 1}
                  />
                )
              })}
            </Card>
          </View>
        ) : null}

        {businessYear.byCategory.length > 0 ? (
          <View layout={{ gap: spacing.xs }}>
            <Text {...typography.labelLg} color={colors.onSurfaceVariant}>
              Desglose anual por categoría
            </Text>
            <Card variant="low" padding={0}>
              {businessYear.byCategory.map((item, index) => (
                <SummaryRow
                  key={`${item.kind}:${item.category}`}
                  label={item.category}
                  detail={item.kind === 'income' ? 'Ingreso' : 'Gasto'}
                  value={formatCOP(item.amount)}
                  tone={item.kind === 'income' ? 'positive' : undefined}
                  divider={index < businessYear.byCategory.length - 1}
                />
              ))}
            </Card>
          </View>
        ) : null}

        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          Resumen informativo para compartir con tu contador; no constituye asesoría tributaria.
        </Text>
      </SheetFormLayout>
    )
  }

  return (
    <SheetFormLayout
      wide
      title="Resumen anual"
      subtitle={yearOptions.length <= 1 ? `Año ${summary.year}` : undefined}
      onClose={() => navigation.goBack()}
      footer={
        <View layout={{ gap: spacing.sm }}>
          {notice ? <InlineNotice tone={notice.tone} message={notice.message} /> : null}
          <Button
            title="Exportar año a CSV"
            accessibilityLabel={`Exportar movimientos de ${summary.year} a CSV`}
            variant="primary"
            fullWidth
            disabled={busy}
            onPress={exportYearCsv}
          />
        </View>
      }
    >
      {yearOptions.length > 1 ? (
        yearOptions.length <= 4 ? (
          <SegmentedControl<string>
            options={yearOptions}
            value={String(summary.year)}
            onChange={(value) => handleSelectYear(Number(value))}
            fullWidth
            variant="tonal"
          />
        ) : (
          <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
            {summary.availableYears.map((year) => {
              const active = year === summary.year
              return (
                <Button
                  key={year}
                  title={String(year)}
                  size="sm"
                  variant={active ? 'tonal' : 'subtle'}
                  accessibilityLabel={`Ver resumen del año ${year}${active ? ', seleccionado' : ''}`}
                  onPress={() => handleSelectYear(year)}
                />
              )
            })}
          </View>
        )
      ) : null}

      <View layout={{ alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.sm }}>
        <Text {...typography.labelLg} color={colors.onSurfaceVariant} textAlign="center">
          {`Flujo neto ${summary.year}`}
        </Text>
        <Text
          {...(scaledLength > 13 ? typography.headlineLg : typography.displayLg)}
          font={fonts.tabularBold}
          color={
            summary.netFlowCop < 0
              ? colors.error
              : summary.netFlowCop > 0
                ? colors.primary
                : colors.onSurface
          }
          textAlign="center"
        >
          {netLabel}
        </Text>
        <Text {...typography.bodySm} color={colors.onSurfaceVariant} textAlign="center">
          {summary.movementCount === 0
            ? `Sin movimientos registrados en ${summary.year}`
            : summary.movementCount === 1
              ? '1 movimiento registrado'
              : `${summary.movementCount} movimientos registrados`}
        </Text>
      </View>

      <View layout={{ gap: spacing.xs }}>
        <Text {...typography.labelLg} color={colors.onSurfaceVariant}>
          Movimientos del año
        </Text>
        <Card variant="low" padding={0}>
          {movementRows.map((row, index) => (
            <SummaryRow
              key={row.key}
              label={row.label}
              value={row.value}
              tone={row.tone}
              divider={index < movementRows.length - 1}
            />
          ))}
        </Card>
      </View>

      <View layout={{ gap: spacing.xs }}>
        <Text {...typography.labelLg} color={colors.onSurfaceVariant}>
          Saldos y referencia
        </Text>
        <Card variant="low" padding={0}>
          {referenceRows.map((row, index) => (
            <SummaryRow
              key={row.key}
              label={row.label}
              detail={row.detail}
              value={row.value}
              divider={index < referenceRows.length - 1}
            />
          ))}
        </Card>
      </View>

      {summary.topExpenseCategories.length > 0 ? (
        <View layout={{ gap: spacing.xs }}>
          <Text {...typography.labelLg} color={colors.onSurfaceVariant}>
            Principales categorías de gasto
          </Text>
          <Card variant="low" padding={0}>
            {summary.topExpenseCategories.map((item, index) => (
              <SummaryRow
                key={item.categoryId}
                label={item.categoryId || 'Sin categoría'}
                detail={item.count === 1 ? '1 movimiento' : `${item.count} movimientos`}
                value={formatCOP(item.totalCop)}
                divider={index < summary.topExpenseCategories.length - 1}
              />
            ))}
          </Card>
        </View>
      ) : null}

      <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
        Resumen informativo para organizar tu declaración de renta; no constituye asesoría
        tributaria.
      </Text>
    </SheetFormLayout>
  )
}
