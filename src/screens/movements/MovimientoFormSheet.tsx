import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimationCurve,
  TapGestureRecognizer,
  Text,
  View,
  type ViewRef,
} from 'nitro-ui-renderer';
import { MoneyInput } from '../../components/MoneyInput';
import {
  Button,
  Card,
  type FieldQuickAction,
  SegmentedControl,
  SheetFormLayout,
  TextField,
  ToggleSwitch,
  formatIsoDateBeforeChange,
  isValidISODateInput,
  sanitizeDayInput,
} from '../../components/ui';
import { useAccessibility } from '../../components/ui/useAccessibility';
import type { MovementFrequency, MovementKind, PocketId } from '../../domain/types';
import type {
  MovementsStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types';
import { useFinancialStore } from '../../state/FinancialStore';
import {
  hairlineBorderLayout,
  hairlineBorderStyle,
  useTheme,
} from '../../theme/tokens';

export interface MovimientoFormSheetProps {
  navigation: StackNavigationProp<MovementsStackParamList, 'MovimientoFormSheet'>;
  route: ScreenRouteProp<MovementsStackParamList, 'MovimientoFormSheet'>;
}

interface FormErrors {
  title?: string;
  amount?: string;
  start?: string;
  day?: string;
  end?: string;
}

const FREQUENCY_OPTIONS: ReadonlyArray<{
  value: MovementFrequency;
  label: string;
  detail: string;
}> = [
  { value: 'once', label: 'Único', detail: 'Una sola vez' },
  { value: 'monthly', label: 'Mensual', detail: 'Cada mes' },
  { value: 'semiannual', label: 'Semestral', detail: 'Cada 6 meses' },
  { value: 'monthly_buffer', label: 'Colchón mensual', detail: 'Gasto variable' },
];

interface FrequencyOptionCardProps {
  label: string;
  detail: string;
  selected: boolean;
  onPress: () => void;
}

function FrequencyOptionCard({
  label,
  detail,
  selected,
  onPress,
}: FrequencyOptionCardProps) {
  const { colors, motion, radii, spacing, typography } = useTheme();
  const cardRef = useRef<ViewRef | null>(null);
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;

  useAccessibility(
    cardRef,
    `${label}, ${detail}${selected ? ', seleccionado' : ''}`,
    'button',
    true,
    selected,
    () => onPressRef.current(),
  );

  const [tapGesture] = useState(() => new TapGestureRecognizer());
  const gestureRecognizers = useMemo(() => [tapGesture], [tapGesture]);

  useEffect(() => {
    tapGesture.onTap = () => {
      const view = cardRef.current;
      if (view) {
        view
          .animate(motion.stateChange * 0.45, AnimationCurve.EaseOut, () => {
            view.setScale(0.97, 0.97, 1);
          })
          .startAnimation();
        view
          .animateSpring(motion.stateChange, 0.85, () => {
            view.setScale(1, 1, 1);
          })
          .startAnimation(motion.stateChange * 0.4);
      }
      onPressRef.current();
    };
  }, [tapGesture, motion.stateChange]);

  useEffect(() => {
    return () => {
      tapGesture.dispose();
    };
  }, [tapGesture]);

  return (
    <View
      ref={cardRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        flex: 1,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        gap: 2,
        ...hairlineBorderLayout(1),
      }}
      style={{
        background: selected ? colors.primaryContainer : colors.surface,
        cornerRadius: radii.md,
        ...hairlineBorderStyle(
          colors,
          selected ? colors.primary : colors.outlineVariant,
        ),
      }}
    >
      <Text
        color={selected ? colors.primary : colors.onSurface}
        fontSize={typography.labelMd.fontSize}
        lineHeight={typography.labelMd.lineHeight}
        fontWeight={selected ? 'bold' : typography.labelMd.fontWeight}
        numberOfLines={1}
      >
        {label}
      </Text>
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.labelSm.fontSize}
        lineHeight={typography.labelSm.lineHeight}
        numberOfLines={1}
      >
        {detail}
      </Text>
    </View>
  );
}

