import { expect, test } from 'bun:test'

declare const Bun: { file(path: string): { text(): Promise<string> } }

test('la etiqueta visible y accesible distingue gastos habituales estimados', async () => {
  const source = await Bun.file('src/screens/plan/PlanScreen.tsx').text()
  expect(source).toContain(
    "included ? 'Con gastos habituales estimados' : 'Solo movimientos registrados'",
  )
  expect(source).toContain('useAccessibility(\n    viewRef,\n    `')
  expect(source).toContain('const [includeHabits, setIncludeHabits] = useState(true)')
  expect(source).toContain('const displayed = forecast && includeHabits ? forecast : projection')
})
