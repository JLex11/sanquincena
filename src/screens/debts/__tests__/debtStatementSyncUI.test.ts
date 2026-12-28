import { expect, test } from 'bun:test'

declare const Bun: { file(path: string): { text(): Promise<string> } }

test('la actualización exige una fecha elegida y saldo positivo antes de revisar', async () => {
  const panel = await Bun.file('src/screens/debts/DebtStatementSyncPanel.tsx').text()
  expect(panel).toContain("const [dateISO, setDateISO] = useState('')")
  expect(panel).toContain('isValidISODate(dateISO) && dateISO >= todayISO')
  expect(panel).toContain('Number.isSafeInteger(balance) && balance > 0 && dateValid')
  expect(panel).toContain('disabled={!canReview || calendarOpen}')
  expect(panel).toContain('setDateISO(date)')
  expect(panel).toContain('expectedDebt,')
  expect(panel).toContain('setError(result.error)')
})

test('el acceso es para préstamos y las actualizaciones no se presentan como pagos', async () => {
  const screen = await Bun.file('src/screens/debts/DeudaDetalleScreen.tsx').text()
  const panel = await Bun.file('src/screens/debts/DebtStatementSyncPanel.tsx').text()
  expect(screen).toContain('{!isCreditCard ? (')
  expect(screen).toContain('title="Actualizar mi crédito"')
  expect(panel).toContain('Saldo actual de tu crédito')
  expect(panel).toContain('Fecha de tu próximo pago')
  expect(panel).not.toContain('extracto')
  expect(screen).toContain('statementSyncs.map((sync) => (')
  expect(screen).toContain('· Sin pago')
  expect(screen).toContain('Ya desconté este pago de mi bolsillo')
  expect(panel).toContain('los pagos anteriores ya no se pueden deshacer')
  expect(panel).toContain('salvo que la fecha sea un recorte por fin de mes')
  expect(panel).toContain('intereses posteriores son estimados')
})
