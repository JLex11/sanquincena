import { describe, expect, test } from 'bun:test'
import { chartAnnotations } from '../chartAnnotations'

const points = ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'].map((dateISO) => ({
  dateISO,
}))
const base = [6, 80, 154, 228].map((x) => ({ x, y: 32 }))
const simulated = base.map(({ x }) => ({ x, y: 102 }))

describe('scenario chart annotations', () => {
  test('labels the delay only when the whole interval fits', () => {
    const delay = (endISO: string) =>
      chartAnnotations(
        { markers: [], interval: { startISO: '2026-12-15', endISO } },
        points,
        base,
        simulated,
        234,
        140,
      )
    expect(delay('2026-12-18').duration?.label).toBe('+3 días')
    expect(delay('2026-12-16').duration).toBeUndefined()
    expect(delay('2026-12-20').duration).toBeUndefined()
  })
  test('uses the selected curve and clips a delay to visible dates', () => {
    const { markers, band } = chartAnnotations(
      {
        markers: [
          { dateISO: '2026-12-15', label: 'Esperado', base: true },
          { dateISO: '2026-12-18', label: 'Mínimo' },
          { dateISO: '2026-12-20', label: 'Fuera del plazo' },
        ],
        interval: { startISO: '2026-12-16', endISO: '2026-12-20' },
      },
      points,
      base,
      simulated,
      234,
      140,
    )
    expect(band).toEqual({ x: 80, width: 148 })
    expect(markers).toHaveLength(2)
    expect(markers[0]).toMatchObject({ x: 6, y: 32, box: { left: 0 } })
    expect(markers[1]).toMatchObject({ x: 228, y: 102 })
    expect(markers[1]!.box.left + markers[1]!.box.width).toBe(234)
  })

  test('prioritizes a coincident deficit and avoids reserved floor labels', () => {
    const { markers } = chartAnnotations(
      {
        markers: [
          { dateISO: '2026-12-15', label: 'Compra' },
          { dateISO: '2026-12-15', label: 'Déficit', tone: 'danger' },
        ],
      },
      points,
      base,
      simulated,
      234,
      140,
      [{ left: 6, top: 74, width: 80, height: 20 }],
    )
    expect(markers).toHaveLength(1)
    expect(markers[0]?.label).toBe('Déficit')
    expect(markers[0]?.box.top).toBeGreaterThan(102)
  })

  test('stacks nearby labels, limits the count and omits offscreen intervals', () => {
    const { markers, band } = chartAnnotations(
      {
        markers: points.map((p) => ({ ...p, label: 'Liquidación' })),
        interval: { startISO: '2026-12-20', endISO: '2026-12-27' },
      },
      points,
      base,
      simulated,
      234,
      180,
    )
    expect(band).toBeUndefined()
    expect(markers).toHaveLength(3)
    expect(markers[0]?.box.top).not.toBe(markers[1]?.box.top)
  })

  test('empty points cannot create markers or a delay band', () => {
    expect(
      chartAnnotations(
        {
          markers: [{ dateISO: '2026-12-16', label: 'Mínimo' }],
          interval: { startISO: '2026-12-16', endISO: '2026-12-20' },
        },
        [],
        [],
        [],
        1,
        120,
      ),
    ).toEqual({ markers: [], band: undefined })
  })
})
