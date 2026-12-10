import { describe, expect, test } from 'bun:test'
import {
  countActiveBanks,
  summarizeBanks,
  summarizeMessaging,
  toggleAllowedPackage,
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
