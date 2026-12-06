import { describe, expect, test } from 'bun:test'
import { segmentGluedText } from '../segment'

describe('segmentGluedText', () => {
  test('splits words glued to amounts', () => {
    expect(segmentGluedText('gaste45mil')).toBe('gaste 45 mil')
    expect(segmentGluedText('gaste45milenalmuerzo')).toBe('gaste 45 mil en almuerzo')
    expect(segmentGluedText('3millones')).toBe('3 millones')
    expect(segmentGluedText('arriendo1550000')).toBe('arriendo 1550000')
  })

  test('splits glued verbs, articles and frequency words', () => {
    expect(segmentGluedText('pagueelarriendo')).toBe('pague el arriendo')
    expect(segmentGluedText('mellegosalario')).toBe('me llego salario')
    expect(segmentGluedText('todoslosmeses120mildeinternet')).toBe(
      'todos los meses 120 mil de internet',
    )
    expect(segmentGluedText('cadaquincena')).toBe('cada quincena')
    expect(segmentGluedText('medeben300mil')).toBe('me deben 300 mil')
    expect(segmentGluedText('pagueelarriendoayer')).toBe('pague el arriendo ayer')
    expect(segmentGluedText('cuantotengo')).toBe('cuanto tengo')
    expect(segmentGluedText('quienmedebe')).toBe('quien me debe')
    expect(segmentGluedText('cuantodebo')).toBe('cuanto debo')
    expect(segmentGluedText('porcobrar')).toBe('por cobrar')
    expect(segmentGluedText('semefue20milen taxi')).toBe('se me fue 20 mil en taxi')
    expect(segmentGluedText('cuantomegaste')).toBe('cuanto me gaste')
    expect(segmentGluedText('comogastemiplata')).toBe('como gaste mi plata')
    expect(segmentGluedText('medebes300mil')).toBe('me debes 300 mil')
    expect(segmentGluedText('consignaron2millones')).toBe('consignaron 2 millones')
    expect(segmentGluedText('quientienemideuda')).toBe('quien tiene mi deuda')
    expect(segmentGluedText('paguueelarriendo')).toBe('paguue el arriendo')
    expect(segmentGluedText('vendielcarro')).toBe('vendi el carro')
  })

  test('does not split known words or innocent prefixes', () => {
    expect(segmentGluedText('parqueadero 20 mil')).toBe('parqueadero 20 mil')
    expect(segmentGluedText('parque 20 mil')).toBe('parque 20 mil')
    expect(segmentGluedText('gaste 45 mil en almuerzo')).toBe('gaste 45 mil en almuerzo')
    expect(segmentGluedText('paguemos')).toBe('paguemos')
    expect(segmentGluedText('gastemos')).toBe('gastemos')
    expect(segmentGluedText('mercado del barrio 80 mil')).toBe('mercado del barrio 80 mil')
    expect(segmentGluedText('d1 120 mil')).toBe('d1 120 mil')
    expect(segmentGluedText('ps5 30 mil')).toBe('ps5 30 mil')
    expect(segmentGluedText('televisor 4k 2 millones')).toBe('televisor 4k 2 millones')
    expect(segmentGluedText('sueldos 3 millones')).toBe('sueldos 3 millones')
    expect(segmentGluedText('predial 800 mil')).toBe('predial 800 mil')
    expect(segmentGluedText('escena 20 mil')).toBe('escena 20 mil')
    expect(segmentGluedText('me cobraron 50 mil de comision')).toBe(
      'me cobraron 50 mil de comision',
    )
    expect(segmentGluedText('comprando en promocion')).toBe('comprando en promocion')
    expect(segmentGluedText('gastamos 80 mil')).toBe('gastamos 80 mil')
    expect(segmentGluedText('pagare 100 mil')).toBe('pagare 100 mil')
    expect(segmentGluedText('alquileres 500 mil')).toBe('alquileres 500 mil')
  })
})
