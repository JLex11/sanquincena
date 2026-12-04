import { useMemo, useState } from 'react';
import { useNavigation } from 'nitro-ui-navigation';
import {
  Text,
  View,
  useKeyboardInset,
  useSafeAreaInsets,
} from 'nitro-ui-renderer';
import { MoneyInput } from '../../components/MoneyInput';
import {
  Button,
  Card,
  SegmentedControl,
  type SegmentedOption,
  SheetFormLayout,
} from '../../components/ui';
import { formatCOP, formatSpanishDate } from '../../domain/format';
import type {
  ResumenStackParamList,
  StackNavigationProp,
} from '../../navigation/types';
import { useFinancialStore } from '../../state/FinancialStore';
import { useTheme } from '../../theme/tokens';

type ReconcileMode = 'total' | 'pockets';

const MODE_OPTIONS: ReadonlyArray<SegmentedOption<ReconcileMode>> = [
  { value: 'total', label: 'Saldo total' },
  { value: 'pockets', label: 'Por bolsillo' },
];

export function AjustarSaldoSheet() {
  const { state, todayISO, adjustRealBalanceToday } = useFinancialStore();
  const { colors, fonts, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardInset = useKeyboardInset();
  const navigation =
    useNavigation<StackNavigationProp<ResumenStackParamList, 'AjustarSaldoSheet'>>();

  const currentTotal =
    state.pockets.operatingBalance + state.pockets.remuneratedBalance;

  const [mode, setMode] = useState<ReconcileMode>('total');
  const [totalAmount, setTotalAmount] = useState<number>(() =>
    Math.max(0, Math.round(currentTotal)),
  );
  const [operatingAmount, setOperatingAmount] = useState<number>(() =>
    Math.max(0, Math.round(state.pockets.operatingBalance)),
  );
  const [remuneratedAmount, setRemuneratedAmount] = useState<number>(() =>
    Math.max(0, Math.round(state.pockets.remuneratedBalance)),
  );

  const handleModeChange = (nextMode: ReconcileMode) => {
    if (nextMode === mode) return;
    if (nextMode === 'pockets') {
      const nextRemunerated = Math.max(
        0,
        Math.round(state.pockets.remuneratedBalance),
      );
      setRemuneratedAmount(nextRemunerated);
      setOperatingAmount(Math.max(0, totalAmount - nextRemunerated));
    } else {
      setTotalAmount(Math.max(0, operatingAmount + remuneratedAmount));
    }
    setMode(nextMode);
  };

  const preview = useMemo(() => {
    if (mode === 'total') {
      const nextRemunerated = state.pockets.remuneratedBalance;
      const nextOperating = totalAmount - nextRemunerated;
      return {
        nextOperating,
        nextRemunerated,
        nextTotal: totalAmount,
        delta: totalAmount - currentTotal,
      };
    }
    const nextTotal = operatingAmount + remuneratedAmount;
    return {
      nextOperating: operatingAmount,
      nextRemunerated: remuneratedAmount,
      nextTotal,
      delta: nextTotal - currentTotal,
    };
  }, [
    mode,
    totalAmount,
    operatingAmount,
    remuneratedAmount,
    state.pockets.remuneratedBalance,
    currentTotal,
  ]);

  const handleSave = () => {
    if (mode === 'total') {
      adjustRealBalanceToday({
        totalOperatingAdjustment: totalAmount,
      });
    } else {
      adjustRealBalanceToday({
        operatingBalance: operatingAmount,
        remuneratedBalance: remuneratedAmount,
      });
    }
    navigation.goBack();
  };

  const keyboardOpen = keyboardInset > 0;

  return (
    <SheetFormLayout
      title="Ajustar saldo real hoy"
      subtitle={`Reconcilia tu punto de partida (${formatSpanishDate(todayISO, 'medium')}) sin borrar movimientos futuros.`}
      bottomInset={insets.bottom}
      keyboardInset={keyboardInset}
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
            title="Guardar saldo"
            variant="primary"
            layout={{ flex: 1 }}
            onPress={handleSave}
          />
        </View>
      }
    >
      <SegmentedControl<ReconcileMode>
        options={MODE_OPTIONS}
        value={mode}
        onChange={handleModeChange}
        fullWidth
      />

      {mode === 'total' ? (
        <MoneyInput
          label="Saldo real total disponible hoy"
          value={totalAmount}
          onChangeValue={setTotalAmount}
          initialEmptyIfZero={false}
          hint={`Mantiene tu bolsillo remunerado (${formatCOP(state.pockets.remuneratedBalance)}) y ajusta tu cuenta operativa.`}
        />
      ) : (
        <View layout={{ gap: spacing.md }}>
          <MoneyInput
            label="Cuenta operativa (0%)"
            value={operatingAmount}
            onChangeValue={setOperatingAmount}
            initialEmptyIfZero={false}
          />
          <MoneyInput
            label="Bolsillo remunerado"
            value={remuneratedAmount}
            onChangeValue={setRemuneratedAmount}
            initialEmptyIfZero={false}
          />
        </View>
      )}

      {mode === 'total' && preview.nextOperating < 0 ? (
        <Card variant="warning" padding={spacing.md}>
          <Text
            color={colors.onWarningContainer}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            Este saldo total es menor que tu bolsillo remunerado; tu cuenta operativa quedará en sobregiro ({formatCOP(preview.nextOperating)}). Si retiraste de tu bolsillo remunerado, usa "Por bolsillo".
          </Text>
        </Card>
      ) : null}

      <Card variant="low" padding={keyboardOpen ? spacing.sm : spacing.md}>
        <View layout={{ gap: keyboardOpen ? spacing.xs : spacing.sm }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
          >
            Resumen de reconciliación
          </Text>

          {!keyboardOpen ? (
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
                fontWeight={typography.bodySm.fontWeight}
              >
                Saldo actual registrado
              </Text>
              <Text
                color={colors.onSurfaceVariant}
                font={fonts.tabularRegular}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                {formatCOP(currentTotal)}
              </Text>
            </View>
          ) : null}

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
              fontWeight={typography.bodySm.fontWeight}
            >
              Cuenta operativa resultante
            </Text>
            <Text
              color={preview.nextOperating < 0 ? colors.error : colors.onSurface}
              font={fonts.tabularBold}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
            >
              {formatCOP(preview.nextOperating)}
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
              Diferencia neta hoy
            </Text>
            <Text
              color={preview.delta >= 0 ? colors.primary : colors.error}
              font={fonts.tabularBold}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
            >
              {formatCOP(preview.delta, { signed: true })}
            </Text>
          </View>
        </View>
      </Card>
    </SheetFormLayout>
  );
}
