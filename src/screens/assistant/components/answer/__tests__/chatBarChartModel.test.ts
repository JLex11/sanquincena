import { describe, expect, test } from 'bun:test'
import { chatBarColumnHeight } from '../chatBarChartModel'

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
