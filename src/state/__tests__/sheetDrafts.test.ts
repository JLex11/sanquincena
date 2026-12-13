import { afterEach, describe, expect, test } from 'bun:test'
import { clearSheetDrafts, openSheetDraft } from '../sheetDrafts'

const initial = { title: '', amount: 0, date: '2026-12-13' }
const edited = { ...initial, date: '2026-12-14' }
const open = (key = 'movement') => openSheetDraft(key, initial)

describe('borradores de sheets en memoria', () => {
  afterEach(clearSheetDrafts)

  test('abrir, cancelar el gesto o volver al valor inicial no genera borradores', () => {
    const sheet = open()
    expect(sheet.changed(edited)).toBe(true)
    expect(sheet.read()).toBeUndefined()
    sheet.leave({ ...initial })
    expect(open().read()).toBeUndefined()
  })

  test('recuperar es opcional y solo se ofrece para la misma entidad', () => {
    open('movement:1').leave(edited)
    expect(open('movement:2').read()).toBeUndefined()
    const next = open('movement:1')
    expect(next.changed(initial)).toBe(false)
    next.leave(initial)
    expect(open('movement:1').read()).toEqual(edited)
    next.clear(initial)
    next.leave(initial)
    expect(open('movement:1').read()).toBeUndefined()
  })

  test('cerrar tras recuperar conserva la edición más reciente y guardar la retira', () => {
    open().leave(edited)
    const sheet = open()
    const restored = sheet.read()
    expect(restored).toEqual(edited)
    sheet.clear(initial)
    const latest = { ...edited, amount: 500 }
    sheet.leave(latest)
    const next = open()
    expect(next.read()).toEqual(latest)
    next.clear(latest)
    next.leave({ ...latest })
    expect(open().read()).toBeUndefined()
  })

  test('un cambio de vista sin edición no reemplaza un escenario pendiente', () => {
    const sheet = open()
    sheet.leave(edited)
    sheet.leave({ ...initial, title: 'Sugerencia' }, false)
    expect(open().read()).toEqual(edited)
  })

  test('cambiar los datos invalida también los editores que aún no se desmontaron', () => {
    const sheet = open()
    sheet.leave(edited)
    clearSheetDrafts()
    expect(sheet.read()).toBeUndefined()
    sheet.leave(edited)
    expect(open().read()).toBeUndefined()
  })
})
