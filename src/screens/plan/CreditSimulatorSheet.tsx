import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Button,
  SegmentedControl,
  type SegmentedOption,
  SheetFormLayout,
  sanitizeDecimalInput,
  TextField,
} from '../../components/ui'
import {
  type CreditOfferInput,
  type CreditOfferResult,
  compareCreditOffers,
} from '../../domain/creditSimulator'
import { formatCOP } from '../../domain/format'
import type {
  PlanStackParamList,
  RootStackParamList,
  StackNavigationProp,
} from '../../navigation/types'
import { useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { SimulationColumns } from './SimulationColumns'

type TermOption = '6' | '12' | '24' | '36' | '48' | '60'
type OfferSlot = 'a' | 'b'

const TERM_OPTIONS: ReadonlyArray<SegmentedOption<TermOption>> = [
  { value: '6', label: '6' },
  { value: '12', label: '12' },
  { value: '24', label: '24' },
  { value: '36', label: '36' },
  { value: '48', label: '48' },
  { value: '60', label: '60' },
]

const DEFAULT_TERM: TermOption = '12'
const MAX_ANNUAL_RATE_PERCENT = 1000

/** Parses the on-screen percentage into the decimal E.A. rate used by the domain. */
function parseRatePercent(text: string): number | null {
  const trimmed = text.trim()
  if (trimmed === '') return null
  const parsed = Number.parseFloat(trimmed.replace(',', '.'))
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_ANNUAL_RATE_PERCENT) return null
  return parsed / 100
}

import { PlanAmount, PlanLine } from '../../components/ui/PlanSummary'

