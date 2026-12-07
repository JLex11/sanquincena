import { describe, expect, test } from 'bun:test'
import {
  findCategories,
  findFrequencies,
  findFuzzyCategories,
  findFuzzyKind,
  findKind,
  findPockets,
  findUnsupportedFrequencySpans,
  hasAnyPhrase,
  isStopword,
  KIND_MARKERS,
  QUERY_MARKERS,
  STOPWORDS,
  UNSUPPORTED_FREQUENCY_MARKERS,
} from '../lexicon'

describe('findKind', () => {
  test('detects an expense from a natural phrase', () => {
    expect(findKind('gaste 45 mil en uber')).toEqual({ start: 0, end: 5, kind: 'expense' })
  })

  test('detects income from a multi-word marker', () => {
    expect(findKind('me pagaron el salario')).toEqual({ start: 0, end: 10, kind: 'income' })
  })

  test('keeps expenses in the expense kind', () => {
    expect(findKind('pague el arriendo')?.kind).toBe('expense')
  })

  test('prefers the longest marker', () => {
    expect(findKind('me costo el almuerzo')).toEqual({ start: 0, end: 8, kind: 'expense' })
  })

  test('respects word boundaries', () => {
    expect(findKind('paguemos el arriendo')).toBeUndefined()
  })

  test('breaks ties by marker order', () => {
    expect(findKind('pague y gaste')).toEqual({ start: 8, end: 13, kind: 'expense' })
  })
})

describe('KIND_MARKERS', () => {
  test('lists longer phrases first to keep tie-breaking deterministic', () => {
    const lengths = KIND_MARKERS.map((marker) => marker.phrase.length)
    expect(lengths).toEqual([...lengths].sort((left, right) => right - left))
  })
})

describe('findFuzzyCategories', () => {
  test('recovers long category typos', () => {
    expect(findFuzzyCategories('almuerso 45 mil')).toEqual([
      { start: 0, end: 8, category: 'Comida', alias: 'almuerso' },
    ])
    expect(findFuzzyCategories('mercdo 80 mil')[0]?.category).toBe('Comida')
    expect(findFuzzyCategories('restaurnte 20 mil')[0]?.category).toBe('Comida')
  })

  test('does not force a category for unrelated words', () => {
    expect(findFuzzyCategories('playa 45 mil')).toEqual([])
    expect(findFuzzyCategories('casa 45 mil')).toEqual([])
  })
})

describe('findFuzzyKind', () => {
  test('recovers common verb typos', () => {
    expect(findFuzzyKind('gase 45 mil')).toEqual({ start: 0, end: 4, kind: 'expense' })
    expect(findFuzzyKind('gastte 45 mil')).toEqual({ start: 0, end: 6, kind: 'expense' })
    expect(findFuzzyKind('paguue el arriendo')).toEqual({ start: 0, end: 6, kind: 'expense' })
    expect(findFuzzyKind('recivi 3 millones')).toEqual({ start: 0, end: 6, kind: 'income' })
    expect(findFuzzyKind('me lleho el salario 3 millones')).toEqual({
      start: 3,
      end: 8,
      kind: 'income',
    })
  })

  test('does not invent a kind for unrelated words', () => {
    expect(findFuzzyKind('casa 45 mil')).toBeUndefined()
    expect(findFuzzyKind('cine 45 mil')).toBeUndefined()
    expect(findFuzzyKind('mercado 45 mil')).toBeUndefined()
    expect(findFuzzyKind('venda 20 mil')).toBeUndefined()
  })
})

describe('findCategories', () => {
  test('maps an alias to its canonical category', () => {
    const [match] = findCategories('gaste 45 mil en uber')
    expect(match).toEqual({ start: 16, end: 20, category: 'Transporte', alias: 'uber' })
  })

  test('finds several categories ordered by position', () => {
    expect(findCategories('almuerzo y uber').map((match) => match.category)).toEqual([
      'Comida',
      'Transporte',
    ])
  })

  test('does not duplicate a longer alias', () => {
    const matches = findCategories('el supermercado')
    expect(matches).toHaveLength(1)
    expect(matches[0]).toMatchObject({ category: 'Comida', alias: 'supermercado' })
  })

  test('finds housing aliases', () => {
    expect(findCategories('pague el arriendo')).toEqual([
      { start: 9, end: 17, category: 'Vivienda', alias: 'arriendo' },
    ])
  })

  test('finds income aliases', () => {
    expect(findCategories('me pagaron el salario').map((match) => match.category)).toEqual([
      'Ingresos',
    ])
  })
})

