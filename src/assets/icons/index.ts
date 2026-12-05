import alertIcon from './alert.svg'
import arrowIcon from './arrow.svg'
import arrowUpIcon from './arrow-up.svg'
import cameraIcon from './camera.svg'
import checkIcon from './check.svg'
import clipboardIcon from './clipboard.svg'
import closeIcon from './close.svg'
import debtsIcon from './debts.svg'
import imageIcon from './image.svg'
import moonIcon from './moon.svg'
import movementsIcon from './movements.svg'
import plusIcon from './plus.svg'
import receiptIcon from './receipt.svg'
import receivableIcon from './receivable.svg'
import resumenIcon from './resumen.svg'
import sparkleIcon from './sparkle.svg'
import sunIcon from './sun.svg'
import systemIcon from './system.svg'
import timelineIcon from './timeline.svg'
import transferIcon from './transfer.svg'
import userIcon from './user.svg'

export const icons = {
  resumen: resumenIcon,
  timeline: timelineIcon,
  debts: debtsIcon,
  movements: movementsIcon,
  plus: plusIcon,
  close: closeIcon,
  check: checkIcon,
  alert: alertIcon,
  sun: sunIcon,
  moon: moonIcon,
  system: systemIcon,
  user: userIcon,
  arrow: arrowIcon,
  arrowUp: arrowUpIcon,
  camera: cameraIcon,
  clipboard: clipboardIcon,
  image: imageIcon,
  receipt: receiptIcon,
  sparkle: sparkleIcon,
  receivable: receivableIcon,
  transfer: transferIcon,
} as const

export type IconName = keyof typeof icons
