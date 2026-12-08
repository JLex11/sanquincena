import type { MovementFrequency, MovementKind, PocketId } from './types'

/**
 * Contextual forms for the movements people register most often. A template
 * owns its own mini-form: it fixes the kind/category/frequency and decides
 * which single question (payday, billing day, provider, budget) the user still
 * has to answer. It never creates a different kind of rule.
 */
export type MovementTemplateId =
  | 'salary'
  | 'extra_income'
  | 'rent_income'
  | 'rent'
  | 'utilities'
  | 'subscriptions'
  | 'groceries'
  | 'health'
  | 'education'

/** Body layout rendered by MovementTemplateForm. */
export type MovementTemplateLayout =
  | 'salary'
  | 'billing'
  | 'provider'
  | 'subscription'
  | 'groceries'
  | 'extra_income'
  | 'education'

export interface MovementTemplateProvider {
  id: string
  label: string
  /** Title stored in the rule; empty when the option is free text. */
  title: string
}

export interface MovementTemplate {
  id: MovementTemplateId
  label: string
  detail: string
  /** Picker group; incomes first, then expenses. */
  group: 'income' | 'expense'
  /** Shown in the first picker screen; the rest live under "Más tipos". */
  primary: boolean
  layout: MovementTemplateLayout
  kind: MovementKind
  category: string
  frequency: MovementFrequency
  title?: string
  /** Sheet title, e.g. "Salario". */
  formTitle: string
  /** Label of the amount input, e.g. "¿Cuánto te pagan?". */
  amountLabel: string
  /** Primary button label, e.g. "Registrar salario". */
  ctaLabel: string
  /** One-line context for templates that still need a name. */
  titlePlaceholder?: string
  /** Chips for provider/subscription layouts. */
  providers?: ReadonlyArray<MovementTemplateProvider>
  providersLabel?: string
  /** Monthly payment-day question (billing, provider, subscription, education). */
  dayLabel?: string
  defaultDay?: number
  /** The amount changes every cycle (utilities, groceries), so it is suggested, not prefilled. */
  amountIsVariable?: boolean
  /** Offers the monthly budget buffer for variable expenses like groceries. */
  allowsMonthlyBuffer?: boolean
  /** Extra frequencies the user can pick inside the contextual form. */
  frequencyChoices?: ReadonlyArray<MovementFrequency>
  /** Placeholder for the optional note of one-off incomes. */
  notePlaceholder?: string
}

const UTILITY_PROVIDERS: ReadonlyArray<MovementTemplateProvider> = [
  { id: 'energy', label: 'Energía', title: 'Energía' },
  { id: 'water', label: 'Agua', title: 'Agua' },
  { id: 'gas', label: 'Gas', title: 'Gas' },
  { id: 'internet', label: 'Internet', title: 'Internet' },
  { id: 'phone', label: 'Telefonía', title: 'Telefonía' },
  { id: 'other', label: 'Otro', title: '' },
]

const SUBSCRIPTION_PROVIDERS: ReadonlyArray<MovementTemplateProvider> = [
  { id: 'netflix', label: 'Netflix', title: 'Netflix' },
  { id: 'spotify', label: 'Spotify', title: 'Spotify' },
  { id: 'disney', label: 'Disney+', title: 'Disney+' },
  { id: 'youtube', label: 'YouTube', title: 'YouTube Premium' },
  { id: 'icloud', label: 'iCloud', title: 'iCloud' },
  { id: 'hbo', label: 'HBO Max', title: 'HBO Max' },
  { id: 'other', label: 'Otro', title: '' },
]

