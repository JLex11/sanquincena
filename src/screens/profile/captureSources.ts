import type { MessagingApp } from 'app-messageinbox'

export const BANK_APPS = [
  { packageName: 'com.bancolombia.app', label: 'Bancolombia' },
  { packageName: 'com.nequi.MobileApp', label: 'Nequi' },
  { packageName: 'com.nu.production', label: 'Nu' },
  { packageName: 'com.davivienda.daviplataapp', label: 'Daviplata' },
  { packageName: 'com.davivienda.daviviendaapp', label: 'Davivienda' },
  { packageName: 'com.bancodebogota.bancamovil', label: 'Banco de Bogotá' },
  { packageName: 'co.com.bbva.mb', label: 'BBVA' },
  { packageName: 'eu.netinfo.colpatria.system', label: 'Scotiabank Colpatria' },
  { packageName: 'co.com.bancofalabella.mobile.omc', label: 'Falabella' },
  { packageName: 'com.sistecredito.credinet.personas', label: 'Sistecrédito' },
] as const

/** Adds or removes one package without duplicates, preserving the rest. */
export function toggleAllowedPackage(
  current: readonly string[],
  packageName: string,
  enabled: boolean,
): readonly string[] {
  if (!enabled) return current.filter((entry) => entry !== packageName)
  return current.includes(packageName) ? current : [...current, packageName]
}

export function countActiveBanks(allowedPackages: readonly string[]): number {
  return BANK_APPS.filter((bank) => allowedPackages.includes(bank.packageName)).length
}

export function summarizeBanks(allowedPackages: readonly string[]): string {
  const count = countActiveBanks(allowedPackages)
  return count === 1 ? '1 activo' : `${count} activos`
}

export function summarizeMessaging(
  smsCaptureEnabled: boolean,
  allowedPackages: readonly string[],
  messagingApps: readonly MessagingApp[],
): string {
  const parts = [smsCaptureEnabled ? 'SMS activo' : 'SMS apagado']
  if (messagingApps.length > 0) {
    const count = messagingApps.filter((app) => allowedPackages.includes(app.packageName)).length
    parts.push(count === 1 ? '1 app' : `${count} apps`)
  }
  return parts.join(' · ')
}
