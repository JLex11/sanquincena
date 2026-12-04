import { useMemo, useState } from 'react';
import { useNavigation } from 'nitro-ui-navigation';
import { Text, View } from 'nitro-ui-renderer';
import { MoneyInput } from '../../components/MoneyInput';
import {
  Button,
  Card,
  type FieldQuickAction,
  SheetFormLayout,
} from '../../components/ui';
import { formatCOP, formatSpanishDate } from '../../domain/format';
import type {
  ResumenStackParamList,
  StackNavigationProp,
} from '../../navigation/types';
import { useFinancialStore } from '../../state/FinancialStore';
import { useTheme } from '../../theme/tokens';

const FLOOR_PRESETS = [0, 500_000, 1_000_000, 2_000_000, 5_000_000] as const;

export function EditarPisoSheet() {
  const { state, projection, setLiquidityFloor } = useFinancialStore();
  const { colors, fonts, spacing, typography } = useTheme();
  const navigation =
    useNavigation<StackNavigationProp<ResumenStackParamList, 'EditarPisoSheet'>>();

  const [floorAmount, setFloorAmount] = useState<number>(() =>
    Math.max(0, Math.round(state.liquidityFloor)),
  );

  const presetActions: ReadonlyArray<FieldQuickAction> = useMemo(
    () =>
      FLOOR_PRESETS.map((preset) => ({
        label: preset === 0 ? 'Sin piso' : formatCOP(preset, { compact: true }),
        active: floorAmount === preset,
        onPress: () => setFloorAmount(preset),
      })),
    [floorAmount],
  );

  const impactPreview = useMemo(() => {
    if (floorAmount <= 0) {
      return {
        breachDays: 0,
        firstBreachDate: null as string | null,
        lowest: projection.lowestPoint,
      };
    }
    let breachDays = 0;
    let firstBreachDate: string | null = null;
    for (const pt of projection.points) {
      if (pt.total < floorAmount) {
        breachDays++;
        if (firstBreachDate === null) {
          firstBreachDate = pt.dateISO;
        }
      }
    }
    return {
      breachDays,
      firstBreachDate,
      lowest: projection.lowestPoint,
    };
  }, [floorAmount, projection.points, projection.lowestPoint]);

  const handleSave = () => {
    setLiquidityFloor(Math.max(0, Math.round(floorAmount)));
    navigation.goBack();
  };

  return (
    <SheetFormLayout
      title="Piso mínimo de liquidez"
      subtitle="Define el saldo mínimo que quieres proteger durante tu proyección."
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
            title="Guardar piso"
            variant="primary"
            layout={{ flex: 1 }}
            onPress={handleSave}
          />
        </View>
      }
    >
      <MoneyInput
        label="Umbral mínimo de liquidez"
        value={floorAmount}
        onChangeValue={setFloorAmount}
        initialEmptyIfZero={false}
        quickActions={presetActions}
        hint="Usa $0 para desactivar las alertas de piso mínimo."
      />

      <Card
        variant={impactPreview.breachDays > 0 ? 'warning' : 'low'}
        padding={spacing.md}
      >
        <View layout={{ gap: spacing.xs }}>
          <Text
            color={
              impactPreview.breachDays > 0
                ? colors.onWarningContainer
                : colors.onSurface
            }
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
          >
            {floorAmount <= 0
              ? 'Sin umbral de alerta activo'
              : impactPreview.breachDays > 0
                ? `${impactPreview.breachDays} día${impactPreview.breachDays > 1 ? 's' : ''} bajo este piso`
                : 'Tu curva actual respeta este piso'}
          </Text>

          {impactPreview.lowest ? (
            <Text
              color={
                impactPreview.breachDays > 0
                  ? colors.onWarningContainer
                  : colors.onSurfaceVariant
              }
              font={fonts.tabularRegular}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
            >
              {impactPreview.firstBreachDate
                ? `Primer cruce: ${formatSpanishDate(impactPreview.firstBreachDate, 'medium')} · Mínimo: ${formatCOP(impactPreview.lowest.total)}`
                : `Mínimo proyectado: ${formatCOP(impactPreview.lowest.total)} (${formatSpanishDate(impactPreview.lowest.dateISO, 'short')})`}
            </Text>
          ) : null}
        </View>
      </Card>
    </SheetFormLayout>
  );
}
