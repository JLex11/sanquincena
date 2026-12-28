import { expect, test } from 'bun:test'

declare const Bun: { file(path: string): { text(): Promise<string> } }

test('el handoff explica que la simulación no registra y puede seguir activa', async () => {
  const source = await Bun.file('src/screens/resumen/WhatIfSheet.tsx').text()
  expect(source).toContain('Abrirás un formulario para revisar y confirmar')
  expect(source).toContain('movimientos ni cambia tus saldos')
  expect(source).toContain('Si registras este cambio, quita el escenario activo')
  expect(source).toContain('simulation.enabled ? (')
  expect(source).toContain('onPress={convertToPlan}')
})
