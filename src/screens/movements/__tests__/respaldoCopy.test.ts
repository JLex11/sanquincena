import { describe, expect, test } from 'bun:test'
import { createSampleFinancialState, exportBackupJson } from '../../../domain/backup'

declare const Bun: { file(path: string): { text(): Promise<string> } }

const sheet = await Bun.file('src/screens/movements/RespaldoJsonSheet.tsx').text()

describe('alcance del respaldo en la interfaz', () => {
  test('describe el JSON sin confundirlo con las colecciones y archivos separados', () => {
    const payload = JSON.parse(
      exportBackupJson(createSampleFinancialState('2026-12-01')),
    ) as Record<string, unknown>
    expect(payload.state).toBeDefined()
    for (const key of ['inbox', 'receipts', 'conversations', 'files']) {
      expect(payload[key]).toBeUndefined()
    }
    expect(sheet).toContain('No incluye conversaciones, mensajes ni ajustes de captura')
    expect(sheet).toContain('el JSON no contiene esos archivos')
    expect(sheet).toContain('sirve para restaurar un respaldo')
  })

  test('la misma confirmación destructiva avisa de las pérdidas para archivo y texto', () => {
    expect(sheet).toContain('conversaciones, comprobantes y mensajes de la bandeja')
    expect(sheet).toContain('restablecerán los ajustes de captura')
    expect(sheet).toMatch(/confirmation === 'import'\s*\?\s*\(\s*confirmPanel/)
    expect(sheet).toMatch(/confirmation === 'manual'\s*\?\s*\(\s*confirmPanel/)
    expect(sheet).toContain('variant="destructive"')
  })
})
