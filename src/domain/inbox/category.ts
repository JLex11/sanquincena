import { foldMessage } from './fold'
import type { TransactionObservation, TransactionType } from './types'

const MERCHANT_CATEGORIES: ReadonlyArray<{ match: RegExp; category: string }> = [
  {
    match: /\b(texaco|terpel|eds|gasolina|uber|didi|cabify|transmilenio|peaje|parqueadero|taxi)\b/,
    category: 'Transporte',
  },
  {
    match:
      /\b(exito|carulla|jumbo|olimpica|d1|ara|justo y bueno|rappi|uber eats|mcdonalds|kfc|restaurante|cafe|panaderia|domino|papa johns)\b/,
    category: 'Comida',
  },
  {
    match: /\b(netflix|spotify|cinepolis|cine colombia|steam|playstation|xbox|teatro)\b/,
    category: 'Ocio',
  },
  {
    match: /\b(cruz verde|farmacia|drogueria|eps|clinica|hospital|medico)\b/,
    category: 'Salud',
  },
  {
    match: /\b(epm|enel|gas|agua|claro|movistar|tigo|etb|internet|luz)\b/,
    category: 'Servicios',
  },
  {
    match: /\b(falabella|zara|adidas|nike|arturo calle|studio f)\b/,
    category: 'Ropa',
  },
  {
    match: /\b(arriendo|administracion|conjunto)\b/,
    category: 'Vivienda',
  },
  {
    match: /\b(universidad|colegio|curso|platzi|udemy)\b/,
    category: 'Educacion',
  },
  {
    match: /\b(pet|mascota|veterinaria)\b/,
    category: 'Mascotas',
  },
]

/**
 * Category for a movement type. The category is a hint, not a fact: unknown
 * merchants stay empty so the user can choose instead of inheriting a wrong
 * bucket.
 */
export function categoryForType(type: TransactionType, party?: string): string {
  if (type === 'income' || type === 'transfer_in') return 'Ingresos'
  if (type === 'withdrawal') return 'Efectivo'
  if (type === 'card_payment') return 'Deudas'
  if (type === 'transfer_out') return ''

  const merchant = foldMessage(party ?? '')
  for (const rule of MERCHANT_CATEGORIES) {
    if (rule.match.test(merchant)) return rule.category
  }
  return ''
}

export function categoryFor(observation: TransactionObservation, party?: string): string {
  return categoryForType(observation.type, party)
}
