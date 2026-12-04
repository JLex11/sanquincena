import { describe, expect, test } from 'bun:test'
import { describeBackupFileError } from '../backupError'

describe('mensajes de archivo de respaldo', () => {
  test('muestra errores conocidos sin exponer trazas nativas', () => {
    expect(
      describeBackupFileError(
        new Error(
          'java.lang.IllegalArgumentException: El archivo de respaldo está vacío.\n at Native',
        ),
        'read',
      ),
    ).toBe('El archivo de respaldo está vacío.')
    expect(
      describeBackupFileError('El archivo supera el límite de 10 MB.\n at Native', 'read'),
    ).toBe('El archivo supera el límite de 10 MB.')
    expect(describeBackupFileError('java.nio.charset.MalformedInputException', 'read')).toBe(
      'El archivo no contiene texto UTF-8 válido.',
    )
    expect(describeBackupFileError('stack desconocido', 'write')).toBe(
      'No se pudo guardar el archivo. Comprueba el destino y vuelve a intentarlo.',
    )
  })
})
