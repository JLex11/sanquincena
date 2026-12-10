import { describe, expect, test } from 'bun:test'
import {
  countActiveBanks,
  GOOGLE_WALLET_PACKAGE_NAMES,
  isGoogleWalletEnabled,
  summarizeBanks,
  summarizeMessaging,
  toggleAllowedPackage,
  toggleGoogleWallet,
} from '../captureSources'

const NEQUI = 'com.nequi.MobileApp'
const NU = 'com.nu.production'

describe('toggleAllowedPackage', () => {
  test('adds without duplicating and preserves the rest', () => {
    expect(toggleAllowedPackage([], NEQUI, true)).toEqual([NEQUI])
    expect(toggleAllowedPackage([NEQUI], NEQUI, true)).toEqual([NEQUI])
    expect(toggleAllowedPackage([NU], NEQUI, true)).toEqual([NU, NEQUI])
  })

  test('removes only the target package', () => {
    expect(toggleAllowedPackage([NEQUI, NU], NEQUI, false)).toEqual([NU])
    expect(toggleAllowedPackage([NU], NEQUI, false)).toEqual([NU])
  })
})

describe('Google Wallet toggle', () => {
  test('enabling adds every Wallet package without duplicating or dropping banks', () => {
    const enabled = toggleGoogleWallet([NEQUI], true)
    for (const packageName of GOOGLE_WALLET_PACKAGE_NAMES) {
      expect(enabled).toContain(packageName)
    }
    expect(enabled).toContain(NEQUI)
    expect(toggleGoogleWallet(enabled, true)).toEqual(enabled)
    expect(isGoogleWalletEnabled(enabled)).toBe(true)
  })

  test('disabling removes every Wallet package and keeps the rest', () => {
    const current = [NEQUI, ...GOOGLE_WALLET_PACKAGE_NAMES]
    expect(toggleGoogleWallet(current, false)).toEqual([NEQUI])
    expect(isGoogleWalletEnabled([NEQUI])).toBe(false)
    expect(isGoogleWalletEnabled([GOOGLE_WALLET_PACKAGE_NAMES[0]])).toBe(true)
  })

  test('Wallet packages never count as banks', () => {
    expect(countActiveBanks([...GOOGLE_WALLET_PACKAGE_NAMES])).toBe(0)
  })
})

describe('summarizeBanks', () => {
  test('counts only known bank packages', () => {
    expect(countActiveBanks([NEQUI, NU, 'com.example.otra'])).toBe(2)
    expect(summarizeBanks([])).toBe('0 activos')
    expect(summarizeBanks([NEQUI])).toBe('1 activo')
    expect(summarizeBanks([NEQUI, NU])).toBe('2 activos')
  })
})

describe('summarizeMessaging', () => {
  const apps = [
    { packageName: 'com.google.android.apps.messaging', label: 'Mensajes', isDefault: true },
    { packageName: 'com.whatsapp', label: 'WhatsApp', isDefault: false },
  ]

  test('combines SMS state with the active app count', () => {
    expect(summarizeMessaging(true, [], apps)).toBe('SMS activo · 0 apps')
    expect(summarizeMessaging(false, [apps[0].packageName], apps)).toBe('SMS apagado · 1 app')
    expect(summarizeMessaging(true, [apps[0].packageName, apps[1].packageName], apps)).toBe(
      'SMS activo · 2 apps',
    )
  })

  test('omits the app count when no messaging app is installed', () => {
    expect(summarizeMessaging(false, [], [])).toBe('SMS apagado')
  })
})
