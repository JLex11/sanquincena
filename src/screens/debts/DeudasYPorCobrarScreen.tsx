import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimationCurve,
  Image,
  ScrollView,
  ScrollViewContent,
  TapGestureRecognizer,
  Text,
  View,
  type ViewRef,
  useSafeAreaInsets,
} from 'nitro-ui-renderer';
import { SharedElement } from 'nitro-ui-navigation';
import { icons } from '../../assets/icons';
import {
  Badge,
  Button,
  Card,
  EmptyStateCard,
  FloatingHeader,
  FloatingIconButton,
  SegmentedControl,
  ToggleSwitch,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
} from '../../components/ui';
import { generateDebtSchedule } from '../../domain/amortization';
import { formatCOP, formatSpanishDate } from '../../domain/format';
import type { Debt, Receivable } from '../../domain/types';
import type {
  DebtsStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types';
import { useFinancialStore } from '../../state/FinancialStore';
import { useTheme } from '../../theme/tokens';

export interface DeudasYPorCobrarScreenProps {
  navigation: StackNavigationProp<DebtsStackParamList, 'DeudasHome'>;
  route: ScreenRouteProp<DebtsStackParamList, 'DeudasHome'>;
}

type SegmentTab = 'debts' | 'receivables';

function formatRateEA(rateEA: number): string {
  const pct = Number.isFinite(rateEA) ? Math.max(0, rateEA * 100) : 0;
  return Number(pct.toFixed(2)).toString();
}

function safeFormatSpanishDate(dateISO: string): string {
  try {
    return formatSpanishDate(dateISO, 'medium');
  } catch {
    return dateISO;
  }
}

interface DebtCardItemProps {
  debt: Debt;
  todayISO: string;
  onOpenDetail: (debtId: string) => void;
  onOpenSimulator: (debtId: string) => void;
}

function DebtCardItem({
  debt,
  todayISO,
  onOpenDetail,
  onOpenSimulator,
}: DebtCardItemProps) {
  const { colors, spacing, radii, typography, motion, fonts } = useTheme();
  const detailViewRef = useRef<ViewRef | null>(null);
  const onOpenDetailRef = useRef(onOpenDetail);
  const debtIdRef = useRef(debt.id);
  onOpenDetailRef.current = onOpenDetail;
  debtIdRef.current = debt.id;

  const [tapGesture] = useState(() => new TapGestureRecognizer());
  const gestureRecognizers = useMemo(() => [tapGesture], [tapGesture]);

  useEffect(() => {
    tapGesture.onTap = () => {
      const view = detailViewRef.current;
      if (view) {
        view
          .animate(motion.stateChange * 0.5, AnimationCurve.EaseOut, () => {
            view.setScale(0.985, 0.985, 1);
          })
          .startAnimation();
        view
          .animateSpring(motion.stateChange, 0.85, () => {
            view.setScale(1, 1, 1);
          })
          .startAnimation(motion.stateChange * 0.45);
      }
      onOpenDetailRef.current(debtIdRef.current);
    };
  }, [tapGesture, motion.stateChange]);

  useEffect(() => {
    return () => {
      tapGesture.dispose();
    };
  }, [tapGesture]);

  const schedule = useMemo(
    () => generateDebtSchedule(debt, todayISO),
    [debt, todayISO],
  );

  const isSettled = debt.balance <= 0;
  const firstRow = schedule.rows[0];
  const isNegAmort = !isSettled && schedule.negativeAmortization;

  const capitalPart = isSettled
    ? 0
    : isNegAmort
      ? 0
      : Math.max(0, firstRow?.principal ?? 0);
  const interestPart = isSettled ? 0 : Math.max(0, firstRow?.interest ?? 0);
  const totalSplit = Math.max(1, capitalPart + interestPart);
  const capitalWeight = isSettled
    ? 1000
    : isNegAmort
      ? 0
      : Math.round((capitalPart / totalSplit) * 1000);
  const interestWeight = Math.max(0, 1000 - capitalWeight);

  const remainingLabel = isSettled
    ? 'Saldada · $0'
    : isNegAmort || schedule.payoffMonths === null
      ? 'Cuota no cubre intereses'
      : `${schedule.payoffMonths} ${schedule.payoffMonths === 1 ? 'cuota restante' : 'cuotas restantes'}`;

  return (
    <SharedElement id={`debt-${debt.id}`}>
      <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
        <View
          ref={detailViewRef}
          gestureRecognizers={gestureRecognizers}
          isUserInteractionEnabled
          layout={{ gap: spacing.md }}
        >
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: spacing.md,
            }}
          >
            <View layout={{ flex: 1, gap: 3 }}>
              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: spacing.xs,
                }}
              >
                <Text
                  color={colors.onSurface}
                  fontSize={typography.titleLg.fontSize}
                  lineHeight={typography.titleLg.lineHeight}
                  fontWeight={typography.titleLg.fontWeight}
                  numberOfLines={2}
                  layout={{ flexShrink: 1 }}
                >
                  {debt.name}
                </Text>
                {!debt.active ? (
                  <Badge label="Pausada" tone="warning" />
                ) : null}
              </View>

              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
                numberOfLines={1}
              >
                {`${debt.kind === 'credit_card' ? 'Tarjeta' : 'Préstamo'} · ${formatRateEA(debt.annualRateEA)}% E.A. · Corte ${debt.cutoffDay} · Pago ${debt.paymentDay}`}
              </Text>
            </View>

            <View layout={{ alignItems: 'flex-end', gap: 2 }}>
              <Text
                color={isSettled ? colors.primary : colors.onSurface}
                font={fonts.tabularBold}
                fontSize={typography.titleLg.fontSize}
                lineHeight={typography.titleLg.lineHeight}
                numberOfLines={1}
              >
                {formatCOP(debt.balance)}
              </Text>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelSm.fontSize}
                lineHeight={typography.labelSm.lineHeight}
                fontWeight={typography.labelSm.fontWeight}
              >
                {isSettled ? 'Saldada' : 'Saldo actual'}
              </Text>
            </View>
          </View>

          <View layout={{ gap: spacing.xs }}>
            <View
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
                fontWeight={typography.bodySm.fontWeight}
              >
                {`Cuota: ${formatCOP(debt.monthlyPayment)}`}
              </Text>
              <Text
                color={isNegAmort ? colors.error : colors.primary}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight="semibold"
                numberOfLines={1}
              >
                {remainingLabel}
              </Text>
            </View>

            <View
              layout={{
                flexDirection: 'row',
                height: 6,
                width: '100%',
                overflow: 'hidden',
              }}
              style={{
                background: colors.surfaceContainerHigh,
                cornerRadius: radii.full,
              }}
            >
              {capitalWeight > 0 ? (
                <View
                  layout={{ flex: capitalWeight, height: 6 }}
                  style={{ background: colors.primary }}
                />
              ) : null}
              {interestWeight > 0 ? (
                <View
                  layout={{ flex: interestWeight, height: 6 }}
                  style={{
                    background: isNegAmort ? colors.error : colors.tertiary,
                  }}
                />
              ) : null}
            </View>

            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: spacing.sm,
              }}
            >
              <Text
                color={colors.onSurfaceVariant}
                font={fonts.tabularRegular}
                fontSize={typography.labelSm.fontSize}
                lineHeight={typography.labelSm.lineHeight}
              >
                {`Capital: ${formatCOP(capitalPart)}`}
              </Text>
              <Text
                color={isNegAmort ? colors.error : colors.onSurfaceVariant}
                font={fonts.tabularRegular}
                fontSize={typography.labelSm.fontSize}
                lineHeight={typography.labelSm.lineHeight}
              >
                {`Interés: ${formatCOP(interestPart)}`}
              </Text>
            </View>
          </View>

          {isNegAmort ? (
            <Text
              color={colors.error}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
            >
              La cuota mensual no cubre los intereses; aumenta la cuota o haz un abono extra.
            </Text>
          ) : null}
        </View>

        <View
          layout={{ height: 1 }}
          style={{ background: colors.outlineVariant }}
        />

        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.sm,
          }}
        >
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            fontWeight={typography.labelSm.fontWeight}
            layout={{ flexShrink: 1 }}
          >
            Se detiene al llegar a $0
          </Text>
          <Button
            title="Simular abono extra"
            variant="tonal"
            size="sm"
            disabled={isSettled}
            onPress={() => onOpenSimulator(debt.id)}
          />
        </View>
      </Card>
    </SharedElement>
  );
}

