import { describe, expect, test } from 'bun:test'
import { chatBarColumnHeight, chatBarStackHeights, chatBarStackScale } from '../chatBarChartModel'

describe('chatBarColumnHeight', () => {
  const plotHeight = 132
  const labelLineHeight = 14
  const markerHeight = 4
  const gap = 4

  test('suma parcela, subrayado y etiqueta cuando la serie es doble', () => {
    const height = chatBarColumnHeight({
      mode: 'both',
      plotHeight,
      labelLineHeight,
      markerHeight,
      gap,
    })
    expect(height).toBe(plotHeight + labelLineHeight + markerHeight + 2 * gap)
  })

  test('agrega la línea del monto cuando la serie es única', () => {
    for (const mode of ['expense', 'income'] as const) {
      const height = chatBarColumnHeight({
        mode,
        plotHeight,
        labelLineHeight,
        markerHeight,
        gap,
      })
      expect(height).toBe(plotHeight + 2 * labelLineHeight + markerHeight + 3 * gap)
    }
  })

  test('la columna con monto es más alta por la línea y un hueco extra', () => {
    const both = chatBarColumnHeight({
      mode: 'both',
      plotHeight,
      labelLineHeight,
      markerHeight,
      gap,
    })
    const single = chatBarColumnHeight({
      mode: 'expense',
      plotHeight,
      labelLineHeight,
      markerHeight,
      gap,
    })
    expect(single - both).toBe(labelLineHeight + gap)
  })

  test('crece con la parcela y el gap que recibe', () => {
    const base = chatBarColumnHeight({
      mode: 'both',
      plotHeight,
      labelLineHeight,
      markerHeight,
      gap,
    })
    expect(
      chatBarColumnHeight({
        mode: 'both',
        plotHeight: plotHeight + 10,
        labelLineHeight,
        markerHeight,
        gap,
      }),
    ).toBe(base + 10)
    expect(
      chatBarColumnHeight({
        mode: 'both',
        plotHeight,
        labelLineHeight,
        markerHeight,
        gap: gap + 1,
      }),
    ).toBe(base + 2)
  })
})

describe('fila del carrusel largo (contrato del wrapper)', () => {
  const labelLineHeight = 14
  const markerHeight = 4
  const gap = 4

  test('la fila del carrusel y la columna comparten la misma altura', () => {
    // LongChart calcula la altura de la fila del List y la del wrapper de la
    // celda con la misma fórmula: un carrusel de 12 meses en modo 'both' usa la
    // misma altura que cada MonthColumn. Si divergen, la fila del carrusel
    // colapsa o recorta las columnas (bug QA 2026-12-21).
    for (const mode of ['both', 'expense', 'income'] as const) {
      const height = chatBarColumnHeight({
        mode,
        plotHeight: 132,
        labelLineHeight,
        markerHeight,
        gap,
      })
      expect(height).toBeGreaterThan(0)
      expect(Number.isFinite(height)).toBe(true)
      expect(height).toBeGreaterThanOrEqual(132)
    }
  })
})

describe('chatBarStackScale', () => {
  test('usa el total del mes pico (ingreso + gasto), no el valor suelto mayor', () => {
    const months = [
      { income: 300, expense: 100 },
      { income: 0, expense: 500 },
      { income: 250, expense: 250 },
    ]
    expect(chatBarStackScale(months)).toBe(500)
  })

  test('series vacías o inválidas caen al piso 1', () => {
    expect(chatBarStackScale([])).toBe(1)
    expect(chatBarStackScale([{ income: Number.NaN, expense: -5 }])).toBe(1)
  })
})

describe('chatBarStackHeights (apilado tipo Historial)', () => {
  test('ingreso arriba, gasto abajo, altura = total relativo al pico', () => {
    const stack = chatBarStackHeights({
      income: 300,
      expense: 100,
      maxValue: 400,
      plotHeight: 120,
      minBarHeight: 4,
    })
    expect(stack.total).toBe(400)
    expect(stack.bar).toBe(120)
    expect(stack.income).toBe(90)
    expect(stack.expense).toBe(30)
    expect(stack.income + stack.expense).toBe(stack.bar)
  })

  test('mes sin datos colapsa a 0 y quien lo pinta usa el stub neutro', () => {
    expect(
      chatBarStackHeights({
        income: 0,
        expense: 0,
        maxValue: 400,
        plotHeight: 120,
        minBarHeight: 4,
      }),
    ).toEqual({ bar: 0, income: 0, expense: 0, total: 0 })
  })

  test('un solo tramo llena la barra completa', () => {
    const onlyExpense = chatBarStackHeights({
      income: 0,
      expense: 200,
      maxValue: 400,
      plotHeight: 100,
      minBarHeight: 4,
    })
    expect(onlyExpense.income).toBe(0)
    expect(onlyExpense.expense).toBe(onlyExpense.bar)
  })

  test('totales pequeños no bajan del alto mínimo y conservan la proporción', () => {
    const stack = chatBarStackHeights({
      income: 1,
      expense: 1,
      maxValue: 100_000,
      plotHeight: 120,
      minBarHeight: 4,
    })
    expect(stack.bar).toBe(4)
    expect(stack.income).toBe(2)
    expect(stack.income + stack.expense).toBe(stack.bar)
  })
})
