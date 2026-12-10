import alertIcon from './alert.svg'
import arrowIcon from './arrow.svg'
import arrowUpIcon from './arrow-up.svg'
import calendarIcon from './calendar.svg'
import cameraIcon from './camera.svg'
import chartIcon from './chart.svg'
import checkIcon from './check.svg'
import clipboardIcon from './clipboard.svg'
import clockIcon from './clock.svg'
import closeIcon from './close.svg'
import debtsIcon from './debts.svg'
import editIcon from './edit.svg'
import imageIcon from './image.svg'
import loanIcon from './loan.svg'
import menuIcon from './menu.svg'
import moonIcon from './moon.svg'
import movementsIcon from './movements.svg'
import plusIcon from './plus.svg'
import receiptIcon from './receipt.svg'
import receivableIcon from './receivable.svg'
import repeatIcon from './repeat.svg'
import resumenIcon from './resumen.svg'
import sparkleIcon from './sparkle.svg'
import sunIcon from './sun.svg'
import systemIcon from './system.svg'
import targetIcon from './target.svg'
import timelineIcon from './timeline.svg'
import transferIcon from './transfer.svg'
import trashIcon from './trash.svg'
import userIcon from './user.svg'
import walletIcon from './wallet.svg'

export const icons = {
  resumen: resumenIcon,
  timeline: timelineIcon,
  debts: debtsIcon,
  edit: editIcon,
  loan: loanIcon,
  trash: trashIcon,
  movements: movementsIcon,
  menu: menuIcon,
  target: targetIcon,
  plus: plusIcon,
  close: closeIcon,
  check: checkIcon,
  alert: alertIcon,
  sun: sunIcon,
  moon: moonIcon,
  system: systemIcon,
  user: userIcon,
  wallet: walletIcon,
  clock: clockIcon,
  chart: chartIcon,
  arrow: arrowIcon,
  arrowUp: arrowUpIcon,
  calendar: calendarIcon,
  repeat: repeatIcon,
  camera: cameraIcon,
  clipboard: clipboardIcon,
  image: imageIcon,
  receipt: receiptIcon,
  sparkle: sparkleIcon,
  receivable: receivableIcon,
  transfer: transferIcon,
} as const

export type IconName = keyof typeof icons
