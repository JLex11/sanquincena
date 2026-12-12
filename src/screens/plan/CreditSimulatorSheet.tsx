import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Badge,
  Button,
  Card,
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
import { useTheme } from '../../theme/tokens'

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

function Stat({ label, value }: { label: string; value: string }) {
  const { colors, fonts, spacing, typography } = useTheme()
  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.sm,
      }}
    >
      <Text color={colors.onSurfaceVariant} {...typography.bodySm} layout={{ flexShrink: 1 }}>
        {label}
      </Text>
      <Text
        color={colors.onSurface}
        font={fonts.tabularBold}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
      >
        {value}
      </Text>
    </View>
  )
}

function OfferCard({
  title,
  name,
  rateText,
  onChangeName,
  onChangeRate,
  result,
  isCheapest,
  analysisEnabled,
}: {
  title: string
  name: string
  rateText: string
  onChangeName: (value: string) => void
  onChangeRate: (value: string) => void
  result: CreditOfferResult | undefined
  isCheapest: boolean
  analysisEnabled: boolean
}) {
  const { colors, spacing, typography } = useTheme()
  const rateInvalid = rateText.trim() !== '' && parseRatePercent(rateText) === null
  const rateMissing = rateText.trim() === ''

  return (
    <Card variant="low" padding={spacing.lg} layout={{ gap: spacing.md }}>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        }}
      >
        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          numberOfLines={1}
          layout={{ flexShrink: 1 }}
        >
          {title}
        </Text>
        {isCheapest ? <Badge label="Más barata" tone="primary" size="sm" /> : null}
      </View>

      <TextField
        label="Nombre"
        value={name}
        placeholder="Ej. Banco"
        accessibilityLabel={`Nombre de la ${title.toLowerCase()}`}
        onChangeText={onChangeName}
      />

      <TextField
        label="Tasa efectiva anual"
        value={rateText}
        placeholder="Ej. 26,8"
        keyboardType="decimal"
        suffix="% E.A."
        accessibilityLabel={`Tasa efectiva anual de la ${title.toLowerCase()}`}
        onBeforeTextChange={(edit) => sanitizeDecimalInput(edit.text, edit.proposedText)}
        onChangeText={onChangeRate}
        error={rateInvalid ? 'Ingresa una tasa entre 0 y 1000% E.A.' : undefined}
      />

      {analysisEnabled && result !== undefined ? (
        <View layout={{ gap: spacing.xs }}>
          <Stat label="Cuota mensual" value={formatCOP(result.monthlyPayment)} />
          <Stat label="Total a pagar" value={formatCOP(result.totalPaid)} />
          <Stat label="Intereses" value={formatCOP(result.totalInterest)} />
        </View>
      ) : !analysisEnabled || rateMissing ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
        >
          {analysisEnabled
            ? 'Ingresa la tasa E.A. para ver la cuota de esta oferta.'
            : 'Escribe el monto para ver la cuota.'}
        </Text>
      ) : null}
    </Card>
  )
}

export function CreditSimulatorSheet() {
  const navigation =
    useNavigation<StackNavigationProp<PlanStackParamList, 'CreditSimulatorSheet'>>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { colors, spacing, typography } = useTheme()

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
      },
    })
  }

  return (
    <SheetFormLayout
      title="Simular crédito"
      subtitle="Compara dos ofertas y mira cuánto pagarías al mes."
      onClose={() => navigation.goBack()}
      footer={
        <View layout={{ gap: spacing.sm }}>
          {!canUseCheapest ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
            >
              {analysisEnabled
                ? 'Ingresa una tasa E.A. válida en al menos una oferta.'
                : 'Ingresa cuánto necesitas.'}
            </Text>
          ) : null}
          <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
            <Button title="Cerrar" variant="secondary" onPress={() => navigation.goBack()} />
            <Button
              layout={{ flex: 1, paddingHorizontal: spacing.sm }}
              title={
                comparison.savings > 0
                  ? 'Usar oferta más barata'
                  : cheapestSlot === 'b'
                    ? 'Usar oferta B'
                    : cheapestSlot === 'a'
                      ? 'Usar oferta A'
                      : 'Usar oferta'
              }
              variant="primary"
              disabled={!canUseCheapest}
              onPress={handleUseCheapest}
            />
          </View>
        </View>
      }
    >
      <View layout={{ gap: spacing.lg }}>
        <MoneyInput
          label="¿Cuánto necesitas? *"
          value={principal}
          onChangeValue={setPrincipal}
          hint="El monto que te prestarían, en pesos."
        />

        <View layout={{ gap: spacing.sm }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
          >
            Plazo en meses
          </Text>
          <SegmentedControl<TermOption>
            options={TERM_OPTIONS}
            value={termMonths}
            onChange={setTermMonths}
            fullWidth
          />
        </View>

        <OfferCard
          title="Oferta A"
          name={nameA}
          rateText={rateTextA}
          onChangeName={setNameA}
          onChangeRate={setRateTextA}
          result={resultFor('a')}
          isCheapest={comparison.savings > 0 && cheapestSlot === 'a'}
          analysisEnabled={analysisEnabled}
        />

        <OfferCard
          title="Oferta B"
          name={nameB}
          rateText={rateTextB}
          onChangeName={setNameB}
          onChangeRate={setRateTextB}
          result={resultFor('b')}
          isCheapest={comparison.savings > 0 && cheapestSlot === 'b'}
          analysisEnabled={analysisEnabled}
        />

        {analysisEnabled && comparison.savings > 0 ? (
          <Card variant="surface" padding={spacing.md}>
            <Text
              color={colors.primary}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              fontWeight={typography.titleMd.fontWeight}
            >
              {`Ahorras ${formatCOP(comparison.savings)} frente a la otra oferta.`}
            </Text>
          </Card>
        ) : analysisEnabled && comparison.offers.length === 2 ? (
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            Las dos ofertas cuestan lo mismo.
          </Text>
        ) : null}

        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
        >
          La simulación usa cuota fija y no mueve tu dinero. Al elegir una oferta se abre el
          formulario de deuda. Solo se registra cuando la guardas.
        </Text>
      </View>
    </SheetFormLayout>
  )
}
