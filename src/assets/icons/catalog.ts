import type { TabBarSymbol } from 'nitro-ui-navigation'

type PhosphorWeight = 'thin' | 'light' | 'regular' | 'bold' | 'fill' | 'duotone'
type IconDefinition = {
  sfSymbol: TabBarSymbol['sfSymbol']
  phosphor: string
  weight: PhosphorWeight
}

export const iconCatalog = {
  alert: { sfSymbol: 'exclamationmark.triangle', phosphor: 'warning', weight: 'regular' },
  arrow: { sfSymbol: 'chevron.right', phosphor: 'caret-right', weight: 'regular' },
  arrowRight: { sfSymbol: 'arrow.right', phosphor: 'arrow-right', weight: 'regular' },
  arrowUp: { sfSymbol: 'arrow.up', phosphor: 'arrow-up', weight: 'regular' },
  bank: { sfSymbol: 'building.columns', phosphor: 'bank', weight: 'regular' },
  bell: { sfSymbol: 'bell', phosphor: 'bell', weight: 'regular' },
  bookmark: { sfSymbol: 'bookmark', phosphor: 'bookmark-simple', weight: 'regular' },
  briefcase: { sfSymbol: 'briefcase', phosphor: 'briefcase', weight: 'regular' },
  calendar: { sfSymbol: 'calendar', phosphor: 'calendar', weight: 'regular' },
  calendarCheck: {
    sfSymbol: 'calendar.badge.checkmark',
    phosphor: 'calendar-check',
    weight: 'regular',
  },
  calendarClock: { sfSymbol: 'calendar.badge.clock', phosphor: 'calendar-dots', weight: 'regular' },
  car: { sfSymbol: 'car', phosphor: 'car', weight: 'regular' },
  camera: { sfSymbol: 'camera', phosphor: 'camera', weight: 'regular' },
  chart: { sfSymbol: 'chart.pie', phosphor: 'chart-pie', weight: 'regular' },
  chat: { sfSymbol: 'bubble.left.and.bubble.right', phosphor: 'chat-circle', weight: 'regular' },
  check: { sfSymbol: 'checkmark', phosphor: 'check', weight: 'regular' },
  checkCircle: { sfSymbol: 'checkmark.circle', phosphor: 'check-circle', weight: 'regular' },
  clipboard: { sfSymbol: 'clipboard', phosphor: 'clipboard', weight: 'regular' },
  clock: { sfSymbol: 'clock', phosphor: 'clock', weight: 'regular' },
  close: { sfSymbol: 'xmark', phosphor: 'x', weight: 'regular' },
  compare: { sfSymbol: 'chart.bar.xaxis', phosphor: 'chart-bar', weight: 'regular' },
  debts: { sfSymbol: 'creditcard', phosphor: 'credit-card', weight: 'regular' },
  edit: { sfSymbol: 'pencil', phosphor: 'pencil', weight: 'regular' },
  hoyTab: { sfSymbol: 'sun.max', phosphor: 'sun', weight: 'regular' },
  house: { sfSymbol: 'house', phosphor: 'house', weight: 'regular' },
  wifi: { sfSymbol: 'wifi', phosphor: 'wifi-high', weight: 'regular' },
  tv: { sfSymbol: 'tv', phosphor: 'television', weight: 'regular' },
  image: { sfSymbol: 'photo', phosphor: 'image', weight: 'regular' },
  layers: { sfSymbol: 'square.3.layers.3d', phosphor: 'stack', weight: 'regular' },
  loan: { sfSymbol: 'banknote', phosphor: 'hand-coins', weight: 'regular' },
  mail: { sfSymbol: 'envelope', phosphor: 'envelope', weight: 'regular' },
  menu: { sfSymbol: 'line.3.horizontal', phosphor: 'list', weight: 'regular' },
  moon: { sfSymbol: 'moon', phosphor: 'moon', weight: 'regular' },
  movements: { sfSymbol: 'arrow.left.arrow.right', phosphor: 'swap', weight: 'regular' },
  // 'motorcycle' needs iOS 17; the deployment target is iOS 16, so iOS uses
  // the vehicle glyph available there (Android renders Phosphor).
  moto: { sfSymbol: 'bicycle', phosphor: 'motorcycle', weight: 'regular' },
  fuel: { sfSymbol: 'fuelpump', phosphor: 'gas-can', weight: 'regular' },
  wrench: { sfSymbol: 'wrench.and.screwdriver', phosphor: 'wrench', weight: 'regular' },
  shield: { sfSymbol: 'shield', phosphor: 'shield', weight: 'regular' },
  shoppingBag: { sfSymbol: 'bag', phosphor: 'shopping-bag', weight: 'regular' },
  percent: { sfSymbol: 'percent', phosphor: 'percent', weight: 'regular' },
  piggyBank: { sfSymbol: 'banknote', phosphor: 'piggy-bank', weight: 'regular' },
  trendUp: { sfSymbol: 'chart.line.uptrend.xyaxis', phosphor: 'trend-up', weight: 'regular' },
  trendDown: { sfSymbol: 'chart.line.downtrend.xyaxis', phosphor: 'trend-down', weight: 'regular' },
  sliders: { sfSymbol: 'slider.horizontal.3', phosphor: 'sliders-horizontal', weight: 'regular' },
  planTab: { sfSymbol: 'calendar', phosphor: 'calendar', weight: 'regular' },
  plataTab: { sfSymbol: 'wallet.pass', phosphor: 'wallet', weight: 'regular' },
  plus: { sfSymbol: 'plus', phosphor: 'plus', weight: 'regular' },
  receipt: { sfSymbol: 'doc.text', phosphor: 'receipt', weight: 'regular' },
  receivable: { sfSymbol: 'banknote', phosphor: 'money', weight: 'regular' },
  repeat: { sfSymbol: 'repeat', phosphor: 'repeat', weight: 'regular' },
  resumen: { sfSymbol: 'chart.line.uptrend.xyaxis', phosphor: 'trend-up', weight: 'regular' },
  sparkle: { sfSymbol: 'sparkles', phosphor: 'sparkle', weight: 'regular' },
  sun: { sfSymbol: 'sun.max', phosphor: 'sun', weight: 'regular' },
  system: { sfSymbol: 'display', phosphor: 'monitor', weight: 'regular' },
  target: { sfSymbol: 'scope', phosphor: 'target', weight: 'regular' },
  timeline: { sfSymbol: 'list.bullet', phosphor: 'list-bullets', weight: 'regular' },
  transfer: {
    sfSymbol: 'arrow.left.arrow.right.circle',
    phosphor: 'arrows-left-right',
    weight: 'regular',
  },
  trash: { sfSymbol: 'trash', phosphor: 'trash', weight: 'regular' },
  user: { sfSymbol: 'person', phosphor: 'user', weight: 'regular' },
  wallet: { sfSymbol: 'wallet.pass', phosphor: 'wallet', weight: 'regular' },
} as const satisfies Record<string, IconDefinition>

export type IconName = keyof typeof iconCatalog