export function MovimientoFormSheet({
  navigation,
  route,
}: MovimientoFormSheetProps) {
  const { state, todayISO, upsertRule, deleteRule } = useFinancialStore();
  const { colors, spacing, typography } = useTheme();
  const existing = state.rules.find((item) => item.id === route.params?.ruleId);

  const [title, setTitle] = useState(existing?.title ?? '');
  const [amount, setAmount] = useState(existing?.amount ?? 0);
  const [kind, setKind] = useState<MovementKind>(existing?.kind ?? 'expense');
  const [frequency, setFrequency] = useState<MovementFrequency>(
    existing?.frequency ?? 'monthly',
  );
  const [pocketId, setPocketId] = useState<PocketId>(
    existing?.pocketId ?? 'operating',
  );
  const [start, setStart] = useState(existing?.startDateISO ?? todayISO);
  const [end, setEnd] = useState(existing?.endDateISO ?? '');
  const [day, setDay] = useState(
    String(
      existing?.dayOfMonth ??
        Number((existing?.startDateISO ?? todayISO).slice(8, 10)),
    ),
  );
  const [dayEditedManually, setDayEditedManually] = useState(Boolean(existing));
  const [category, setCategory] = useState(existing?.category ?? '');
  const [active, setActive] = useState(existing?.active ?? true);
  const [errors, setErrors] = useState<FormErrors>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handleBeforeDateChange = useCallback(
    (edit: { text: string; proposedText: string }) =>
      formatIsoDateBeforeChange(edit.text, edit.proposedText),
    [],
  );

  const handleBeforeDayChange = useCallback(
    (edit: { proposedText: string }) => sanitizeDayInput(edit.proposedText),
    [],
  );

  const handleStartChange = useCallback(
    (nextStart: string) => {
      setStart(nextStart);
      if (errors.start) setErrors((prev) => ({ ...prev, start: undefined }));
      if (!dayEditedManually && isValidISODateInput(nextStart)) {
        const parsedDay = Number(nextStart.slice(8, 10));
        if (parsedDay >= 1 && parsedDay <= 31) {
          setDay(String(parsedDay));
        }
      }
    },
    [dayEditedManually, errors.start],
  );

  const startQuickActions: ReadonlyArray<FieldQuickAction> = useMemo(() => {
    const yearMonth = todayISO.slice(0, 7);
    const day1 = `${yearMonth}-01`;
    const day15 = `${yearMonth}-15`;
    return [
      {
        label: 'Hoy',
        active: start === todayISO,
        onPress: () => handleStartChange(todayISO),
      },
      {
        label: 'Día 1',
        active: start === day1,
        onPress: () => handleStartChange(day1),
      },
      {
        label: 'Día 15',
        active: start === day15,
        onPress: () => handleStartChange(day15),
      },
    ];
  }, [handleStartChange, start, todayISO]);

  const dayQuickActions: ReadonlyArray<FieldQuickAction> = useMemo(
    () => [
      {
        label: '1',
        active: day === '1',
        onPress: () => {
          setDay('1');
          setDayEditedManually(true);
          setErrors((prev) => ({ ...prev, day: undefined }));
        },
      },
      {
        label: '15',
        active: day === '15',
        onPress: () => {
          setDay('15');
          setDayEditedManually(true);
          setErrors((prev) => ({ ...prev, day: undefined }));
        },
      },
      {
        label: '30',
        active: day === '30',
        onPress: () => {
          setDay('30');
          setDayEditedManually(true);
          setErrors((prev) => ({ ...prev, day: undefined }));
        },
      },
    ],
    [day],
  );

  const save = () => {
    const nextErrors: FormErrors = {};
    const trimmedTitle = title.trim();
    if (trimmedTitle.length === 0) {
      nextErrors.title = 'Ingresa un nombre para el movimiento.';
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      nextErrors.amount = 'El monto debe ser mayor a $0.';
    }
    if (!isValidISODateInput(start)) {
      nextErrors.start = 'Ingresa una fecha inicial válida (AAAA-MM-DD).';
    }
    if (end !== '' && (!isValidISODateInput(end) || (isValidISODateInput(start) && end < start))) {
      nextErrors.end = 'Usa AAAA-MM-DD y asegúrate de que sea posterior a la inicial.';
    }
    const dayNumber = Number(day);
    if (
      frequency !== 'once' &&
      (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 31)
    ) {
      nextErrors.day = 'El día del mes debe estar entre 1 y 31.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const originalMonth = Number(start.slice(5, 7));
    const preserveMonths =
      existing?.frequency === 'semiannual' &&
      existing.startDateISO.slice(5, 7) === start.slice(5, 7)
        ? existing.semiannualMonths
        : undefined;

    upsertRule({
      ...(existing ? { id: existing.id } : {}),
      title: trimmedTitle,
      amount,
      kind,
      frequency,
      pocketId,
      startDateISO: start,
      ...(end ? { endDateISO: end } : {}),
      ...(frequency !== 'once' ? { dayOfMonth: dayNumber } : {}),
      ...(frequency === 'semiannual'
        ? {
            semiannualMonths:
              preserveMonths ?? [originalMonth, ((originalMonth + 5) % 12) + 1],
          }
        : {}),
      category: category.trim(),
      active,
    });
    navigation.goBack();
  };

  return (
    <SheetFormLayout
      title={existing ? 'Editar movimiento' : 'Nuevo movimiento'}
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
            title={existing ? 'Guardar cambios' : 'Guardar movimiento'}
            variant="primary"
            layout={{ flex: 1 }}
            onPress={save}
          />
        </View>
      }
    >
      <TextField
        label="Nombre"
        value={title}
        placeholder="Ej. Salario o arriendo"
        onChangeText={(nextText) => {
          setTitle(nextText);
          if (errors.title) setErrors((prev) => ({ ...prev, title: undefined }));
        }}
        error={errors.title}
      />

      <SegmentedControl<MovementKind>
        options={[
          { value: 'income', label: 'Ingreso' },
          { value: 'expense', label: 'Gasto' },
        ]}
        value={kind}
        onChange={setKind}
        fullWidth
      />

      <MoneyInput
        label="Monto"
        value={amount}
        onChangeValue={(value) => {
          setAmount(value);
          if (errors.amount) setErrors((prev) => ({ ...prev, amount: undefined }));
        }}
        error={errors.amount}
      />

      <View layout={{ gap: spacing.xs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.labelMd.fontSize}
          lineHeight={typography.labelMd.lineHeight}
          fontWeight={typography.labelMd.fontWeight}
        >
          Frecuencia
        </Text>
        <View layout={{ gap: spacing.xs }}>
          <View layout={{ flexDirection: 'row', gap: spacing.xs }}>
            {FREQUENCY_OPTIONS.slice(0, 2).map((opt) => (
              <FrequencyOptionCard
                key={opt.value}
                label={opt.label}
                detail={opt.detail}
                selected={frequency === opt.value}
                onPress={() => setFrequency(opt.value)}
              />
            ))}
          </View>
          <View layout={{ flexDirection: 'row', gap: spacing.xs }}>
            {FREQUENCY_OPTIONS.slice(2, 4).map((opt) => (
              <FrequencyOptionCard
                key={opt.value}
                label={opt.label}
                detail={opt.detail}
                selected={frequency === opt.value}
                onPress={() => setFrequency(opt.value)}
              />
            ))}
          </View>
        </View>
        {frequency === 'semiannual' ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            Se repite en el mes inicial y seis meses después.
          </Text>
        ) : null}
      </View>

      <TextField
        label="Fecha inicial (AAAA-MM-DD)"
        value={start}
        placeholder="2026-03-15"
        onBeforeTextChange={handleBeforeDateChange}
        onChangeText={handleStartChange}
        quickActions={startQuickActions}
        error={errors.start}
      />

      {frequency !== 'once' ? (
        <View layout={{ gap: spacing.md }}>
          <TextField
            label="Día del mes (1–31)"
            value={day}
            placeholder="15"
            onBeforeTextChange={handleBeforeDayChange}
            onChangeText={(nextText) => {
              setDay(nextText);
              setDayEditedManually(true);
              if (errors.day) setErrors((prev) => ({ ...prev, day: undefined }));
            }}
            quickActions={dayQuickActions}
            error={errors.day}
          />
          <TextField
            label="Fecha final opcional (AAAA-MM-DD)"
            value={end}
            placeholder="Sin fecha límite"
            onBeforeTextChange={handleBeforeDateChange}
            onChangeText={(nextText) => {
              setEnd(nextText);
              if (errors.end) setErrors((prev) => ({ ...prev, end: undefined }));
            }}
            error={errors.end}
          />
        </View>
      ) : null}

      <View layout={{ gap: spacing.xs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.labelMd.fontSize}
          lineHeight={typography.labelMd.lineHeight}
          fontWeight={typography.labelMd.fontWeight}
        >
          Bolsillo
        </Text>
        <SegmentedControl<PocketId>
          options={[
            { value: 'operating', label: 'Operativa' },
            { value: 'remunerated', label: 'Remunerado' },
          ]}
          value={pocketId}
          onChange={setPocketId}
          fullWidth
        />
      </View>

      <TextField
        label="Categoría opcional"
        value={category}
        placeholder="Ej. Hogar, Nómina, Servicios"
        onChangeText={setCategory}
      />

      <Card variant="surface" padding={spacing.md}>
        <ToggleSwitch
          label="Incluir en la proyección"
          value={active}
          onValueChange={setActive}
        />
      </Card>

      {existing ? (
        <View layout={{ gap: spacing.xs }}>
          {confirmDelete ? (
            <Card variant="warning" padding={spacing.md} layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onWarningContainer}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                Se eliminarán también las excepciones y marcas de este movimiento.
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
                    deleteRule(existing.id);
                    navigation.goBack();
                  }}
                />
              </View>
            </Card>
          ) : (
            <Button
              title="Eliminar movimiento"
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
