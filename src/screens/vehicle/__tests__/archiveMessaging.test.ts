import { expect, test } from 'bun:test'

declare const Bun: { file(path: string): { text(): Promise<string> } }

test('archivar informa qué pasa con el dinero y los archivos del vehículo', async () => {
  const vehicle = await Bun.file('src/screens/vehicle/MiMotoScreen.tsx').text()
  const goal = await Bun.file('src/screens/goals/MetaFormSheet.tsx').text()
  expect(vehicle).toContain('Las metas vinculadas se archivarán')
  expect(vehicle).toContain('permanece en sus bolsillos en Plata')
  expect(vehicle).toContain('vehicleStoredFileNames(vehicle).length > 0')
  expect(vehicle).toContain('Se eliminarán de este dispositivo los archivos guardados')
  expect(goal).toContain('el dinero permanece en «')
  expect(goal).toContain('deja de estar reservado como meta')
})
