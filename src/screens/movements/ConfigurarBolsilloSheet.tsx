import { Image, Text, View } from 'nitro-ui-renderer'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { icons } from '../../assets/icons'
import {
  Button,
  type FieldQuickAction,
  SheetFormLayout,
  sanitizeDecimalInput,
  TextField,
} from '../../components/ui'
import { formatCOP } from '../../domain/format'
import type { MovementsStackParamList, StackNavigationProp } from '../../navigation/types'
import { useFinancialStore } from '../../state/FinancialStore'
import { useTheme } from '../../theme/tokens'

const RATE_PRESETS = ['0', '8', '10', '12'] as const

function rateAsPercent(rate: number): string {
  const [coefficient = '0', exponent = '0'] = String(rate).split('e')
  const [whole = '0', fraction = ''] = coefficient.split('.')
  const digits = whole + fraction
  const decimalPosition = whole.length + Number(exponent) + 2
  let result: string
  if (decimalPosition <= 0) result = `0.${'0'.repeat(-decimalPosition)}${digits}`
  else if (decimalPosition >= digits.length)
    result = digits + '0'.repeat(decimalPosition - digits.length)
  else result = `${digits.slice(0, decimalPosition)}.${digits.slice(decimalPosition)}`
  return result.replace(/^0+(?=\d)/, '')
}

function parseRate(rate: string): number | null {
  const normalized = rate.trim().replace(',', '.')
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null
  const value = Number(normalized)
  return Number.isFinite(value) && value >= 0 && value <= 1000 ? value : null
}