interface ReceivableRowItemProps {
  receivable: Receivable;
  todayISO: string;
  onEdit: (receivableId: string) => void;
  onToggleIncluded: (receivableId: string, next: boolean) => void;
}

function ReceivableRowItem({
  receivable,
  todayISO,
  onEdit,
  onToggleIncluded,
}: ReceivableRowItemProps) {
  const { colors, spacing, typography, fonts } = useTheme();
  const onEditRef = useRef(onEdit);
  const recIdRef = useRef(receivable.id);
  onEditRef.current = onEdit;
  recIdRef.current = receivable.id;

  const [tapGesture] = useState(() => new TapGestureRecognizer());
  const gestureRecognizers = useMemo(() => [tapGesture], [tapGesture]);

  useEffect(() => {
    tapGesture.onTap = () => {
      onEditRef.current(recIdRef.current);
    };
  }, [tapGesture]);

  useEffect(() => {
    return () => {
      tapGesture.dispose();
    };
  }, [tapGesture]);

  const isOverdue =
    !receivable.collected && receivable.expectedDateISO < todayISO;

  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        gap: spacing.md,
      }}
      style={{
        opacity: receivable.collected ? 0.65 : 1,
      }}
    >
      <View
        gestureRecognizers={gestureRecognizers}
        isUserInteractionEnabled
        layout={{ flex: 1, gap: 2 }}
      >
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: spacing.xs,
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
            {receivable.debtor}
          </Text>
          {receivable.collected ? (
            <Badge label="Cobrado" tone="primary" />
          ) : isOverdue ? (
            <Badge label="Vencida" tone="error" />
          ) : null}
        </View>

        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={1}
        >
          {receivable.title}
        </Text>

        <Text
          color={isOverdue ? colors.error : colors.onSurfaceVariant}
          fontSize={typography.labelSm.fontSize}
          lineHeight={typography.labelSm.lineHeight}
          fontWeight={typography.labelSm.fontWeight}
        >
          {`Recaudo estimado: ${safeFormatSpanishDate(receivable.expectedDateISO)}`}
        </Text>
      </View>

      <View
        layout={{
          alignItems: 'flex-end',
          gap: spacing.xs,
        }}
      >
        <Text
          color={receivable.collected ? colors.onSurfaceVariant : colors.primary}
          font={fonts.tabularBold}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          numberOfLines={1}
        >
          {formatCOP(receivable.amount)}
        </Text>
        <ToggleSwitch
          accessibilityLabel={`Incluir ${receivable.title} en la proyección`}
          value={receivable.includedInProjection}
          disabled={receivable.collected}
          onValueChange={(next) => onToggleIncluded(receivable.id, next)}
        />
      </View>
    </View>
  );
}