export const MOVEMENT_TEMPLATES: ReadonlyArray<MovementTemplate> = [
  {
    id: 'salary',
    label: 'Salario',
    detail: 'Salario mensual o quincenal',
    group: 'income',
    primary: true,
    layout: 'salary',
    kind: 'income',
    category: 'Ingresos',
    frequency: 'semimonthly',
    title: 'Salario',
    formTitle: 'Salario',
    amountLabel: '¿Cuánto te pagan?',
    ctaLabel: 'Registrar salario',
  },
  {
    id: 'extra_income',
    label: 'Ingreso extra',
    detail: 'Venta, bono o reembolso',
    group: 'income',
    primary: true,
    layout: 'extra_income',
    kind: 'income',
    category: 'Ingresos',
    frequency: 'once',
    formTitle: 'Ingreso extra',
    amountLabel: '¿Cuánto recibiste?',
    ctaLabel: 'Registrar ingreso',
    titlePlaceholder: 'Ej. Venta de una bici',
    notePlaceholder: 'Ej. Venta, bono o reembolso',
  },
  {
    id: 'rent_income',
    label: 'Arriendo recibido',
    detail: 'Ingreso mensual',
    group: 'income',
    primary: false,
    layout: 'billing',
    kind: 'income',
    category: 'Ingresos',
    frequency: 'monthly',
    title: 'Arriendo recibido',
    formTitle: 'Arriendo recibido',
    amountLabel: '¿Cuánto recibes?',
    ctaLabel: 'Registrar arriendo',
    dayLabel: '¿Qué día te lo pagan?',
    defaultDay: 1,
  },
  {
    id: 'rent',
    label: 'Arriendo',
    detail: 'Gasto fijo de vivienda',
    group: 'expense',
    primary: true,
    layout: 'billing',
    kind: 'expense',
    category: 'Vivienda',
    frequency: 'monthly',
    title: 'Arriendo',
    formTitle: 'Arriendo',
    amountLabel: '¿Cuánto pagas?',
    ctaLabel: 'Registrar arriendo',
    dayLabel: '¿Qué día pagas el arriendo?',
    defaultDay: 1,
  },
  {
    id: 'utilities',
    label: 'Servicios públicos',
    detail: 'Energía, agua, gas o internet',
    group: 'expense',
    primary: true,
    layout: 'provider',
    kind: 'expense',
    category: 'Servicios',
    frequency: 'monthly',
    formTitle: 'Servicio público',
    amountLabel: '¿Cuánto pagas?',
    ctaLabel: 'Registrar servicio',
    providersLabel: '¿Qué servicio?',
    providers: UTILITY_PROVIDERS,
    dayLabel: '¿Qué día llega la factura?',
    defaultDay: 15,
    amountIsVariable: true,
  },
  {
    id: 'subscriptions',
    label: 'Suscripciones',
    detail: 'Streaming, apps y membresías',
    group: 'expense',
    primary: true,
    layout: 'subscription',
    kind: 'expense',
    category: 'Ocio',
    frequency: 'monthly',
    formTitle: 'Suscripción',
    amountLabel: '¿Cuánto cuesta?',
    ctaLabel: 'Añadir suscripción',
    providersLabel: '¿Cuál?',
    providers: SUBSCRIPTION_PROVIDERS,
    dayLabel: '¿Qué día se cobra?',
    defaultDay: 15,
    titlePlaceholder: 'Ej. Netflix',
  },
  {
    id: 'groceries',
    label: 'Mercado',
    detail: 'Compra del mes',
    group: 'expense',
    primary: true,
    layout: 'groceries',
    kind: 'expense',
    category: 'Comida',
    frequency: 'once',
    title: 'Mercado',
    formTitle: 'Mercado',
    amountLabel: '¿Cuánto gastaste?',
    ctaLabel: 'Registrar gasto',
    amountIsVariable: true,
    allowsMonthlyBuffer: true,
  },
  {
    id: 'health',
    label: 'Salud',
    detail: 'Seguro o salud prepagada',
    group: 'expense',
    primary: false,
    layout: 'billing',
    kind: 'expense',
    category: 'Salud',
    frequency: 'monthly',
    title: 'Salud',
    formTitle: 'Salud',
    amountLabel: '¿Cuánto pagas?',
    ctaLabel: 'Registrar gasto',
    dayLabel: '¿Qué día pagas?',
    defaultDay: 15,
  },
  {
    id: 'education',
    label: 'Educación',
    detail: 'Colegio o universidad',
    group: 'expense',
    primary: false,
    layout: 'education',
    kind: 'expense',
    category: 'Educacion',
    frequency: 'monthly',
    title: 'Educación',
    formTitle: 'Educación',
    amountLabel: '¿Cuánto pagas?',
    ctaLabel: 'Registrar gasto',
    dayLabel: '¿Qué día pagas?',
    defaultDay: 1,
    frequencyChoices: ['monthly', 'semiannual'],
  },
]

export function getMovementTemplate(id: string | undefined): MovementTemplate | undefined {
  if (!id) return undefined
  return MOVEMENT_TEMPLATES.find((template) => template.id === id)
}

export interface MovementTemplateDefaults {
  kind: MovementKind
  title: string
  category: string
  frequency: MovementFrequency
  dayOfMonth?: number
  semimonthlyDays?: [number, number]
  pocketId: PocketId
}

export interface MovementTemplateDefaultsOptions {
  /** Provider chosen for provider/subscription templates. */
  providerId?: string
}

/**
 * Initial values a contextual form starts from. Monthly templates start on a
 * sensible preset day so the user only confirms it; salary keeps the Colombian
 * 15/30 payroll days.
 */
export function movementTemplateDefaults(
  template: MovementTemplate,
  options: MovementTemplateDefaultsOptions = {},
): MovementTemplateDefaults {
  const provider = template.providers?.find((item) => item.id === options.providerId)
  const usesDayOfMonth =
    template.layout === 'billing' ||
    template.layout === 'provider' ||
    template.layout === 'subscription' ||
    template.layout === 'education'

  return {
    kind: template.kind,
    title: provider ? provider.title : (template.title ?? ''),
    category: template.category,
    frequency: template.frequency,
    ...(usesDayOfMonth ? { dayOfMonth: template.defaultDay ?? 1 } : {}),
    ...(template.frequency === 'semimonthly'
      ? { semimonthlyDays: [15, 30] as [number, number] }
      : {}),
    pocketId: 'operating',
  }
}
