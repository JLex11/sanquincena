export const SCHEMA_VERSION = 1 as const;

export type PocketId = 'operating' | 'remunerated';

export interface PocketState {
  operatingBalance: number;
  remuneratedBalance: number;
  remuneratedRateEA: number;
}

export type MovementFrequency =
  | 'once'
  | 'monthly'
  | 'semiannual'
  | 'monthly_buffer';

export type MovementKind = 'income' | 'expense';

export interface MovementRule {
  id: string;
  title: string;
  kind: MovementKind;
  amount: number;
  frequency: MovementFrequency;
  startDateISO: string;
  endDateISO?: string;
  dayOfMonth?: number;
  semiannualMonths?: [number, number];
  pocketId: PocketId;
  category: string;
  active: boolean;
}

export interface OccurrenceException {
  key: string;
  ruleId: string;
  originalDateISO: string;
  skipped?: boolean;
  overrideAmount?: number;
  overrideDateISO?: string;
  overrideTitle?: string;
}

export interface PocketTransfer {
  id: string;
  from: PocketId;
  to: PocketId;
  amount: number;
  dateISO: string;
  note?: string;
  completedAtISO?: string;
}

export type DebtKind = 'credit_card' | 'loan';

export interface ExtraPaymentRecord {
  id: string;
  dateISO: string;
  amount: number;
  deductFromOperating?: boolean;
}

export interface Debt {
  id: string;
  name: string;
  kind: DebtKind;
  balance: number;
  monthlyPayment: number;
  annualRateEA: number;
  cutoffDay: number;
  paymentDay: number;
  extraPayments: ExtraPaymentRecord[];
  active: boolean;
  scheduleStartDateISO?: string;
  payments?: DebtPaymentRecord[];
}

export interface DebtPaymentRecord {
  id: string;
  paidDateISO: string;
  dueDateISO: string;
  payment: number;
  interest: number;
  principal: number;
  startingBalance: number;
  endingBalance: number;
  cashDebited: boolean;
  reversed?: boolean;
  reversalBlocked?: boolean;
}

export interface Receivable {
  id: string;
  debtor: string;
  title: string;
  amount: number;
  expectedDateISO: string;
  includedInProjection: boolean;
  collected: boolean;
  /** Amount credited since the last balance reconciliation, if recorded by this app. */
  collectionCredit?: number;
}

export interface SimulationPatch {
  enabled: boolean;
  extraMonthlyIncome: number;
  extraMonthlyExpense: number;
  oneTimeDeltaToday: number;
  extraDebtMonthlyPayment: number;
  remuneratedRateOverrideEA?: number;
}

export interface FinancialState {
  schemaVersion: typeof SCHEMA_VERSION;
  initialized: boolean;
  anchorDateISO: string;
  pendingSinceISO?: string;
  lastReconciledAt?: string;
  /** Date through which past daily yield has been incorporated in the pocket balance. */
  cashAccruedThroughISO?: string;
  pockets: PocketState;
  liquidityFloor: number;
  rules: MovementRule[];
  exceptions: Record<string, OccurrenceException>;
  paidOccurrenceKeys: Record<string, boolean>;
  paidOccurrenceAdjustments?: Record<string, { pocketId: PocketId; amount: number }>;
  paidOccurrenceSnapshots?: Record<string, {
    title: string;
    category: string;
    kind: MovementKind;
    amount: number;
    pocketId: PocketId;
    scheduledDateISO: string;
  }>;
  transfers: PocketTransfer[];
  debts: Debt[];
  receivables: Receivable[];
}

export type ThemeMode = 'light' | 'dark' | 'auto';

export interface AppPreferences {
  themeMode: ThemeMode;
  defaultHorizonDays: 90 | 365;
}

export interface DailyProjectionPoint {
  dateISO: string;
  operatingBalance: number;
  remuneratedBalance: number;
  total: number;
  belowFloor: boolean;
}

export type TimelineEventSource = 'rule' | 'debt' | 'receivable' | 'transfer' | 'yield';

export interface TimelineEvent {
  id: string;
  key: string;
  /** Date at which the event is included in the projection. */
  dateISO: string;
  /** Actual due or scheduled date, including an occurrence override. */
  scheduledDateISO: string;
  originalDateISO: string;
  source: TimelineEventSource;
  kind: 'income' | 'expense' | 'transfer';
  title: string;
  category: string;
  amount: number;
  pocketId: PocketId;
  toPocketId?: PocketId;
  ruleId?: string;
  debtId?: string;
  receivableId?: string;
  transferId?: string;
  paid: boolean;
  skipped: boolean;
  isException: boolean;
  historicalAmountUnknown?: boolean;
  historicalDetailsUnknown?: boolean;
  interestAmount?: number;
  principalAmount?: number;
  balanceAfter: number;
}

export interface FloorBreachAlert {
  dateISO: string;
  projectedTotal: number;
  liquidityFloor: number;
  deficit: number;
}

export interface ProjectionOptions {
  startDateISO: string;
  horizonDays: number;
  simulation?: SimulationPatch;
}

export interface ProjectionResult {
  /** The requested projection exceeded the range in which COP amounts are exact. */
  error?: string;
  points: DailyProjectionPoint[];
  timelineEvents: TimelineEvent[];
  floorBreaches: FloorBreachAlert[];
  lowestPoint: DailyProjectionPoint | null;
  projectedEndTotal: number;
  projectedTotalInterestEarned: number;
}

export interface DebtScheduleRow {
  monthIndex: number;
  dateISO: string;
  startingBalance: number;
  payment: number;
  interest: number;
  principal: number;
  endingBalance: number;
}

export interface DebtScheduleResult {
  rows: DebtScheduleRow[];
  payoffMonths: number | null;
  totalInterest: number;
  negativeAmortization: boolean;
}

export interface ExtraPaymentSimulation {
  /** Null means the debt does not reach zero within the simulation horizon. */
  baselineMonths: number | null;
  simulatedMonths: number | null;
  monthsSaved: number | null;
  baselineInterest: number | null;
  simulatedInterest: number | null;
  interestSaved: number | null;
  horizonMonths: number;
  cappedExtraAmount: number;
}

export interface ReconcileBalanceInput {
  operatingBalance?: number;
  remuneratedBalance?: number;
  totalOperatingAdjustment?: number;
}

export type ImportBackupResult =
  | { ok: true; state: FinancialState; preferences?: AppPreferences }
  | { ok: false; error: string };
