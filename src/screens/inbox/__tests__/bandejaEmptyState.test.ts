import { describe, expect, test } from 'bun:test'

declare const Bun: { file(path: string): { text(): Promise<string> } }

const sheet = await Bun.file('src/screens/inbox/BandejaSheet.tsx').text()
const navigator = await Bun.file('src/navigation/RootNavigator.tsx').text()
const ios = await Bun.file('Modules/MessageInbox/ios/HybridMessageInbox.swift').text()
const android = await Bun.file(
  'Modules/MessageInbox/android/src/main/java/com/margelo/nitro/app/messageinbox/HybridMessageInbox.kt',
).text()

describe('bandeja vacía', () => {
  test('consulta la capacidad nativa y trata un fallo como falta de soporte', () => {
    expect(sheet).toContain('new MessageInbox().isSupported()')
    expect(sheet).toMatch(/catch\s*\{\s*return false/)
    expect(ios).toMatch(/isSupported\(\).*false/)
    expect(android).toMatch(/isSupported\(\).*true/)
    expect(sheet).toContain('La captura automática de notificaciones y SMS no está disponible')
  })

  test('ofrece Captura solo con soporte y reemplaza el modal en vez de dejarlo encima', () => {
    expect(navigator).toMatch(/name="BandejaSheet"[\s\S]*?presentation: 'modal'/)
    expect(sheet).toMatch(/primaryAction=\{\s*captureSupported\s*\?/)
    expect(sheet).toContain("navigation.replace('PerfilConfig', { tab: 'captura' })")
    expect(sheet).toContain('si tienen los permisos necesarios')
  })
})