export function DeudasYPorCobrarScreen({
  navigation,
}: DeudasYPorCobrarScreenProps) {
  const { state, todayISO, toggleReceivableIncluded } = useFinancialStore();
  const { colors, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const [segment, setSegment] = useState<SegmentTab>('debts');

  const totalDebtBalance = useMemo(
    () =>
      state.debts.reduce(
        (acc, debt) => acc + (debt.active ? Math.max(0, debt.balance) : 0),
        0,
      ),
    [state.debts],
  );

  const totalPendingReceivables = useMemo(
    () =>
      state.receivables.reduce(
        (acc, rec) => acc + (rec.collected ? 0 : Math.max(0, rec.amount)),
        0,
      ),
    [state.receivables],
  );

  const segmentOptions = useMemo(
    () => [
      {
        value: 'debts' as const,
        label: `Deudas (${formatCOP(totalDebtBalance, { compact: true })})`,
      },
      {
        value: 'receivables' as const,
        label: `Me deben (${formatCOP(totalPendingReceivables, { compact: true })})`,
      },
    ],
    [totalDebtBalance, totalPendingReceivables],
  );

  const handleOpenAdd = () => {
    if (segment === 'debts') {
      navigation.navigate('DeudaFormSheet', {});
    } else {
      navigation.navigate('PorCobrarFormSheet', {});
    }
  };

  return (
    <View
      layout={{ flex: 1 }}
      style={{ background: colors.background }}
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        layout={{ flex: 1 }}
      >
        <ScrollViewContent
          layout={{
            paddingHorizontal: spacing.pageMargin,
            paddingTop: getFloatingHeaderContentOffset(insets.top),
            paddingBottom: getFloatingBottomContentOffset(insets.bottom),
            gap: spacing.md,
          }}
        >
          <SegmentedControl
            fullWidth
            options={segmentOptions}
            value={segment}
            onChange={setSegment}
          />

          {segment === 'debts' ? (
            state.debts.length === 0 ? (
              <EmptyStateCard
                title="Sin deudas registradas"
                description="Agrega tus tarjetas de crédito o préstamos para calcular capital vs. intereses E.A., detener cuotas al llegar a $0 y simular abonos extra."
                icon={
                  <Image
                    image={icons.debts}
                    layout={{ width: 22, height: 22 }}
                    style={{ tintColor: colors.primary }}
                  />
                }
                primaryAction={{
                  label: 'Agregar deuda',
                  onPress: () => navigation.navigate('DeudaFormSheet', {}),
                }}
              />
            ) : (
              <>
                {state.debts.map((debt) => (
                  <DebtCardItem
                    key={debt.id}
                    debt={debt}
                    todayISO={debt.scheduleStartDateISO ?? state.anchorDateISO}
                    onOpenDetail={(debtId) =>
                      navigation.navigate('DeudaDetalle', { debtId })
                    }
                    onOpenSimulator={(debtId) =>
                      navigation.navigate('SimularAbonoSheet', { debtId })
                    }
                  />
                ))}
                <Button
                  title="Agregar otra deuda"
                  variant="secondary"
                  fullWidth
                  onPress={() => navigation.navigate('DeudaFormSheet', {})}
                />
              </>
            )
          ) : (
            <>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                Activa el interruptor para incluir o excluir cada recaudo en tu proyección de flujo de caja.
              </Text>

              {state.receivables.length === 0 ? (
                <EmptyStateCard
                  title="Sin cuentas por cobrar"
                  description="Registra préstamos a terceros o cobros pendientes con fecha estimada y decide con un toque si entran en la proyección."
                  icon={
                    <Image
                      image={icons.plus}
                      layout={{ width: 20, height: 20 }}
                      style={{ tintColor: colors.primary }}
                    />
                  }
                  primaryAction={{
                    label: 'Agregar por cobrar',
                    onPress: () =>
                      navigation.navigate('PorCobrarFormSheet', {}),
                  }}
                />
              ) : (
                <>
                  <Card variant="surface" padding={0}>
                    {state.receivables.map((rec, index) => (
                      <View key={rec.id}>
                        {index > 0 ? (
                          <View
                            layout={{ height: 1 }}
                            style={{ background: colors.outlineVariant }}
                          />
                        ) : null}
                        <ReceivableRowItem
                          receivable={rec}
                          todayISO={todayISO}
                          onEdit={(receivableId) =>
                            navigation.navigate('PorCobrarFormSheet', {
                              receivableId,
                            })
                          }
                          onToggleIncluded={(receivableId, next) =>
                            toggleReceivableIncluded(receivableId, next)
                          }
                        />
                      </View>
                    ))}
                  </Card>

                  <Button
                    title="Agregar cuenta por cobrar"
                    variant="secondary"
                    fullWidth
                    onPress={() =>
                      navigation.navigate('PorCobrarFormSheet', {})
                    }
                  />
                </>
              )}
            </>
          )}
        </ScrollViewContent>
      </ScrollView>

      <FloatingHeader
        title="Deudas y por cobrar"
        rightContent={
          <FloatingIconButton
            icon={icons.plus}
            accessibilityLabel={segment === 'debts' ? 'Agregar deuda' : 'Agregar cuenta por cobrar'}
            onPress={handleOpenAdd}
          />
        }
      />
    </View>
  );
}
