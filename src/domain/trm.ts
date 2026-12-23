import { isRecord, isValidISODate } from './validation'

export const TRM_SFC_ENDPOINT =
  'https://www.datos.gov.co/resource/32sa-8pi3.json?$select=valor,vigenciadesde,vigenciahasta&$order=vigenciadesde%20DESC&$limit=1'

export const TRM_MIN_RATE = 1000
export const TRM_MAX_RATE = 20_000

export interface TrmSnapshot {
  rate: number
  validFromISO: string
  validToISO: string
  fetchedAtISO: string
  source: 'sfc'
}

function parseDatePrefix(value: unknown): string | null {
  if (typeof value !== 'string' || value.length < 10) return null
  const candidate = value.slice(0, 10)
  return isValidISODate(candidate) ? candidate : null
}

function parseRate(value: unknown): number | null {
  let num: number
  if (typeof value === 'number') {
    num = value
  } else if (typeof value === 'string' && value.trim() !== '') {
    num = Number(value.trim())
  } else {
    return null
  }
  if (!Number.isFinite(num) || num < TRM_MIN_RATE || num > TRM_MAX_RATE) return null
  return Math.round(num * 100) / 100
}

/**
 * Parses the official Superintendencia Financiera de Colombia (SFC) JSON payload
 * served by datos.gov.co (`32sa-8pi3`). Returns `null` on any unexpected or
 * out-of-range payload.
 */
export function parseSfcTrmPayload(payload: unknown, fetchedAtISO: string): TrmSnapshot | null {
  if (!Array.isArray(payload) || payload.length === 0) return null
  if (!isValidISODate(fetchedAtISO)) return null
  const row = payload[0]
  if (!isRecord(row)) return null

  const rate = parseRate(row.valor)
  const validFromISO = parseDatePrefix(row.vigenciadesde)
  const validToISO = parseDatePrefix(row.vigenciahasta)
  if (rate === null || validFromISO === null || validToISO === null) return null
  if (validToISO < validFromISO) return null

  return {
    rate,
    validFromISO,
    validToISO,
    fetchedAtISO,
    source: 'sfc',
  }
}

/**
 * True when the cached TRM covers `todayISO` (including weekend/holiday ranges)
 * or was already fetched today while still valid.
 */
export function isTrmFresh(snapshot: TrmSnapshot | null, todayISO: string): boolean {
  if (snapshot === null || !isValidISODate(todayISO)) return false
  if (todayISO >= snapshot.validFromISO && todayISO <= snapshot.validToISO) return true
  if (snapshot.fetchedAtISO === todayISO && snapshot.validToISO >= todayISO) return true
  return false
}
