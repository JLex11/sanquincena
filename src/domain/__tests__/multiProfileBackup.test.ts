import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState, exportBackupJson } from '../backup'
import {
  exportMultiProfileBackupJson,
  importMultiProfileBackupJson,
  isMultiProfileBackupJson,
  MULTI_PROFILE_BACKUP_KIND,
} from '../multiProfileBackup'
import { RECURRENCE_SCHEMA_VERSION } from '../recurrence/types'

const TODAY = '2026-12-30'

describe('multiProfileBackup', () => {
  test('round-trips personal and business profiles including payroll, prefs, name, recurrence and transferMemory', () => {
    const personal = createEmptyFinancialState(TODAY)
    personal.initialized = true
    personal.pockets[0]!.balance = 2_500_000

    const business = createEmptyFinancialState(TODAY)
    business.initialized = true
    business.pockets[0]!.balance = 8_000_000
    business.businessPayroll = {
      settings: {
        exoneratedHealthParafiscales: true,
        includePilaInProjection: false,
        pilaDueDay: 10,
      },
      employees: [
        {
          id: 'emp-1',
          name: 'Carlos Pérez',
          role: 'Panadero',
          contractKind: 'labor',
          monthlySalary: 1_750_905,
          payFrequency: 'semimonthly',
          payDays: [15, 30],
          startDateISO: '2026-12-01',
          transportAllowanceMode: 'auto',
          arlRiskClass: 1,
          pocketId: 'operating',
          active: true,
          createdAtISO: '2026-12-01',
          updatedAtISO: '2026-12-01',
        },
      ],
      novelties: [],
      payments: [],
    }

    const raw = exportMultiProfileBackupJson({
      activeProfile: 'business',
      profiles: {
        personal: {
          state: personal,
          preferences: {
            themeMode: 'light',
            defaultHorizonDays: 365,
            quickAddOverlayEnabled: false,
            experience: 'simple',
            experienceChosen: true,
            onboardingDismissed: true,
            remindersEnabled: true,
          },
          extras: {
            profileName: 'Alexander',
            recurrence: {
              schemaVersion: RECURRENCE_SCHEMA_VERSION,
              decisions: {},
            },
          },
        },
        business: {
          state: business,
          preferences: {
            themeMode: 'dark',
            defaultHorizonDays: 365,
            quickAddOverlayEnabled: false,
            experience: 'simple',
            experienceChosen: true,
            onboardingDismissed: true,
            remindersEnabled: true,
          },
          extras: {
            profileName: 'Panadería Sol',
            transferMemory: [],
          },
        },
      },
    })

    expect(isMultiProfileBackupJson(raw)).toBe(true)
    const parsed = importMultiProfileBackupJson(raw)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    expect(parsed.activeProfile).toBe('business')
    expect(parsed.profileIds).toEqual(['personal', 'business'])
    expect(parsed.profiles.personal?.parsed.state.pockets[0]?.balance).toBe(2_500_000)
    expect(parsed.profiles.personal?.parsed.profileName).toBe('Alexander')
    expect(parsed.profiles.business?.parsed.state.pockets[0]?.balance).toBe(8_000_000)
    expect(parsed.profiles.business?.parsed.profileName).toBe('Panadería Sol')
    expect(parsed.profiles.business?.parsed.state.businessPayroll?.employees[0]?.name).toBe(
      'Carlos Pérez',
    )
  })

  test('does not classify single-profile backups as multi-profile bundles', () => {
    const single = exportBackupJson(createEmptyFinancialState(TODAY))
    expect(isMultiProfileBackupJson(single)).toBe(false)
    expect(importMultiProfileBackupJson(single).ok).toBe(false)
  })

  test('rejects invalid versions, empty profiles, unknown keys, and prefixes corrupt profile errors', () => {
    expect(
      importMultiProfileBackupJson(
        JSON.stringify({
          kind: MULTI_PROFILE_BACKUP_KIND,
          bundleVersion: 99,
          activeProfile: 'personal',
          profiles: {},
        }),
      ).ok,
    ).toBe(false)

    expect(
      importMultiProfileBackupJson(
        JSON.stringify({
          kind: MULTI_PROFILE_BACKUP_KIND,
          bundleVersion: 1,
          activeProfile: 'personal',
          profiles: {},
        }),
      ).ok,
    ).toBe(false)

    expect(
      importMultiProfileBackupJson(
        JSON.stringify({
          kind: MULTI_PROFILE_BACKUP_KIND,
          bundleVersion: 1,
          activeProfile: 'personal',
          profiles: { unknown: {} },
        }),
      ).ok,
    ).toBe(false)

    const corrupt = importMultiProfileBackupJson(
      JSON.stringify({
        kind: MULTI_PROFILE_BACKUP_KIND,
        bundleVersion: 1,
        activeProfile: 'business',
        profiles: {
          business: { schemaVersion: 999, state: {} },
        },
      }),
    )
    expect(corrupt.ok).toBe(false)
    if (!corrupt.ok) {
      expect(corrupt.error).toContain('Perfil Mi negocio:')
    }
  })
})