export function ConfigurarBolsilloSheet({
  navigation,
}: {
  navigation: StackNavigationProp<MovementsStackParamList, 'ConfigurarBolsilloSheet'>
}) {
  const { state, updateRemuneratedRateEA } = useFinancialStore()
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const [initialRate] = useState(() => rateAsPercent(state.pockets.remuneratedRateEA))
  const [rate, setRate] = useState(initialRate)
  const [error, setError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [, setQuickOpen] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const saving = useRef(false)
  const parsedRate = parseRate(rate)
  const initialValue = parseRate(initialRate)
  const dirty =
    parsedRate === null || initialValue === null
      ? rate !== initialRate
      : parsedRate !== initialValue
  const balance = state.pockets.remuneratedBalance
  const estimatedAnnualYield =
    parsedRate === null ? null : Math.round(Math.max(0, balance) * (parsedRate / 100))

  const close = useCallback(() => {
    if (confirmDiscard) setConfirmDiscard(false)
    else if (dirty) setConfirmDiscard(true)
    else navigation.goBack()
  }, [confirmDiscard, dirty, navigation])

  useLayoutEffect(() => {
    navigation.setOptions({
      onAndroidBackPress: close,
      onSheetDismissAttempt: dirty ? close : undefined,
    })
    return () =>
      navigation.setOptions({ onAndroidBackPress: undefined, onSheetDismissAttempt: undefined })
  }, [navigation, close, dirty])

  const quickActions: ReadonlyArray<FieldQuickAction> = useMemo(
    () =>
      RATE_PRESETS.map((preset) => ({
        label: `${preset} %`,
        active: parsedRate === Number(preset),
        onPress: () => {
          setRate(preset)
          setError('')
          setSaveError('')
        },
      })),
    [parsedRate],
  )

  const save = () => {
    if (saving.current || !dirty) return
    if (parsedRate === null) {
      setError('Ingresa una tasa entre 0 y 1.000 %.')
      return
    }
    saving.current = true
    try {
      updateRemuneratedRateEA(parsedRate / 100)
      navigation.goBack()
    } catch {
      saving.current = false
      setSaveError('No se pudo guardar la tasa. Inténtalo de nuevo.')
    }
  }

  return (
    <SheetFormLayout
      title={confirmDiscard ? '¿Descartar cambios?' : 'Configurar bolsillo'}
      closeLabel={confirmDiscard ? 'Atrás' : 'Cerrar'}
      onClose={close}
      rightAction={
        confirmDiscard ? (
          <Button
            variant="icon"
            accessibilityLabel="Atrás"
            onPress={close}
            leftIcon={
              <Image
                image={icons.arrow}
                resizeMode="contain"
                layout={{ width: 18, height: 18 }}
                style={{ tintColor: colors.onSurface, rotate: 180 }}
              />
            }
          />
        ) : undefined
      }
    >
      {confirmDiscard ? (
        <>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
            fontWeight={typography.bodyMd.fontWeight}
          >
            La nueva tasa aún no se ha guardado.
          </Text>
          <Button title="Seguir editando" fullWidth onPress={() => setConfirmDiscard(false)} />
          <Button
            title="Descartar cambios"
            variant="subtle"
            fullWidth
            onPress={() => navigation.goBack()}
          />
        </>
      ) : (
        <>
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.sm,
              minHeight: 58,
              padding: spacing.md,
            }}
            style={{ background: colors.surfaceContainerLow, cornerRadius: radii.md }}
          >
            <View
              layout={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}
              style={{ background: colors.primaryContainer, cornerRadius: radii.full }}
            >
              <Image
                image={icons.loan}
                resizeMode="contain"
                layout={{ width: 17, height: 17 }}
                style={{ tintColor: colors.primary }}
              />
            </View>
            <View layout={{ flex: 1, gap: spacing.xxs }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.labelLg.fontSize}
                lineHeight={typography.labelLg.lineHeight}
                fontWeight="semibold"
              >
                Bolsillo remunerado
              </Text>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >{`Saldo actual ${formatCOP(balance)}`}</Text>
            </View>
          </View>
          <TextField
            label="Tasa efectiva anual"
            value={rate}
            placeholder="Ej. 10,5"
            suffix="% E.A."
            accessibilityLabel="Tasa efectiva anual en porcentaje"
            onBeforeTextChange={(edit) =>
              sanitizeDecimalInput(edit.text, edit.proposedText, 15, 20)
            }
            onChangeText={(value) => {
              setRate(value)
              setError('')
              setSaveError('')
            }}
            quickActions={quickActions}
            compactQuickActions
            onQuickActionsOpenChange={setQuickOpen}
            error={error}
          />
          {estimatedAnnualYield === null ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              fontWeight={typography.bodySm.fontWeight}
              lineHeight={typography.bodySm.lineHeight}
            >
              La estimación aparecerá al ingresar una tasa válida.
            </Text>
          ) : (
            <View
              layout={{ gap: spacing.xs, padding: spacing.md }}
              style={{ background: colors.primaryContainer, cornerRadius: radii.md }}
            >
              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing.sm,
                }}
              >
                <Text
                  color={colors.onPrimaryContainer}
                  fontSize={typography.labelMd.fontSize}
                  lineHeight={typography.labelMd.lineHeight}
                  fontWeight="semibold"
                  layout={{ flexShrink: 1 }}
                >
                  Estimado en un año
                </Text>
                <Text
                  color={colors.onPrimaryContainer}
                  font={fonts.tabularBold}
                  fontSize={typography.labelLg.fontSize}
                  lineHeight={typography.labelLg.lineHeight}
                >
                  {formatCOP(estimatedAnnualYield, { signed: estimatedAnnualYield > 0 })}
                </Text>
              </View>
              <Text
                color={colors.onPrimaryContainer}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
              >
                Si mantienes este saldo durante un año.
              </Text>
              {balance <= 0 || parsedRate === 0 ? (
                <Text
                  color={colors.onPrimaryContainer}
                  fontSize={typography.bodySm.fontSize}
                  fontWeight={typography.bodySm.fontWeight}
                  lineHeight={typography.bodySm.lineHeight}
                >
                  {balance <= 0
                    ? 'Solo el saldo positivo genera rendimiento.'
                    : 'Con una tasa de 0 %, no se genera rendimiento.'}
                </Text>
              ) : null}
            </View>
          )}
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
          >
            Se calcula a diario sobre el saldo positivo.
          </Text>
          {saveError ? (
            <Text
              color={colors.error}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
            >
              {saveError}
            </Text>
          ) : null}
          <Button title="Guardar tasa" fullWidth disabled={!dirty} onPress={save} />
        </>
      )}
    </SheetFormLayout>
  )
}
