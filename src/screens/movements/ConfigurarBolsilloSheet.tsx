import { useCallback, useMemo, useState } from 'react';
import { Text, View } from 'nitro-ui-renderer';
import {
  Button,
  Card,
  type FieldQuickAction,
  SheetFormLayout,
  TextField,
  sanitizeDecimalInput,
} from '../../components/ui';
import { formatCOP } from '../../domain/format';
import type { MovementsStackParamList, StackNavigationProp } from '../../navigation/types';
import { useFinancialStore } from '../../state/FinancialStore';
import { useTheme } from '../../theme/tokens';

const RATE_PRESETS = ['0', '8', '10', '12'] as const;

export function ConfigurarBolsilloSheet({
  navigation,
}: {
  navigation: StackNavigationProp<MovementsStackParamList, 'ConfigurarBolsilloSheet'>;
}) {
  const { state, updateRemuneratedRateEA } = useFinancialStore();
  const { colors, fonts, spacing, typography } = useTheme();

  const [rate, setRate] = useState(
    String(Number((state.pockets.remuneratedRateEA * 100).toFixed(4))),
  );
  const [error, setError] = useState('');

  const handleBeforeRateChange = useCallback(
    (edit: { text: string; proposedText: string }) =>
      sanitizeDecimalInput(edit.text, edit.proposedText, 2, 7),
    [],
  );

  const quickActions: ReadonlyArray<FieldQuickAction> = useMemo(
    () =>
      RATE_PRESETS.map((preset) => ({
        label: `${preset}%`,
        active: rate === preset,
        onPress: () => {
          setRate(preset);
          setError('');
        },
      })),
    [rate],
  );

  const parsedRate = useMemo(() => {
    const normalized = rate.trim().replace(',', '.');
    if (normalized === '' || !/^\d+(?:\.\d+)?$/.test(normalized)) return null;
    const value = Number(normalized);
    if (!Number.isFinite(value) || value < 0 || value > 1000) return null;
    return value;
  }, [rate]);

  const estimatedAnnualYield = useMemo(() => {
    if (parsedRate === null || state.pockets.remuneratedBalance <= 0) return 0;
    return Math.round(state.pockets.remuneratedBalance * (parsedRate / 100));
  }, [parsedRate, state.pockets.remuneratedBalance]);

  const save = () => {
    const normalized = rate.trim().replace(',', '.');
    const value = Number(normalized);
    if (
      normalized === '' ||
      !/^\d+(?:\.\d+)?$/.test(normalized) ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > 1000
    ) {
      setError('Ingresa una tasa válida entre 0 y 1000 %.');
      return;
    }
    updateRemuneratedRateEA(value / 100);
    navigation.goBack();
  };

  return (
    <SheetFormLayout
      title="Configurar bolsillo"
      subtitle="Rendimiento efectivo anual"
      onClose={() => navigation.goBack()}
      footer={
        <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button
            title="Cancelar"
            variant="secondary"
            layout={{ flex: 1 }}
            onPress={() => navigation.goBack()}
          />
          <Button
            title="Guardar tasa"
            variant="primary"
            layout={{ flex: 1 }}
            onPress={save}
          />
        </View>
      }
    >
      <TextField
        label="Tasa E.A."
        value={rate}
        placeholder="Ej. 10.5"
        suffix="% E.A."
        accessibilityLabel="Tasa efectiva anual en porcentaje"
        onBeforeTextChange={handleBeforeRateChange}
        onChangeText={(nextText) => {
          setRate(nextText);
          if (error) setError('');
        }}
        quickActions={quickActions}
        error={error}
        hint="El rendimiento se calcula diariamente con capitalización compuesta sobre el saldo positivo."
      />

      <Card variant="low" padding={spacing.md} layout={{ gap: spacing.xs }}>
        <View
          layout={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            Saldo actual en bolsillo
          </Text>
          <Text
            color={colors.onSurface}
            font={fonts.tabularBold}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            {formatCOP(state.pockets.remuneratedBalance)}
          </Text>
        </View>

        <View
          layout={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <Text
            color={colors.onSurface}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
          >
            Rendimiento anual estimado
          </Text>
          <Text
            color={colors.primary}
            font={fonts.tabularBold}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
          >
            {formatCOP(estimatedAnnualYield, { signed: estimatedAnnualYield > 0 })}
          </Text>
        </View>
      </Card>
    </SheetFormLayout>
  );
}
