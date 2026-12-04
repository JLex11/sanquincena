export function describeBackupFileError(cause: unknown, operation: 'read' | 'write'): string {
  const details = String(cause);
  if (/vac[ií]o/i.test(details)) return 'El archivo de respaldo está vacío.';
  if (/l[ií]mite de 10 MB/i.test(details)) return 'El archivo supera el límite de 10 MB.';
  if (/UTF-8|MalformedInputException|UnmappableCharacterException/i.test(details)) {
    return 'El archivo no contiene texto UTF-8 válido.';
  }
  if (/selector abierto/i.test(details)) return 'Ya hay un selector de archivos abierto.';
  if (/cerr[oó] antes de finalizar/i.test(details)) return 'El selector de archivos se cerró antes de finalizar.';
  if (/ventana disponible/i.test(details)) return 'No hay una ventana disponible para mostrar el selector.';
  return operation === 'read'
    ? 'No se pudo abrir el archivo. Comprueba el archivo y vuelve a intentarlo.'
    : 'No se pudo guardar el archivo. Comprueba el destino y vuelve a intentarlo.';
}