describe('findFrequencies', () => {
  test('detects monthly recurrence', () => {
    expect(findFrequencies('todos los meses')).toEqual([
      { start: 0, end: 15, frequency: 'monthly', raw: 'todos los meses' },
    ])
  })

  test('detects semiannual recurrence with digits and words', () => {
    expect(findFrequencies('cada 6 meses').map((match) => match.frequency)).toEqual(['semiannual'])
    expect(findFrequencies('cada seis meses').map((match) => match.frequency)).toEqual([
      'semiannual',
    ])
  })

  test('detects once', () => {
    expect(findFrequencies('una vez').map((match) => match.frequency)).toEqual(['once'])
    expect(findFrequencies('por unica vez')).toEqual([
      { start: 0, end: 13, frequency: 'once', raw: 'por unica vez' },
    ])
  })

  test('does not split monthly adverbs or monthly buffer markers', () => {
    expect(findFrequencies('mensualmente').map((match) => match.frequency)).toEqual(['monthly'])
    expect(findFrequencies('colchon mensual')).toEqual([
      { start: 0, end: 15, frequency: 'monthly_buffer', raw: 'colchon mensual' },
    ])
  })

  test('treats a bare quincena as income, but not the frequency phrase', () => {
    expect(findCategories('quincena')).toEqual([
      { start: 0, end: 8, category: 'Ingresos', alias: 'quincena' },
    ])
  })

  test('maps quincenal phrases to semimonthly', () => {
    // New contract: "quincenal" is twice a month (15 and 30), while every two
    // weeks is biweekly.
    expect(findFrequencies('cada quincena').map((match) => match.frequency)).toEqual([
      'semimonthly',
    ])
    expect(findFrequencies('cada 15 dias').map((match) => match.frequency)).toEqual(['semimonthly'])
    expect(findFrequencies('quincenal').map((match) => match.frequency)).toEqual(['semimonthly'])
    expect(findFrequencies('quincenalmente').map((match) => match.frequency)).toEqual([
      'semimonthly',
    ])
    expect(hasAnyPhrase('cada quincena', UNSUPPORTED_FREQUENCY_MARKERS)).toBe(false)
    expect(findUnsupportedFrequencySpans('cada quincena 120 mil')).toEqual([])
  })

  test('keeps every-two-weeks phrases as biweekly', () => {
    expect(findFrequencies('cada dos semanas').map((match) => match.frequency)).toEqual([
      'biweekly',
    ])
    expect(findFrequencies('cada 14 dias').map((match) => match.frequency)).toEqual(['biweekly'])
  })
})

describe('findPockets', () => {
  test('prefers the full remunerated account phrase', () => {
    expect(findPockets('de la cuenta remunerada')).toEqual([
      { start: 6, end: 23, pocketId: 'remunerated', raw: 'cuenta remunerada' },
    ])
  })

  test('detects the operating account', () => {
    expect(findPockets('pago desde la operativa').map((match) => match.pocketId)).toEqual([
      'operating',
    ])
  })

  test('maps savings words to the remunerated pocket', () => {
    expect(findPockets('saco de ahorros').map((match) => match.pocketId)).toEqual(['remunerated'])
  })

  test('does not treat rent as the remunerated pocket', () => {
    expect(findPockets('la renta de la casa')).toEqual([])
    expect(findPockets('cuenta que renta').map((match) => match.pocketId)).toEqual(['remunerated'])
  })
})

describe('stopwords', () => {
  test('recognizes functional words but not substrings', () => {
    expect(isStopword('de')).toBe(true)
    expect(isStopword('mil')).toBe(true)
    expect(isStopword('almuerzo')).toBe(false)
    expect(isStopword('milanesa')).toBe(false)
  })

  test('does not match a stopword inside a longer word', () => {
    expect(hasAnyPhrase('la milanesa', ['mil'])).toBe(false)
    expect(findCategories('la milanesa')).toEqual([])
  })

  test('exposes the functional words as a set', () => {
    expect(STOPWORDS.has('gasto')).toBe(true)
  })
})

describe('hasAnyPhrase', () => {
  test('finds query markers with word boundaries', () => {
    expect(hasAnyPhrase('cuanto tengo el proximo mes', QUERY_MARKERS)).toBe(true)
    expect(hasAnyPhrase('saldos', ['saldo'])).toBe(false)
  })
})
