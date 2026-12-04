import { useCallback, useMemo, useState } from 'react';
import { Text, View } from 'nitro-ui-renderer';
import { MoneyInput } from '../../components/MoneyInput';
import {
  Button,
  Card,
  type FieldQuickAction,
  SheetFormLayout,
  TextField,
  ToggleSwitch,
  formatIsoDateBeforeChange,
  isValidISODateInput,
} from '../../components/ui';
import { addDaysISO } from '../../domain/format';
import type {
  DebtsStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types';
import { useFinancialStore } from '../../state/FinancialStore';
import { useTheme } from '../../theme/tokens';

export interface PorCobrarFormSheetProps {
  navigation: StackNavigationProp<DebtsStackParamList, 'PorCobrarFormSheet'>;
  route: ScreenRouteProp<DebtsStackParamList, 'PorCobrarFormSheet'>;
}

interface FormErrors {
  debtor?: string;
  title?: string;
  amount?: string;
  expectedDateISO?: string;
}

export function PorCobrarFormSheet({
  navigation,
  route,
}: PorCobrarFormSheetProps) {
  const receivableId = route.params?.receivableId;
  const {
    state,
    todayISO,
    upsertReceivable,
    deleteReceivable,
    markReceivableCollected,
  } = useFinancialStore();
  const { colors, spacing, typography } = useTheme();

  const existing = useMemo(
    () =>
      receivableId
        ? state.receivables.find((r) => r.id === receivableId)
        : undefined,
    [state.receivables, receivableId],
  );

  const [debtor, setDebtor] = useState<string>(() => existing?.debtor ?? '');
  const [title, setTitle] = useState<string>(() => existing?.title ?? '');
  const [amount, setAmount] = useState<number>(() => existing?.amount ?? 0);
  const [expectedDateISO, setExpectedDateISO] = useState<string>(
    () => existing?.expectedDateISO ?? addDaysISO(todayISO, 15),
  );
  const [includedInProjection, setIncludedInProjection] = useState<boolean>(
    () => existing?.includedInProjection ?? true,
  );
  const [errors, setErrors] = useState<FormErrors>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handleBeforeDateChange = useCallback(
    (edit: { text: string; proposedText: string }) =>
      formatIsoDateBeforeChange(edit.text, edit.proposedText),
    [],
  );

  const dateQuickActions: ReadonlyArray<FieldQuickAction> = useMemo(() => {
    const plus15 = addDaysISO(todayISO, 15);
    const plus30 = addDaysISO(todayISO, 30);
    return [
      {
        label: 'Hoy',
        active: expectedDateISO === todayISO,
        onPress: () => {
          setExpectedDateISO(todayISO);
          setErrors((prev) => ({ ...prev, expectedDateISO: undefined }));
        },
      },
      {
        label: '+15 días',
        active: expectedDateISO === plus15,
        onPress: () => {
          setExpectedDateISO(plus15);
          setErrors((prev) => ({ ...prev, expectedDateISO: undefined }));
        },
      },
      {
        label: '+30 días',
        active: expectedDateISO === plus30,
        onPress: () => {
          setExpectedDateISO(plus30);
          setErrors((prev) => ({ ...prev, expectedDateISO: undefined }));
        },
      },
    ];
  }, [expectedDateISO, todayISO]);

  const handleSave = () => {
    const nextErrors: FormErrors = {};
    const trimmedDebtor = debtor.trim();
    const trimmedTitle = title.trim();
    const trimmedDate = expectedDateISO.trim();

    if (trimmedDebtor.length === 0) {
      nextErrors.debtor = 'Ingresa el nombre de quien te debe.';
    }
    if (trimmedTitle.length === 0) {
      nextErrors.title = 'Ingresa un concepto para identificar el cobro.';
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      nextErrors.amount = 'El monto por cobrar debe ser mayor a $0.';
    }
    if (!isValidISODateInput(trimmedDate)) {
      nextErrors.expectedDateISO =
        'Ingresa una fecha válida en formato AAAA-MM-DD.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    upsertReceivable({
      ...(existing ? { id: existing.id } : {}),
      debtor: trimmedDebtor,
      title: trimmedTitle,
      amount,
      expectedDateISO: trimmedDate,
      includedInProjection,
      collected: existing?.collected ?? false,
    });
    navigation.goBack();
  };

  return (
    <SheetFormLayout
      title={existing ? 'Editar por cobrar' : 'Nuevo por cobrar'}
      subtitle="Préstamo a tercero o recaudo pendiente"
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
            title={existing ? 'Guardar cambios' : 'Guardar por cobrar'}
            variant="primary"
            layout={{ flex: 1 }}
            onPress={handleSave}
          />
        </View>
      }
    >
      <TextField
        label="Deudor o tercero"
        value={debtor}
        placeholder="Ej. Carlos Pérez"
        onChangeText={(nextText) => {
          setDebtor(nextText);
          if (errors.debtor) {
            setErrors((prev) => ({ ...prev, debtor: undefined }));
          }
        }}
        error={errors.debtor}
      />

      <TextField
        label="Concepto"
        value={title}
        placeholder="Ej. Préstamo viaje o cuota compartida"
        accessibilityLabel="Concepto del cobro"
        onChangeText={(nextText) => {
          setTitle(nextText);
          if (errors.title) {
            setErrors((prev) => ({ ...prev, title: undefined }));
          }
        }}
        error={errors.title}
      />

      <MoneyInput
        label="Monto por cobrar"
        value={amount}
        onChangeValue={(value) => {
          setAmount(value);
          if (errors.amount) {
            setErrors((prev) => ({ ...prev, amount: undefined }));
          }
        }}
        error={errors.amount}
      />

      <TextField
        label="Fecha estimada de cobro (AAAA-MM-DD)"
        value={expectedDateISO}
        placeholder="2026-04-15"
        accessibilityLabel="Fecha estimada de cobro, AAAA-MM-DD"
        onBeforeTextChange={handleBeforeDateChange}
        onChangeText={(nextText) => {
          setExpectedDateISO(nextText);
          if (errors.expectedDateISO) {
            setErrors((prev) => ({ ...prev, expectedDateISO: undefined }));
          }
        }}
        quickActions={dateQuickActions}
        error={errors.expectedDateISO}
      />

      <Card variant="low" padding={spacing.md} layout={{ gap: spacing.xs }}>
        <ToggleSwitch
          label="Incluir en proyección de flujo de caja"
          value={includedInProjection}
          disabled={existing?.collected === true}
          onValueChange={setIncludedInProjection}
        />
        {existing?.collected ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            Ya fue marcado como cobrado; no se suma dos veces a la proyección futura.
          </Text>
        ) : null}
      </Card>

      {existing ? (
        <View layout={{ gap: spacing.sm }}>
          <Button
            title={
              existing.collected
                ? 'Marcar como pendiente de cobro'
                : 'Marcar como cobrado'
            }
            variant="tonal"
            fullWidth
            onPress={() => {
              markReceivableCollected(
                existing.id,
                !existing.collected,
                true,
              );
              navigation.goBack();
            }}
          />

          {!existing.collected ? (
            <View layout={{ gap: spacing.xs }}>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                Si este cobro ya está reflejado en tu saldo real, regístralo sin sumarlo de nuevo.
              </Text>
              <Button
                title="Ya incluido en mi saldo"
                variant="secondary"
                fullWidth
                onPress={() => {
                  markReceivableCollected(existing.id, true, false);
                  navigation.goBack();
                }}
              />
            </View>
          ) : null}

          {confirmDelete ? (
            <Card variant="warning" padding={spacing.md} layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onWarningContainer}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                ¿Eliminar "{existing.title}" de cuentas por cobrar?
              </Text>
              <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
                <Button
                  title="Cancelar"
                  variant="secondary"
                  size="sm"
                  layout={{ flex: 1 }}
                  onPress={() => setConfirmDelete(false)}
                />
                <Button
                  title="Confirmar eliminación"
                  variant="destructive"
                  size="sm"
                  layout={{ flex: 1 }}
                  onPress={() => {
                    deleteReceivable(existing.id);
                    navigation.goBack();
                  }}
                />
              </View>
            </Card>
          ) : (
            <Button
              title="Eliminar por cobrar"
              variant="destructive"
              fullWidth
              onPress={() => setConfirmDelete(true)}
            />
          )}
        </View>
      ) : null}
    </SheetFormLayout>
  );
}