function OfferFields({
  slot,
  name,
  rate,
  onName,
  onRate,
}: {
  slot: string
  name: string
  rate: string
  onName: (s: string) => void
  onRate: (s: string) => void
}) {
  const { colors, spacing, typography } = useTheme()
  return (
    <View layout={{ gap: spacing.sm }}>
      <Text {...typography.titleMd} color={colors.onSurface}>
        Oferta {slot}
      </Text>
      <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
        <TextField
          layout={{ flex: 1 }}
          label="Nombre"
          placeholder="Ej. Banco"
          value={name}
          accessibilityLabel={`Nombre oferta ${slot}`}
          onChangeText={onName}
        />
        <TextField
          layout={{ flex: 1 }}
          label="Tasa E.A."
          suffix="%"
          keyboardType="decimal"
          value={rate}
          accessibilityLabel={`Tasa efectiva anual oferta ${slot}`}
          onBeforeTextChange={(edit) => sanitizeDecimalInput(edit.text, edit.proposedText)}
          onChangeText={onRate}
          error={rate.trim() && parseRatePercent(rate) === null ? 'Entre 0 y 1000 %' : undefined}
        />
      </View>
    </View>
  )
}
export function CreditSimulatorSheet() {
  const navigation =
    useNavigation<StackNavigationProp<PlanStackParamList, 'CreditSimulatorSheet'>>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const todayISO = useTodayISO()
  const { colors, fonts, spacing, typography } = useTheme()

  const [principal, setPrincipal] = useState(0)
  const [termMonths, setTermMonths] = useState<TermOption>(DEFAULT_TERM)
  const [nameA, setNameA] = useState('')
  const [rateTextA, setRateTextA] = useState('')
  const [nameB, setNameB] = useState('')
  const [rateTextB, setRateTextB] = useState('')

  const analysisEnabled = principal > 0
  const rateA = parseRatePercent(rateTextA)
  const rateB = parseRatePercent(rateTextB)

  const comparison = useMemo(() => {
    const slots: OfferSlot[] = []
    const inputs: CreditOfferInput[] = []
    if (rateA !== null) {
      slots.push('a')
      inputs.push({
        name: nameA.trim() || 'Oferta A',
        principal,
        annualRateEA: rateA,
        termMonths: Number(termMonths),
      })
    }
    if (rateB !== null) {
      slots.push('b')
      inputs.push({
        name: nameB.trim() || 'Oferta B',
        principal,
        annualRateEA: rateB,
        termMonths: Number(termMonths),
      })
    }
    return { ...compareCreditOffers(inputs), slots }
  }, [nameA, nameB, principal, rateA, rateB, termMonths])

  const resultFor = (slot: OfferSlot): CreditOfferResult | undefined => {
    const index = comparison.slots.indexOf(slot)
    return index >= 0 ? comparison.offers[index] : undefined
  }

  const cheapestSlot =
    comparison.cheapestIndex !== null ? (comparison.slots[comparison.cheapestIndex] ?? null) : null
  const cheapestResult =
    comparison.cheapestIndex !== null ? comparison.offers[comparison.cheapestIndex] : undefined
  const canUseCheapest = analysisEnabled && cheapestResult !== undefined

  const handleUseCheapest = () => {
    if (cheapestResult === undefined) return
    rootNavigation.navigate('DeudaFormSheet', {
      prefill: {
        name: cheapestResult.name,
        balance: cheapestResult.principal,
        monthlyPayment: cheapestResult.monthlyPayment,
        annualRateEA: cheapestResult.annualRateEA,
      },
    })
  }

  const handleSeeCashFlowImpact = () => {
    if (cheapestResult === undefined) return
    navigation.navigate('WhatIfSheet', {
      intent: 'financing',
      prefill: {
        newDebt: {
          name: cheapestResult.name,
          principal: cheapestResult.principal,
          annualRateEA: cheapestResult.annualRateEA,
          termMonths: Number(termMonths),
          startDateISO: todayISO,
        },
      },
    })
  }

  const [editTerm, setEditTerm] = useState(false)
  const [editing, setEditing] = useState(true)
  const a = resultFor('a')
  const b = resultFor('b')
  const rows = [
    ['Condiciones', nameA.trim() || 'Oferta A', nameB.trim() || 'Oferta B'],
    ['Tasa E.A.', rateA !== null ? `${rateTextA} %` : '—', rateB !== null ? `${rateTextB} %` : '—'],
    ['Cuota mensual', a ? formatCOP(a.monthlyPayment) : '—', b ? formatCOP(b.monthlyPayment) : '—'],
    ['Intereses', a ? formatCOP(a.totalInterest) : '—', b ? formatCOP(b.totalInterest) : '—'],
    ['Total', a ? formatCOP(a.totalPaid) : '—', b ? formatCOP(b.totalPaid) : '—'],
  ] as const
  const winner = canUseCheapest && comparison.savings > 0 ? cheapestSlot : null
  return (
    <SheetFormLayout
      wide
      title="Simular crédito"
      onClose={() => navigation.goBack()}
      footer={
        <Button
          fullWidth
          title={
            cheapestSlot === 'b'
              ? 'Elegir oferta B'
              : cheapestSlot === 'a'
                ? 'Elegir oferta A'
                : 'Elegir oferta'
          }
          disabled={!canUseCheapest}
          onPress={handleUseCheapest}
        />
      }
    >
      <PlanAmount
        label={
          winner
            ? `Ahorrarías con la oferta ${winner.toUpperCase()}`
            : canUseCheapest
              ? 'Cuota mensual'
              : 'Ahorro estimado'
        }
        value={
          winner
            ? formatCOP(comparison.savings)
            : canUseCheapest
              ? formatCOP(cheapestResult.monthlyPayment)
              : '—'
        }
        hint={
          canUseCheapest
            ? a && b && !winner
              ? 'Las dos ofertas cuestan lo mismo.'
              : undefined
            : 'Ingresa el monto y las tasas para comparar.'
        }
      />
      <View layout={{ gap: spacing.sm }}>
        <SimulationColumns
          first={
            <>
              <MoneyInput
                label="¿Cuánto necesitas?"
                value={principal}
                onChangeValue={setPrincipal}
              />
              <PlanLine
                title="Plazo"
                icon="calendar"
                value={`${termMonths} meses`}
                onPress={() => setEditTerm(!editTerm)}
                expanded={editTerm}
              />
              {editTerm ? (
                <SegmentedControl
                  fullWidth
                  variant="inset"
                  options={TERM_OPTIONS}
                  value={termMonths}
                  onChange={(v) => {
                    setTermMonths(v)
                    setEditTerm(false)
                  }}
                />
              ) : null}
              <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
              {canUseCheapest
                ? rows.map(([label, valueA, valueB]) => (
                    <View key={label}>
                      {label === 'Total' ? (
                        <View
                          layout={{ height: 1 }}
                          style={{ background: colors.outlineVariant }}
                        />
                      ) : null}
                      <View
                        layout={{
                          flexDirection: 'row',
                          minHeight: 40,
                          alignItems: 'center',
                          gap: spacing.xs,
                        }}
                      >
                        <Text
                          {...typography.bodySm}
                          color={colors.onSurfaceVariant}
                          layout={{ flex: 1 }}
                        >
                          {label}
                        </Text>
                        <Text
                          {...typography.labelMd}
                          font={
                            label === 'Condiciones'
                              ? undefined
                              : label === 'Total'
                                ? fonts.tabularBold
                                : fonts.tabularRegular
                          }
                          color={winner === 'a' ? colors.primary : colors.onSurface}
                          textAlign="end"
                          layout={{ flex: 1 }}
                        >
                          {valueA}
                        </Text>
                        <Text
                          {...typography.labelMd}
                          font={
                            label === 'Condiciones'
                              ? undefined
                              : label === 'Total'
                                ? fonts.tabularBold
                                : fonts.tabularRegular
                          }
                          color={winner === 'b' ? colors.primary : colors.onSurface}
                          textAlign="end"
                          layout={{ flex: 1 }}
                        >
                          {valueB}
                        </Text>
                      </View>
                    </View>
                  ))
                : null}
            </>
          }
          second={
            <>
              <PlanLine
                icon="edit"
                title={editing ? 'Ocultar ofertas' : 'Editar ofertas'}
                onPress={() => setEditing(!editing)}
                expanded={editing}
              />
              {editing ? (
                <>
                  <OfferFields
                    slot="A"
                    name={nameA}
                    rate={rateTextA}
                    onName={setNameA}
                    onRate={setRateTextA}
                  />
                  <OfferFields
                    slot="B"
                    name={nameB}
                    rate={rateTextB}
                    onName={setNameB}
                    onRate={setRateTextB}
                  />
                </>
              ) : null}
              <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                La simulación usa cuota fija. Al elegir una oferta se abre el formulario de deuda.
                Solo se registra cuando la guardas.
              </Text>
              {canUseCheapest ? (
                <Button
                  title="Ver impacto en mi flujo"
                  variant="tonal"
                  fullWidth
                  onPress={handleSeeCashFlowImpact}
                />
              ) : null}
            </>
          }
        />
      </View>
    </SheetFormLayout>
  )
}
