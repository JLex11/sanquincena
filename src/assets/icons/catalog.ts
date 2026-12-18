import type { TabBarSymbol } from 'nitro-ui-navigation'

type PhosphorWeight = 'thin' | 'light' | 'regular' | 'bold' | 'fill' | 'duotone'
export type IconDefinition = {
  sfSymbol: TabBarSymbol['sfSymbol']
  /**
   * SF Symbol relleno para estados activos en iOS 16. Si falta, iOS conserva
   * `sfSymbol`; Android usa siempre la variante `fill` de Phosphor.
   */
  filledSfSymbol?: TabBarSymbol['sfSymbol']
  phosphor: string
  weight: PhosphorWeight
}

export const iconCatalog = {
  alert: {
    sfSymbol: 'exclamationmark.triangle',
    filledSfSymbol: 'exclamationmark.triangle.fill',
    phosphor: 'warning',
    weight: 'regular',
  },
  arrow: { sfSymbol: 'chevron.right', phosphor: 'caret-right', weight: 'regular' },
  arrowRight: { sfSymbol: 'arrow.right', phosphor: 'arrow-right', weight: 'regular' },
  arrowUp: { sfSymbol: 'arrow.up', phosphor: 'arrow-up', weight: 'regular' },
  bank: {
    sfSymbol: 'building.columns',
    filledSfSymbol: 'building.columns.fill',
    phosphor: 'bank',
    weight: 'regular',
  },
  bell: { sfSymbol: 'bell', filledSfSymbol: 'bell.fill', phosphor: 'bell', weight: 'regular' },
  bookmark: {
    sfSymbol: 'bookmark',
    filledSfSymbol: 'bookmark.fill',
    phosphor: 'bookmark-simple',
    weight: 'regular',
  },
  briefcase: {
    sfSymbol: 'briefcase',
    filledSfSymbol: 'briefcase.fill',
    phosphor: 'briefcase',
    weight: 'regular',
  },
  calendar: { sfSymbol: 'calendar', phosphor: 'calendar', weight: 'regular' },
  calendarCheck: {
    sfSymbol: 'calendar.badge.checkmark',
    phosphor: 'calendar-check',
    weight: 'regular',
  },
  calendarClock: { sfSymbol: 'calendar.badge.clock', phosphor: 'calendar-dots', weight: 'regular' },
  car: { sfSymbol: 'car', filledSfSymbol: 'car.fill', phosphor: 'car', weight: 'regular' },
  camera: {
    sfSymbol: 'camera',
    filledSfSymbol: 'camera.fill',
    phosphor: 'camera',
    weight: 'regular',
  },
  chart: {
    sfSymbol: 'chart.pie',
    filledSfSymbol: 'chart.pie.fill',
    phosphor: 'chart-pie',
    weight: 'regular',
  },
  chat: {
    sfSymbol: 'bubble.left.and.bubble.right',
    filledSfSymbol: 'bubble.left.and.bubble.right.fill',
    phosphor: 'chat-circle',
    weight: 'regular',
  },
  check: { sfSymbol: 'checkmark', phosphor: 'check', weight: 'regular' },
  checkCircle: {
    sfSymbol: 'checkmark.circle',
    filledSfSymbol: 'checkmark.circle.fill',
    phosphor: 'check-circle',
    weight: 'regular',
  },
  clipboard: {
    sfSymbol: 'clipboard',
    filledSfSymbol: 'clipboard.fill',
    phosphor: 'clipboard',
    weight: 'regular',
  },
  clock: {
    sfSymbol: 'clock',
    filledSfSymbol: 'clock.fill',
    phosphor: 'clock',
    weight: 'regular',
  },
  close: { sfSymbol: 'xmark', phosphor: 'x', weight: 'regular' },
  compare: { sfSymbol: 'chart.bar.xaxis', phosphor: 'chart-bar', weight: 'regular' },
  debts: {
    sfSymbol: 'creditcard',
    filledSfSymbol: 'creditcard.fill',
    phosphor: 'credit-card',
    weight: 'regular',
  },
  edit: { sfSymbol: 'pencil', phosphor: 'pencil', weight: 'regular' },
  hoyTab: {
    sfSymbol: 'sun.max',
    filledSfSymbol: 'sun.max.fill',
    phosphor: 'sun',
    weight: 'regular',
  },
  house: {
    sfSymbol: 'house',
    filledSfSymbol: 'house.fill',
    phosphor: 'house',
    weight: 'regular',
  },
  wifi: { sfSymbol: 'wifi', phosphor: 'wifi-high', weight: 'regular' },
  tv: { sfSymbol: 'tv', filledSfSymbol: 'tv.fill', phosphor: 'television', weight: 'regular' },
  image: {
    sfSymbol: 'photo',
    filledSfSymbol: 'photo.fill',
    phosphor: 'image',
    weight: 'regular',
  },
  layers: { sfSymbol: 'square.3.layers.3d', phosphor: 'stack', weight: 'regular' },
  loan: {
    sfSymbol: 'banknote',
    filledSfSymbol: 'banknote.fill',
    phosphor: 'hand-coins',
    weight: 'regular',
  },
  mail: {
    sfSymbol: 'envelope',
    filledSfSymbol: 'envelope.fill',
    phosphor: 'envelope',
    weight: 'regular',
  },
  menu: { sfSymbol: 'line.3.horizontal', phosphor: 'list', weight: 'regular' },
  moreVertical: { sfSymbol: 'ellipsis', phosphor: 'dots-three-vertical', weight: 'regular' },
  moon: {
    sfSymbol: 'moon',
    filledSfSymbol: 'moon.fill',
    phosphor: 'moon',
    weight: 'regular',
  },
  movements: { sfSymbol: 'arrow.left.arrow.right', phosphor: 'swap', weight: 'regular' },
  // 'motorcycle' needs iOS 17; the deployment target is iOS 16, so iOS uses
  // the vehicle glyph available there (Android renders Phosphor).
  moto: { sfSymbol: 'bicycle', phosphor: 'motorcycle', weight: 'regular' },
  fuel: {
    sfSymbol: 'fuelpump',
    filledSfSymbol: 'fuelpump.fill',
    phosphor: 'gas-can',
    weight: 'regular',
  },
  wrench: {
    sfSymbol: 'wrench.and.screwdriver',
    filledSfSymbol: 'wrench.and.screwdriver.fill',
    phosphor: 'wrench',
    weight: 'regular',
  },
  shield: {
    sfSymbol: 'shield',
    filledSfSymbol: 'shield.fill',
    phosphor: 'shield',
    weight: 'regular',
  },
  shoppingBag: {
    sfSymbol: 'bag',
    filledSfSymbol: 'bag.fill',
    phosphor: 'shopping-bag',
    weight: 'regular',
  },
  percent: { sfSymbol: 'percent', phosphor: 'percent', weight: 'regular' },
  piggyBank: {
    sfSymbol: 'banknote',
    filledSfSymbol: 'banknote.fill',
    phosphor: 'piggy-bank',
    weight: 'regular',
  },
  trendUp: {
    sfSymbol: 'chart.line.uptrend.xyaxis',
    phosphor: 'trend-up',
    weight: 'regular',
  },
  trendDown: {
    sfSymbol: 'chart.line.downtrend.xyaxis',
    phosphor: 'trend-down',
    weight: 'regular',
  },
  sliders: { sfSymbol: 'slider.horizontal.3', phosphor: 'sliders-horizontal', weight: 'regular' },
  planTab: { sfSymbol: 'calendar', phosphor: 'calendar', weight: 'regular' },
  plataTab: {
    sfSymbol: 'wallet.pass',
    filledSfSymbol: 'wallet.pass.fill',
    phosphor: 'wallet',
    weight: 'regular',
  },
  plus: { sfSymbol: 'plus', phosphor: 'plus', weight: 'regular' },
  receipt: {
    sfSymbol: 'doc.text',
    filledSfSymbol: 'doc.text.fill',
    phosphor: 'receipt',
    weight: 'regular',
  },
  search: {
    sfSymbol: 'magnifyingglass',
    phosphor: 'magnifying-glass',
    weight: 'regular',
  },
  receivable: {
    sfSymbol: 'banknote',
    filledSfSymbol: 'banknote.fill',
    phosphor: 'money',
    weight: 'regular',
  },
  repeat: { sfSymbol: 'repeat', phosphor: 'repeat', weight: 'regular' },
  resumen: { sfSymbol: 'chart.line.uptrend.xyaxis', phosphor: 'trend-up', weight: 'regular' },
  sparkle: { sfSymbol: 'sparkles', phosphor: 'sparkle', weight: 'regular' },
  sun: {
    sfSymbol: 'sun.max',
    filledSfSymbol: 'sun.max.fill',
    phosphor: 'sun',
    weight: 'regular',
  },
  system: { sfSymbol: 'display', phosphor: 'monitor', weight: 'regular' },
  target: { sfSymbol: 'scope', phosphor: 'target', weight: 'regular' },
  timeline: { sfSymbol: 'list.bullet', phosphor: 'list-bullets', weight: 'regular' },
  transfer: {
    sfSymbol: 'arrow.left.arrow.right.circle',
    filledSfSymbol: 'arrow.left.arrow.right.circle.fill',
    phosphor: 'arrows-left-right',
    weight: 'regular',
  },
  trash: {
    sfSymbol: 'trash',
    filledSfSymbol: 'trash.fill',
    phosphor: 'trash',
    weight: 'regular',
  },
  user: {
    sfSymbol: 'person',
    filledSfSymbol: 'person.fill',
    phosphor: 'user',
    weight: 'regular',
  },
  wallet: {
    sfSymbol: 'wallet.pass',
    filledSfSymbol: 'wallet.pass.fill',
    phosphor: 'wallet',
    weight: 'regular',
  },
} as const satisfies Record<string, IconDefinition>

export type IconName = keyof typeof iconCatalog
