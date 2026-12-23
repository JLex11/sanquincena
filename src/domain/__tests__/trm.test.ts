import { describe, expect, test } from 'bun:test'
import { isTrmFresh, parseSfcTrmPayload } from '../trm'

const TODAY = '2026-12-23'

describe('domain/trm', () => {
  test('parses real SFC datos.gov.co payload shape', () => {
    const payload = [
      {
        valor: '3472.7',
        vigenciadesde: '2026-12-23T00:00:00.000',
        vigenciahasta: '2026-12-23T00:00:00.000',
      },
    ]
    expect(parseSfcTrmPayload(payload, TODAY)).toEqual({
      rate: 3472.7,
      validFromISO: '2026-12-23',
      validToISO: '2026-12-23',
      fetchedAtISO: TODAY,
      source: 'sfc',
    })
  })

  test('accepts numeric valor and rounds to 2 decimals', () => {
    const payload = [
      {
        valor: 4123.456,
        vigenciadesde: '2026-12-20T00:00:00.000',
        vigenciahasta: '2026-12-22T00:00:00.000',
      },
    ]
    expect(parseSfcTrmPayload(payload, TODAY)?.rate).toBe(4123.46)
  })

  test('rejects invalid, empty, out-of-range, or bad calendar date payloads', () => {
    expect(parseSfcTrmPayload(null, TODAY)).toBeNull()
    expect(parseSfcTrmPayload([], TODAY)).toBeNull()
    expect(parseSfcTrmPayload([{}], TODAY)).toBeNull()
    expect(
      parseSfcTrmPayload(
        [
          {
            valor: '999',
            vigenciadesde: '2026-12-23T00:00:00.000',
            vigenciahasta: '2026-12-23T00:00:00.000',
          },
        ],
        TODAY,
      ),
    ).toBeNull()
    expect(
      parseSfcTrmPayload(
        [
          {
            valor: '25000',
            vigenciadesde: '2026-12-23T00:00:00.000',
            vigenciahasta: '2026-12-23T00:00:00.000',
          },
        ],
        TODAY,
      ),
    ).toBeNull()
    expect(
      parseSfcTrmPayload(
        [
          {
            valor: '3800',
            vigenciadesde: '2026-02-31T00:00:00.000',
            vigenciahasta: '2026-03-01T00:00:00.000',
          },
        ],
        TODAY,
      ),
    ).toBeNull()
    expect(
      parseSfcTrmPayload(
        [
          {
            valor: '3800',
            vigenciadesde: '2026-12-25T00:00:00.000',
            vigenciahasta: '2026-12-24T00:00:00.000',
          },
        ],
        TODAY,
      ),
    ).toBeNull()
    expect(
      parseSfcTrmPayload(
        [
          {
            valor: '3800',
            vigenciadesde: '2026-12-23T00:00:00.000',
            vigenciahasta: '2026-12-23T00:00:00.000',
          },
        ],
        '2026-02-31',
      ),
    ).toBeNull()
  })

  test('isTrmFresh respects validity window and expiration', () => {
    const weekend = {
      rate: 3900,
      validFromISO: '2026-12-20',
      validToISO: '2026-12-22',
      fetchedAtISO: '2026-12-20',
      source: 'sfc' as const,
    }
    expect(isTrmFresh(null, TODAY)).toBe(false)
    expect(isTrmFresh(weekend, '2026-12-21')).toBe(true)
    expect(isTrmFresh(weekend, '2026-12-22')).toBe(true)
    expect(isTrmFresh(weekend, '2026-12-23')).toBe(false)
  })
})
