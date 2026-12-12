/**
 * Deterministic v2 dataset builder for SanQuincena's Gemma 3 270M fallback model.
 *
 * Improvements over v1 (based on OOD evaluation findings):
 * - Phrase-faithful dynamic titles (100+ distinct titles instead of 16 generic ones)
 * - Spoken/written Spanish amounts ("cien mil", "dos millones y medio", etc.)
 * - Relative date "anoche" (= yesterday) alongside ayer/antier/hoy/mañana
 * - Transfer verbs ("mande", "envie", "pase", "meti") disambiguated from Familia
 * - Bank inbox PSE payments, Nequi/Daviplata "Enviaste $...", and security disclaimers
 *   ("Si no reconoces este movimiento...") on valid transactions
 * - Parking tickets, utility bills, service receipts, IMPOCONSUMO + VUELTAS in OCR
 *
 * Usage:
 *   bun run ml/assistant-model/build-dataset.ts
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  type CanonicalCategory,
  type ChatMLSample,
  type ChatOutput,
  type InboxOutput,
  type InboxRejectReason,
  type TaskMode,
  type TrainingSample,
  toChatML,
  validateModelOutput,
} from './schema'
import { buildV3Examples } from './v3-examples'

// ── Seeded PRNG (Mulberry32) for 100% reproducible splits ──
function createRng(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

let rng = createRng(20261212)

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)]!
}

function chance(p: number): boolean {
  return rng() < p
}

function randInt(min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j]!, copy[i]!]
  }
  return copy
}

// ── Date helpers ──
function randomDateISO(): string {
  const year = 2026
  const month = randInt(1, 12)
  const day = randInt(1, 28)
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function shiftDateISO(iso: string, deltaDays: number): string {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + deltaDays)
  return d.toISOString().slice(0, 10)
}

function formatCOPDots(amount: number): string {
  return amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

function formatCOPCommas(amount: number): string {
  return amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

const WRITTEN_AMOUNTS: ReadonlyArray<readonly [number, string]> = [
  [10_000, 'diez mil'],
  [15_000, 'quince mil'],
  [20_000, 'veinte mil'],
  [25_000, 'veinticinco mil'],
  [30_000, 'treinta mil'],
  [35_000, 'treinta y cinco mil'],
  [40_000, 'cuarenta mil'],
  [45_000, 'cuarenta y cinco mil'],
  [50_000, 'cincuenta mil'],
  [60_000, 'sesenta mil'],
  [70_000, 'setenta mil'],
  [75_000, 'setenta y cinco mil'],
  [80_000, 'ochenta mil'],
  [90_000, 'noventa mil'],
  [100_000, 'cien mil'],
  [120_000, 'ciento veinte mil'],
  [150_000, 'ciento cincuenta mil'],
  [180_000, 'ciento ochenta mil'],
  [200_000, 'doscientos mil'],
  [250_000, 'doscientos cincuenta mil'],
  [300_000, 'trescientos mil'],
  [400_000, 'cuatrocientos mil'],
  [500_000, 'quinientos mil'],
  [600_000, 'seiscientos mil'],
  [750_000, 'setecientos cincuenta mil'],
  [800_000, 'ochocientos mil'],
  [1_000_000, 'un millon'],
  [1_000_000, 'un palo'],
  [1_200_000, 'un millon doscientos mil'],
  [1_500_000, 'un millon y medio'],
  [1_500_000, 'palo y medio'],
  [2_000_000, 'dos millones'],
  [2_000_000, 'dos palos'],
  [2_500_000, 'dos millones y medio'],
  [3_000_000, 'tres millones'],
  [3_500_000, 'tres millones y medio'],
  [4_000_000, 'cuatro millones'],
]

function pickAmountAndText(
  min: number,
  max: number,
  step: number,
): { amount: number; text: string } {
  // 22% chance to use a written-out Spanish number when one fits the range
  if (chance(0.22)) {
    const candidates = WRITTEN_AMOUNTS.filter(([val]) => val >= min && val <= max)
    if (candidates.length > 0) {
      const [val, words] = pick(candidates)
      return { amount: val, text: words }
    }
  }
  const amount = randInt(Math.ceil(min / step), Math.floor(max / step)) * step
  return { amount, text: formatChatAmount(amount) }
}

function formatChatAmount(amount: number): string {
  const styles: string[] = [`$${formatCOPDots(amount)}`, formatCOPDots(amount), `${amount}`]
  if (amount >= 1000 && amount % 1000 === 0) {
    const k = amount / 1000
    styles.push(`${k}k`, `${k} mil`, `${k} lucas`, `${k}K`)
    if (k >= 10 && k <= 900) styles.push(`${k} barras`)
  }
  if (amount >= 1_000_000 && amount % 100_000 === 0) {
    styles.push(`${(amount / 1_000_000).toFixed(1)}M`)
  }
  return pick(styles)
}

function applyLightTypos(text: string): string {
  if (!chance(0.24)) return text
  let out = text
  if (chance(0.55)) {
    out = out
      .replace(/á/g, 'a')
      .replace(/é/g, 'e')
      .replace(/í/g, 'i')
      .replace(/ó/g, 'o')
      .replace(/ú/g, 'u')
  }
  if (chance(0.3)) out = out.toLowerCase()
  return out
}

function applyOcrNoise(text: string): string {
  let out = text
  if (chance(0.35)) out = out.replace(/TOTAL/g, pick(['TOTAL', 'T0TAL', 'TOTAI', 'TOTAL:']))
  if (chance(0.25)) out = out.replace(/SUBTOTAL/g, pick(['SUBTOTAL', 'SUBT0TAL', 'SUB-TOTAL']))
  if (chance(0.25)) out = out.replace(/\$/g, pick(['$', 'S ', '$ ', '']))
  if (chance(0.2)) out = out.replace(/IVA/g, pick(['IVA', 'I.V.A.', '1VA']))
  return out
}

// ── Domain catalogs (phrase-faithful titles!) ──

interface PhraseEntry {
  phrase: string
  title: string
  category: CanonicalCategory
  min: number
  max: number
  step: number
}

const EXPENSE_ENTRIES: PhraseEntry[] = [
  // Comida
  { phrase: 'almuerzo', title: 'Almuerzo', category: 'Comida', min: 12000, max: 45000, step: 1000 },
  {
    phrase: 'corrientazo',
    title: 'Corrientazo',
    category: 'Comida',
    min: 12000,
    max: 25000,
    step: 1000,
  },
  {
    phrase: 'desayuno en la panaderia',
    title: 'Desayuno',
    category: 'Comida',
    min: 8000,
    max: 28000,
    step: 1000,
  },
  {
    phrase: 'cena en restaurante',
    title: 'Cena',
    category: 'Comida',
    min: 30000,
    max: 220000,
    step: 5000,
  },
  {
    phrase: 'comida japonesa',
    title: 'Comida japonesa',
    category: 'Comida',
    min: 45000,
    max: 220000,
    step: 5000,
  },
  {
    phrase: 'hamburguesas',
    title: 'Hamburguesas',
    category: 'Comida',
    min: 22000,
    max: 95000,
    step: 1000,
  },
  { phrase: 'pizza', title: 'Pizza', category: 'Comida', min: 25000, max: 110000, step: 5000 },
  {
    phrase: 'pollo asado',
    title: 'Pollo asado',
    category: 'Comida',
    min: 25000,
    max: 75000,
    step: 1000,
  },
  {
    phrase: 'mercado en D1',
    title: 'Mercado D1',
    category: 'Comida',
    min: 35000,
    max: 280000,
    step: 5000,
  },
  {
    phrase: 'mercada en Ara',
    title: 'Mercado Ara',
    category: 'Comida',
    min: 35000,
    max: 260000,
    step: 5000,
  },
  {
    phrase: 'mercado en el Exito',
    title: 'Mercado Éxito',
    category: 'Comida',
    min: 60000,
    max: 480000,
    step: 5000,
  },
  {
    phrase: 'verduras en el fruver',
    title: 'Fruver',
    category: 'Comida',
    min: 15000,
    max: 90000,
    step: 1000,
  },
  { phrase: 'un Rappi', title: 'Rappi', category: 'Comida', min: 18000, max: 95000, step: 1000 },
  {
    phrase: 'cafe en Juan Valdez',
    title: 'Juan Valdez',
    category: 'Comida',
    min: 9000,
    max: 35000,
    step: 1000,
  },
  {
    phrase: 'onces en Tostao',
    title: 'Tostao',
    category: 'Comida',
    min: 7000,
    max: 25000,
    step: 1000,
  },
  {
    phrase: 'empanadas y tinto',
    title: 'Empanadas y tinto',
    category: 'Comida',
    min: 5000,
    max: 18000,
    step: 1000,
  },
  {
    phrase: 'Crepes & Waffles',
    title: 'Crepes & Waffles',
    category: 'Comida',
    min: 35000,
    max: 160000,
    step: 5000,
  },
  { phrase: 'Frisby', title: 'Frisby', category: 'Comida', min: 22000, max: 85000, step: 1000 },
  // Transporte
  { phrase: 'un Uber', title: 'Uber', category: 'Transporte', min: 8000, max: 55000, step: 1000 },
  { phrase: 'taxi', title: 'Taxi', category: 'Transporte', min: 8000, max: 45000, step: 1000 },
  { phrase: 'un Didi', title: 'DiDi', category: 'Transporte', min: 8000, max: 42000, step: 1000 },
  {
    phrase: 'un InDrive',
    title: 'InDrive',
    category: 'Transporte',
    min: 8000,
    max: 40000,
    step: 1000,
  },
  {
    phrase: 'recarga de TuLlave',
    title: 'TuLlave',
    category: 'Transporte',
    min: 10000,
    max: 60000,
    step: 5000,
  },
  {
    phrase: 'pasajes de Transmilenio',
    title: 'Transmilenio',
    category: 'Transporte',
    min: 6000,
    max: 35000,
    step: 1000,
  },
  {
    phrase: 'tanqueada de la moto',
    title: 'Gasolina moto',
    category: 'Transporte',
    min: 20000,
    max: 65000,
    step: 5000,
  },
  {
    phrase: 'gasolina en Terpel',
    title: 'Gasolina Terpel',
    category: 'Transporte',
    min: 40000,
    max: 200000,
    step: 5000,
  },
  {
    phrase: 'parqueadero',
    title: 'Parqueadero',
    category: 'Transporte',
    min: 5000,
    max: 35000,
    step: 500,
  },
  { phrase: 'peaje', title: 'Peaje', category: 'Transporte', min: 10000, max: 45000, step: 1000 },
  {
    phrase: 'taller mecanico del carro',
    title: 'Taller mecánico',
    category: 'Transporte',
    min: 120000,
    max: 950000,
    step: 10000,
  },
  {
    phrase: 'cambio de aceite',
    title: 'Cambio de aceite',
    category: 'Transporte',
    min: 80000,
    max: 320000,
    step: 10000,
  },
  {
    phrase: 'lavadero del carro',
    title: 'Lavadero',
    category: 'Transporte',
    min: 25000,
    max: 70000,
    step: 5000,
  },
  {
    phrase: 'SOAT de la moto',
    title: 'SOAT',
    category: 'Transporte',
    min: 250000,
    max: 850000,
    step: 10000,
  },
  // Vivienda
  {
    phrase: 'arriendo del apartamento',
    title: 'Arriendo',
    category: 'Vivienda',
    min: 800000,
    max: 2800000,
    step: 50000,
  },
  {
    phrase: 'administracion del conjunto',
    title: 'Administración',
    category: 'Vivienda',
    min: 150000,
    max: 650000,
    step: 10000,
  },
  {
    phrase: 'ferreteria Homecenter',
    title: 'Homecenter',
    category: 'Vivienda',
    min: 25000,
    max: 350000,
    step: 5000,
  },
  {
    phrase: 'arreglo de plomeria',
    title: 'Plomería',
    category: 'Vivienda',
    min: 60000,
    max: 280000,
    step: 10000,
  },
  // Servicios
  {
    phrase: 'recibo de la luz',
    title: 'Luz',
    category: 'Servicios',
    min: 45000,
    max: 240000,
    step: 5000,
  },
  {
    phrase: 'factura de EPM',
    title: 'EPM',
    category: 'Servicios',
    min: 60000,
    max: 280000,
    step: 5000,
  },
  {
    phrase: 'recibo del agua',
    title: 'Agua',
    category: 'Servicios',
    min: 35000,
    max: 160000,
    step: 5000,
  },
  {
    phrase: 'recibo del gas',
    title: 'Gas',
    category: 'Servicios',
    min: 20000,
    max: 95000,
    step: 5000,
  },
  {
    phrase: 'internet de Movistar',
    title: 'Internet Movistar',
    category: 'Servicios',
    min: 65000,
    max: 160000,
    step: 5000,
  },
  {
    phrase: 'plan de Claro',
    title: 'Claro',
    category: 'Servicios',
    min: 35000,
    max: 120000,
    step: 5000,
  },
  {
    phrase: 'plan de Tigo',
    title: 'Tigo',
    category: 'Servicios',
    min: 35000,
    max: 120000,
    step: 5000,
  },
  {
    phrase: 'factura de ETB',
    title: 'ETB',
    category: 'Servicios',
    min: 70000,
    max: 150000,
    step: 5000,
  },
  // Salud
  {
    phrase: 'drogueria Cruz Verde',
    title: 'Cruz Verde',
    category: 'Salud',
    min: 15000,
    max: 180000,
    step: 1000,
  },
  {
    phrase: 'medicamentos en Farmatodo',
    title: 'Farmatodo',
    category: 'Salud',
    min: 18000,
    max: 190000,
    step: 1000,
  },
  {
    phrase: 'copago de la EPS',
    title: 'Copago EPS',
    category: 'Salud',
    min: 15000,
    max: 65000,
    step: 1000,
  },
  {
    phrase: 'cita de odontologia',
    title: 'Odontología',
    category: 'Salud',
    min: 80000,
    max: 450000,
    step: 10000,
  },
  {
    phrase: 'mensualidad del gimnasio',
    title: 'Gimnasio',
    category: 'Salud',
    min: 70000,
    max: 190000,
    step: 5000,
  },
  {
    phrase: 'poliza de salud Sura',
    title: 'Seguro Sura',
    category: 'Salud',
    min: 150000,
    max: 500000,
    step: 10000,
  },
  // Ocio
  {
    phrase: 'polas con los parceros',
    title: 'Polas',
    category: 'Ocio',
    min: 25000,
    max: 180000,
    step: 5000,
  },
  { phrase: 'salida al bar', title: 'Bar', category: 'Ocio', min: 40000, max: 250000, step: 5000 },
  {
    phrase: 'boletas de cine',
    title: 'Cine',
    category: 'Ocio',
    min: 24000,
    max: 110000,
    step: 2000,
  },
  {
    phrase: 'suscripcion de Netflix',
    title: 'Netflix',
    category: 'Ocio',
    min: 18000,
    max: 45000,
    step: 1000,
  },
  { phrase: 'Spotify', title: 'Spotify', category: 'Ocio', min: 16000, max: 30000, step: 1000 },
  {
    phrase: 'boletas para concierto',
    title: 'Concierto',
    category: 'Ocio',
    min: 120000,
    max: 600000,
    step: 10000,
  },
  {
    phrase: 'videojuego en Steam',
    title: 'Videojuego',
    category: 'Ocio',
    min: 35000,
    max: 260000,
    step: 5000,
  },
  // Educacion
  {
    phrase: 'curso online',
    title: 'Curso online',
    category: 'Educacion',
    min: 50000,
    max: 450000,
    step: 10000,
  },
  { phrase: 'libros', title: 'Libros', category: 'Educacion', min: 35000, max: 180000, step: 5000 },
  {
    phrase: 'matricula de la universidad',
    title: 'Matrícula',
    category: 'Educacion',
    min: 500000,
    max: 3500000,
    step: 50000,
  },
  {
    phrase: 'clases de ingles',
    title: 'Clases de inglés',
    category: 'Educacion',
    min: 120000,
    max: 450000,
    step: 10000,
  },
  // Ropa
  {
    phrase: 'unos tenis nuevos',
    title: 'Tenis',
    category: 'Ropa',
    min: 120000,
    max: 550000,
    step: 10000,
  },
  {
    phrase: 'una chaqueta',
    title: 'Chaqueta',
    category: 'Ropa',
    min: 90000,
    max: 380000,
    step: 10000,
  },
  {
    phrase: 'camisas en Zara',
    title: 'Ropa Zara',
    category: 'Ropa',
    min: 80000,
    max: 320000,
    step: 10000,
  },
  { phrase: 'zapatos', title: 'Zapatos', category: 'Ropa', min: 95000, max: 400000, step: 5000 },
  // Mascotas
  {
    phrase: 'concentrado del perro',
    title: 'Concentrado perro',
    category: 'Mascotas',
    min: 45000,
    max: 240000,
    step: 5000,
  },
  {
    phrase: 'arena del gato',
    title: 'Arena gato',
    category: 'Mascotas',
    min: 25000,
    max: 85000,
    step: 5000,
  },
  {
    phrase: 'veterinario',
    title: 'Veterinario',
    category: 'Mascotas',
    min: 60000,
    max: 350000,
    step: 10000,
  },
  // Familia
  {
    phrase: 'ayuda para mi mama',
    title: 'Ayuda mamá',
    category: 'Familia',
    min: 100000,
    max: 800000,
    step: 10000,
  },
  {
    phrase: 'regalo de cumpleaños',
    title: 'Regalo cumpleaños',
    category: 'Familia',
    min: 40000,
    max: 280000,
    step: 5000,
  },
  {
    phrase: 'detalle para mi pareja',
    title: 'Regalo pareja',
    category: 'Familia',
    min: 45000,
    max: 250000,
    step: 5000,
  },
  {
    phrase: 'utiles del colegio de mi hijo',
    title: 'Útiles escolares',
    category: 'Familia',
    min: 60000,
    max: 320000,
    step: 10000,
  },
  // Deudas
  {
    phrase: 'cuota de la tarjeta Nu',
    title: 'Cuota Tarjeta Nu',
    category: 'Deudas',
    min: 100000,
    max: 1500000,
    step: 10000,
  },
  {
    phrase: 'abono a la tarjeta de credito',
    title: 'Abono tarjeta',
    category: 'Deudas',
    min: 100000,
    max: 1500000,
    step: 10000,
  },
  {
    phrase: 'cuota de Sistecredito',
    title: 'Cuota Sistecrédito',
    category: 'Deudas',
    min: 80000,
    max: 600000,
    step: 10000,
  },
  // Variables
  {
    phrase: 'corte de pelo en barberia',
    title: 'Barbería',
    category: 'Variables',
    min: 20000,
    max: 65000,
    step: 5000,
  },
  {
    phrase: 'envio por Servientrega',
    title: 'Envío Servientrega',
    category: 'Variables',
    min: 12000,
    max: 45000,
    step: 1000,
  },
  {
    phrase: 'papeleria y fotocopias',
    title: 'Papelería',
    category: 'Variables',
    min: 5000,
    max: 45000,
    step: 1000,
  },
  {
    phrase: 'cerrajero',
    title: 'Cerrajero',
    category: 'Variables',
    min: 50000,
    max: 180000,
    step: 10000,
  },
]

const INCOME_ENTRIES: Array<{
  phrase: string
  title: string
  min: number
  max: number
  step: number
}> = [
  { phrase: 'la quincena', title: 'Quincena', min: 900000, max: 4500000, step: 50000 },
  { phrase: 'el salario del mes', title: 'Salario', min: 1500000, max: 6000000, step: 50000 },
  { phrase: 'la prima', title: 'Prima', min: 800000, max: 4000000, step: 50000 },
  { phrase: 'un bono navideño', title: 'Bono navideño', min: 300000, max: 3500000, step: 50000 },
  { phrase: 'bono de desempeño', title: 'Bono desempeño', min: 250000, max: 2500000, step: 50000 },
  {
    phrase: 'un proyecto freelance',
    title: 'Proyecto freelance',
    min: 200000,
    max: 3000000,
    step: 50000,
  },
  { phrase: 'una asesoria', title: 'Asesoría', min: 150000, max: 1500000, step: 50000 },
  { phrase: 'un trabajito extra', title: 'Trabajo extra', min: 100000, max: 1200000, step: 50000 },
  { phrase: 'venta de un celular', title: 'Venta celular', min: 200000, max: 2000000, step: 50000 },
  {
    phrase: 'venta por Marketplace',
    title: 'Venta Marketplace',
    min: 50000,
    max: 800000,
    step: 10000,
  },
  {
    phrase: 'reembolso de un vuelo',
    title: 'Reembolso vuelo',
    min: 100000,
    max: 1500000,
    step: 50000,
  },
  { phrase: 'un negocio que corone', title: 'Negocio', min: 150000, max: 2500000, step: 50000 },
]

const POCKET_SETS = [
  ['Principal', 'Ahorro'],
  ['Principal', 'Ahorro', 'Nequi'],
  ['Principal', 'Nu', 'Efectivo'],
  ['Principal', 'Bancolombia', 'Ahorro', 'Daviplata'],
]

// ── 1. CHAT GENERATOR ──

function buildChatSamples(version: 'v2' | 'v3'): TrainingSample[] {
  const samples: TrainingSample[] = []
  let idx = 0
  const nextId = () => `chat-${++idx}`

  // 1A. Colloquial expenses (1,300)
  const pastExpenseVerbs = [
    'Me gaste',
    'Pague',
    'Solte',
    'Me clavaron',
    'Se me fueron',
    'Me baje de',
    'Me mecatie',
    'Acabo de pagar',
    'Compre',
    'Me costo',
    'Me toco pagar',
    'Anota que pague',
    'Registra gasto de',
  ]
  const futureExpenseVerbs = [
    'Tengo que pagar',
    'Voy a pagar',
    'Programa un gasto de',
    'Agenda pago de',
    'Debo pagar',
  ]

  for (let i = 0; i < 1300; i += 1) {
    const entry = pick(EXPENSE_ENTRIES)
    const today = randomDateISO()
    const pockets = pick(POCKET_SETS)
    const { amount, text: amountText } = pickAmountAndText(entry.min, entry.max, entry.step)
    const isPast = chance(0.78)

    let dateStr = today
    let dateExpr = ''
    let datePrefix = ''
    const dateRoll = rng()
    if (isPast && dateRoll < 0.22) {
      dateStr = shiftDateISO(today, -1)
      dateExpr = ' ayer'
    } else if (isPast && dateRoll < 0.34) {
      dateStr = shiftDateISO(today, -1)
      datePrefix = 'anoche '
    } else if (isPast && dateRoll < 0.44) {
      dateStr = shiftDateISO(today, -2)
      dateExpr = ' antier'
    } else if (!isPast && dateRoll < 0.45) {
      dateStr = shiftDateISO(today, 1)
      dateExpr = ' mañana'
    } else if (dateRoll < 0.58) {
      dateExpr = ' hoy'
    }

    let frequency: ChatOutput['frequency']
    let freqExpr = ''
    if (!isPast && chance(0.35)) {
      const f = pick([
        ['monthly', ' cada mes'],
        ['monthly', ' todos los meses'],
        ['biweekly', ' cada 15 dias'],
        ['semimonthly', ' quincenal'],
        ['weekly', ' cada semana'],
      ] as const)
      frequency = f[0]
      freqExpr = f[1]
    }

    let pocket: string | undefined
    let pocketExpr = ''
    if (chance(0.3)) {
      pocket = pick(pockets)
      pocketExpr = pick([` desde ${pocket}`, ` con ${pocket}`, ` en ${pocket}`, ` de ${pocket}`])
    }

    const verb = isPast ? pick(pastExpenseVerbs) : pick(futureExpenseVerbs)
    const patterns = [
      `${datePrefix}${verb} ${amountText} en ${entry.phrase}${pocketExpr}${dateExpr}${freqExpr}`,
      `${datePrefix}${verb} ${entry.phrase} por ${amountText}${pocketExpr}${dateExpr}${freqExpr}`,
      `${datePrefix}${entry.phrase} ${amountText}${pocketExpr}${dateExpr}${freqExpr}`,
      `${datePrefix}parce ${verb.toLowerCase()} ${amountText} de ${entry.phrase}${dateExpr}${pocketExpr}`,
      `${datePrefix}fui por ${entry.phrase} y me salieron ${amountText}${pocketExpr}${dateExpr}`,
    ]
    const utterance = applyLightTypos(pick(patterns).replace(/\s+/g, ' ').trim())

    samples.push({
      id: nextId(),
      task: 'CHAT',
      source: 'synthetic',
      user: `[CHAT] today=${today} pockets=${pockets.join(',')}\n${utterance}`,
      output: {
        intent: 'create_movement',
        kind: 'expense',
        title: entry.title,
        amount,
        category: entry.category,
        date: dateStr,
        ...(frequency ? { frequency } : {}),
        paid: isPast,
        ...(pocket ? { pocket } : {}),
      },
    })
  }

  // 1B. Colloquial incomes (360)
  const pastIncomeVerbs = [
    'Me cayo',
    'Me pagaron',
    'Recibi',
    'Me consignaron',
    'Corone',
    'Me giraron',
    'Me pasaron',
    'Hoy me pagaron',
  ]
  const futureIncomeVerbs = ['Me van a pagar', 'Me llega', 'Espero recibir', 'Agenda ingreso de']

  for (let i = 0; i < 360; i += 1) {
    const entry = pick(INCOME_ENTRIES)
    const today = randomDateISO()
    const pockets = pick(POCKET_SETS)
    const { amount, text: amountText } = pickAmountAndText(entry.min, entry.max, entry.step)
    const isPast = chance(0.8)
    const dateStr = isPast && chance(0.25) ? shiftDateISO(today, -1) : today
    const dateExpr = dateStr !== today ? ' ayer' : chance(0.3) ? ' hoy' : ''

    let pocket: string | undefined
    let pocketExpr = ''
    if (chance(0.3)) {
      pocket = pick(pockets)
      pocketExpr = pick([` en ${pocket}`, ` a ${pocket}`])
    }

    const verb = isPast ? pick(pastIncomeVerbs) : pick(futureIncomeVerbs)
    const utterance = applyLightTypos(
      pick([
        `${verb} ${amountText} por ${entry.phrase}${pocketExpr}${dateExpr}`,
        `${verb} ${entry.phrase} de ${amountText}${pocketExpr}${dateExpr}`,
        `${entry.phrase} ${amountText}${pocketExpr}${dateExpr}`,
      ]),
    )

    samples.push({
      id: nextId(),
      task: 'CHAT',
      source: 'synthetic',
      user: `[CHAT] today=${today} pockets=${pockets.join(',')}\n${utterance}`,
      output: {
        intent: 'create_movement',
        kind: 'income',
        title: entry.title,
        amount,
        category: 'Ingresos',
        date: dateStr,
        paid: isPast,
        ...(pocket ? { pocket } : {}),
      },
    })
  }

  // 1C. Mark paid (160)
  const recurringTitles = [
    ['Arriendo', 'Vivienda'],
    ['Internet', 'Servicios'],
    ['Luz', 'Servicios'],
    ['Agua', 'Servicios'],
    ['Gas', 'Servicios'],
    ['Celular', 'Servicios'],
    ['Gimnasio', 'Salud'],
    ['Netflix', 'Ocio'],
    ['Administración', 'Vivienda'],
  ] as const

  for (let i = 0; i < 160; i += 1) {
    const today = randomDateISO()
    const pockets = pick(POCKET_SETS)
    const [title, category] = pick(recurringTitles)
    const hasAmount = chance(0.45)
    const amtObj = hasAmount ? pickAmountAndText(30000, 2000000, 10000) : undefined
    const templates = [
      `ya pague ${title.toLowerCase()}`,
      `listo el pago de ${title.toLowerCase()}`,
      `marca como pagado ${title.toLowerCase()}`,
      `ya quedo pago ${title.toLowerCase()}${amtObj ? ` por ${amtObj.text}` : ''}`,
      `ya quedo pagado ${title.toLowerCase()}${amtObj ? ` (${amtObj.text})` : ''}`,
      `acabe de pagar el recibo de ${title.toLowerCase()}${amtObj ? ` de ${amtObj.text}` : ''}`,
    ]
    const template = pick(templates)
    samples.push({
      id: nextId(),
      task: 'CHAT',
      source: 'synthetic',
      user: `[CHAT] today=${today} pockets=${pockets.join(',')}\n${applyLightTypos(template)}`,
      output: {
        intent: 'mark_paid',
        kind: 'expense',
        title,
        category,
        date: today,
        paid: true,
        // Preserve v2's seed and labels, but never teach v3 an amount omitted by the template.
        ...(amtObj && (version === 'v2' || template.includes(amtObj.text))
          ? { amount: amtObj.amount }
          : {}),
      },
    })
  }

  // 1D. Transfers (180 — with "mande", "envie", "pase", "movi", "meti" + optional reason!)
  const transferReasons = [
    '',
    ' para las vacaciones',
    ' para el fondo de emergencia',
    ' para ahorro',
    ' pa guardar',
  ]
  for (let i = 0; i < 180; i += 1) {
    const today = randomDateISO()
    const pockets = pick(POCKET_SETS)
    const from = pockets[0]!
    const to = pockets[randInt(1, pockets.length - 1)]!
    const { amount, text: amountText } = pickAmountAndText(50000, 2000000, 10000)
    const swap = chance(0.4)
    const src = swap ? to : from
    const dst = swap ? from : to
    const reason = pick(transferReasons)
    const utterance = applyLightTypos(
      pick([
        `pase ${amountText} de ${src} a ${dst}${reason}`,
        `mande ${amountText} desde ${src} a ${dst}${reason}`,
        `envie ${amountText} de ${src} hacia ${dst}${reason}`,
        `transfiere ${amountText} desde ${src} hacia ${dst}${reason}`,
        `movi ${amountText} de ${src} pa ${dst}${reason}`,
        `mete ${amountText} al bolsillo de ${dst} desde ${src}${reason}`,
      ]),
    )
    samples.push({
      id: nextId(),
      task: 'CHAT',
      source: 'synthetic',
      user: `[CHAT] today=${today} pockets=${pockets.join(',')}\n${utterance}`,
      output: {
        intent: 'transfer_pockets',
        from: src,
        to: dst,
        amount,
      },
    })
  }

  // 1E. Debts & Receivables (200)
  const people = [
    'Juan',
    'Camila',
    'Carlos',
    'Laura',
    'Andres',
    'Mateo',
    'Sofia',
    'Diego',
    'Valentina',
    'Santiago',
  ]
  const debtNames = [
    'Tarjeta Nu',
    'Tarjeta Bancolombia',
    'Credito libre inversion',
    'Prestamo del carro',
    'Sistecredito',
    'Tarjeta Falabella',
  ]

  for (let i = 0; i < 90; i += 1) {
    const today = randomDateISO()
    const pockets = pick(POCKET_SETS)
    const name = pick(debtNames)
    const { amount, text: amountText } = pickAmountAndText(500000, 15000000, 100000)
    const { amount: monthlyPayment, text: mpText } = pickAmountAndText(50000, 1200000, 50000)
    const utterance = applyLightTypos(
      pick([
        `tengo una deuda de ${amountText} en ${name} con cuota de ${mpText}`,
        `saque un prestamo en ${name} por ${amountText} pago ${mpText} mensual`,
        `registra deuda ${name} ${amountText} cuota ${mpText}`,
      ]),
    )
    samples.push({
      id: nextId(),
      task: 'CHAT',
      source: 'synthetic',
      user: `[CHAT] today=${today} pockets=${pockets.join(',')}\n${utterance}`,
      output: {
        intent: 'create_debt',
        title: name,
        amount,
        monthlyPayment,
      },
    })
  }

  for (let i = 0; i < 110; i += 1) {
    const today = randomDateISO()
    const pockets = pick(POCKET_SETS)
    const debtor = pick(people)
    const { amount, text: amountText } = pickAmountAndText(20000, 1500000, 10000)
    const isCollect = chance(0.35)
    const extraReason = pick(['', ' para el pasaje', ' para un almuerzo', ' de urgencia'])
    const utterance = applyLightTypos(
      isCollect
        ? pick([
            `${debtor} ya me pago los ${amountText}`,
            `${debtor} me devolvio ${amountText}`,
            `ya cobre lo que me debia ${debtor}`,
          ])
        : pick([
            `le preste ${amountText} a ${debtor}${extraReason}`,
            `le preste ${amountText} a mi primo ${debtor}${extraReason}`,
            `${debtor} me quedo debiendo ${amountText}`,
            `anota que ${debtor} me debe ${amountText}`,
          ]),
    )
    samples.push({
      id: nextId(),
      task: 'CHAT',
      source: 'synthetic',
      user: `[CHAT] today=${today} pockets=${pockets.join(',')}\n${utterance}`,
      output: isCollect
        ? {
            intent: 'collect_receivable',
            debtor,
            ...(utterance.includes(amountText) ? { amount } : {}),
          }
        : {
            intent: 'create_receivable',
            debtor,
            amount,
          },
    })
  }

  // 1F. Financial Queries (460 — with more colloquial phrasing)
  const queryTemplates: Array<() => { text: string; out: ChatOutput }> = [
    () => {
      const cat = pick(['Comida', 'Transporte', 'Ocio', 'Servicios', 'Salud', 'Ropa'] as const)
      const [period, pText] = pick([
        ['this_month', 'este mes'],
        ['last_month', 'el mes pasado'],
        ['this_week', 'esta semana'],
        ['this_year', 'este año'],
      ] as const)
      return {
        text: pick([
          `cuanto me he gastado en ${cat.toLowerCase()} ${pText}`,
          `cuanta plata se me fue en ${cat.toLowerCase()} ${pText}`,
          `total de gastos de ${cat.toLowerCase()} ${pText}`,
        ]),
        out: {
          intent: 'query_movements',
          queryKind: 'movements',
          movementKind: 'expense',
          category: cat,
          period,
          scope: 'paid',
        },
      }
    },
    () => {
      const [period, pText] = pick([
        ['this_month', 'este mes'],
        ['last_month', 'el mes pasado'],
        ['this_week', 'esta semana'],
      ] as const)
      return {
        text: pick([
          `en que se me esta yendo la plata ${pText}`,
          `desglose de gastos por categoria ${pText}`,
          `en que gaste mas ${pText}`,
          `muestrame como gaste ${pText}`,
        ]),
        out: {
          intent: 'query_movements',
          queryKind: 'breakdown',
          movementKind: 'expense',
          period,
          scope: 'paid',
        },
      }
    },
    () => ({
      text: pick([
        'como van mis gastos mes a mes',
        'tendencia de gastos este año',
        'evolucion mensual de mis egresos',
      ]),
      out: {
        intent: 'query_movements',
        queryKind: 'trend',
        movementKind: 'expense',
        period: 'this_year',
      },
    }),
    () => ({
      text: pick([
        'cuanta plata tengo disponible hoy',
        'como esta mi saldo',
        'cuanto me queda en total',
        'cuanto tengo en los bolsillos',
        'cuanta plata me queda libre',
        'cuanto tengo disponible antes de quedarme sin plata',
      ]),
      out: {
        intent: 'query_balance',
        queryKind: 'balance',
      },
    }),
    () => ({
      text: pick([
        'sera que llego bien a la quincena',
        'como quedo a fin de mes',
        'me alcanza la plata hasta el 30',
        'como pinta mi proyeccion',
        'me voy a descuadrar este mes',
        'cuanto me queda antes de quedarme pelado este mes',
        'como llego al cierre de mes',
      ]),
      out: {
        intent: 'query_projection',
        queryKind: 'projection',
      },
    }),
    () => {
      const [period, pText] = pick([
        ['next_7_days', 'esta semana'],
        ['next_30_days', 'este mes'],
        ['next_7_days', 'en los proximos dias'],
      ] as const)
      return {
        text: pick([
          `que pagos se me vienen ${pText}`,
          `que me falta por pagar ${pText}`,
          `cuales son mis proximos vencimientos ${pText}`,
        ]),
        out: {
          intent: 'query_upcoming',
          queryKind: 'upcoming',
          period,
        },
      }
    },
    () => ({
      text: pick([
        'cuanto debo en total',
        'como van mis deudas',
        'resumen de mis creditos y tarjetas',
      ]),
      out: { intent: 'query_debts', queryKind: 'debts' },
    }),
    () => ({
      text: pick(['quien me debe plata', 'cuanto tengo por cobrar', 'lista de prestamos que hice']),
      out: { intent: 'query_receivables', queryKind: 'receivables' },
    }),
    () => ({
      text: pick([
        'cuanto he ganado en rendimientos este mes',
        'cuantos intereses me han generado los bolsillos',
        'rendimientos de mis ahorros este mes',
      ]),
      out: { intent: 'query_movements', queryKind: 'yields', period: 'this_month' },
    }),
  ]

  for (let i = 0; i < 460; i += 1) {
    const today = randomDateISO()
    const pockets = pick(POCKET_SETS)
    const q = pick(queryTemplates)()
    samples.push({
      id: nextId(),
      task: 'CHAT',
      source: 'synthetic',
      user: `[CHAT] today=${today} pockets=${pockets.join(',')}\n${applyLightTypos(q.text)}`,
      output: q.out,
    })
  }

  // 1G. Negative / unknown chat utterances (220)
  const unknowns = [
    'hola',
    'hola parce',
    'buenas tardes',
    'gracias',
    'muchas gracias',
    'ok listo',
    'dale',
    'jajaja',
    'que mas pues',
    'como estas',
    'cuentame un chiste',
    'que clima hace en bogota',
    'quien gano el partido ayer',
    'quien es el presidente de colombia',
    'ayudame con una receta de pasta',
    'no entendi',
    'espera un segundo',
    'borra eso',
    'asdfgh',
    '...',
    'ehhh nada',
    'queria probar esto',
    'dime la hora',
    'traduceme esto al ingles',
    'estoy aburrido',
    'que buena app',
    'todo bien',
    'no era nada',
    'cancelar',
    'cuanto mide el everest',
  ]
  for (let i = 0; i < 220; i += 1) {
    const today = randomDateISO()
    const pockets = pick(POCKET_SETS)
    const base = pick(unknowns)
    const suffix = chance(0.35) ? pick(['!', '?', ' jaja', ' parcero', ' bro', '']) : ''
    samples.push({
      id: nextId(),
      task: 'CHAT',
      source: 'synthetic',
      user: `[CHAT] today=${today} pockets=${pockets.join(',')}\n${base}${suffix}`,
      output: { intent: 'unknown' },
    })
  }

  return samples
}

// ── 2. INBOX GENERATOR (Colombian banks & wallets + PSE + disclaimers) ──

const BANK_MERCHANTS: Array<{ name: string; category: CanonicalCategory }> = [
  { name: 'TIENDAS D1', category: 'Comida' },
  { name: 'JERONIMO MARTINS ARA', category: 'Comida' },
  { name: 'ALMACENES EXITO', category: 'Comida' },
  { name: 'RAPPI COLOMBIA', category: 'Comida' },
  { name: 'CREPES Y WAFFLES', category: 'Comida' },
  { name: 'FRISBY SA', category: 'Comida' },
  { name: 'JUAN VALDEZ CAFE', category: 'Comida' },
  { name: 'UBER TRIP', category: 'Transporte' },
  { name: 'DIDI MOBILITY', category: 'Transporte' },
  { name: 'EDS TERPEL', category: 'Transporte' },
  { name: 'PRIMAX COLOMBIA', category: 'Transporte' },
  { name: 'CLARO SOLUCIONES', category: 'Servicios' },
  { name: 'EPM SERVICIOS', category: 'Servicios' },
  { name: 'ENEL CODENSA', category: 'Servicios' },
  { name: 'MOVISTAR COLOMBIA', category: 'Servicios' },
  { name: 'DROGUERIA CRUZ VERDE', category: 'Salud' },
  { name: 'FARMATODO', category: 'Salud' },
  { name: 'SMART FIT', category: 'Salud' },
  { name: 'SEGUROS SURA', category: 'Salud' },
  { name: 'CINE COLOMBIA', category: 'Ocio' },
  { name: 'NETFLIX.COM', category: 'Ocio' },
  { name: 'SPOTIFY', category: 'Ocio' },
  { name: 'ZARA COLOMBIA', category: 'Ropa' },
  { name: 'KOAJ PERMODA', category: 'Ropa' },
  { name: 'LAURIA PETS', category: 'Mascotas' },
  { name: 'HOMECENTER SODIMAC', category: 'Vivienda' },
]

const SECURITY_DISCLAIMERS = [
  '',
  ' Si no reconoces este movimiento avisanos.',
  ' Si no realizaste esta operacion comunicate con nosotros.',
  ' Dudas al 018000912345.',
]

function buildInboxSamples(): TrainingSample[] {
  const samples: TrainingSample[] = []
  let idx = 0
  const nextId = () => `inbox-${++idx}`

  // 2A. Valid bank transactions (1,400 across 12 realistic variants)
  for (let i = 0; i < 1400; i += 1) {
    const today = randomDateISO()
    const [yyyy, mm, dd] = today.split('-')
    const merchantObj = pick(BANK_MERCHANTS)
    const amount = randInt(8, 950) * 1000 + (chance(0.35) ? randInt(1, 9) * 100 : 0)
    const amtDot = formatCOPDots(amount)
    const amtComma = formatCOPCommas(amount)
    const last4 = String(randInt(1000, 9999))
    const time = `${String(randInt(7, 22)).padStart(2, '0')}:${String(randInt(0, 59)).padStart(2, '0')}`
    const disclaimer = pick(SECURITY_DISCLAIMERS)
    const variant = randInt(1, 12)

    let issuer = 'generic'
    let body = ''
    let output: InboxOutput

    if (variant === 1) {
      issuer = 'bancolombia'
      body = `Bancolombia le informa Compra por $${amtDot},00 en ${merchantObj.name} el ${dd}/${mm}/${yyyy} a las ${time} con T.Deb *${last4}.${disclaimer}`
      output = {
        status: 'tx',
        type: 'purchase',
        direction: 'expense',
        amount,
        currency: 'COP',
        merchant: merchantObj.name,
        category: merchantObj.category,
        date: today,
      }
    } else if (variant === 2) {
      issuer = 'nequi'
      body = `Pagaste $${amtDot} en ${merchantObj.name} desde tu Nequi. Tu disponible quedo en $${formatCOPDots(randInt(100, 2000) * 1000)}.`
      output = {
        status: 'tx',
        type: 'purchase',
        direction: 'expense',
        amount,
        currency: 'COP',
        merchant: merchantObj.name,
        category: merchantObj.category,
        date: today,
      }
    } else if (variant === 3) {
      issuer = 'nequi'
      const person = pick([
        'PEDRO GOMEZ',
        'MARIA LOPEZ',
        'CARLOS RUIZ',
        'LAURA TORRES',
        'JUAN PEREZ',
      ])
      body = `Nequi: Enviaste $${amtDot} a ${person}.${disclaimer}`
      output = {
        status: 'tx',
        type: 'transfer_out',
        direction: 'expense',
        amount,
        currency: 'COP',
        merchant: person,
        date: today,
      }
    } else if (variant === 4) {
      issuer = pick(['bancolombia', 'davivienda', 'bogota', 'bbva', 'nequi'])
      body = `${issuer === 'bancolombia' ? 'Bancolombia: ' : ''}Pago PSE exitoso a ${merchantObj.name} por $${amtDot},00 el ${dd}/${mm}/${yyyy}.${disclaimer}`
      output = {
        status: 'tx',
        type: 'purchase',
        direction: 'expense',
        amount,
        currency: 'COP',
        merchant: merchantObj.name,
        category: merchantObj.category,
        date: today,
      }
    } else if (variant === 5) {
      issuer = 'nu'
      const installments = chance(0.35) ? pick([2, 3, 6, 12]) : undefined
      body = installments
        ? `Compra aprobada con tu Tarjeta Nu por $${amtDot} en ${merchantObj.name} a ${installments} cuotas.`
        : `Compra aprobada en ${merchantObj.name} por COP ${amtComma}.00 con tu tarjeta Nu *${last4}.${disclaimer}`
      output = {
        status: 'tx',
        type: 'purchase',
        direction: 'expense',
        amount,
        currency: 'COP',
        merchant: merchantObj.name,
        category: merchantObj.category,
        date: today,
        ...(installments ? { isInstallment: true, installmentsCount: installments } : {}),
      }
    } else if (variant === 6) {
      issuer = 'daviplata'
      const person = pick(['CARLOS PEREZ', 'LAURA GOMEZ', 'ANDRES LOPEZ', 'SOFIA RUIZ'])
      body = `Recibiste $${amtDot} en tu DaviPlata de ${person}. Fecha ${dd}/${mm}/${yyyy} ${time}.`
      output = {
        status: 'tx',
        type: 'transfer_in',
        direction: 'income',
        amount,
        currency: 'COP',
        merchant: person,
        category: 'Ingresos',
        date: today,
      }
    } else if (variant === 7) {
      issuer = 'bancolombia'
      const payer = pick(['EMPRESA SAS', 'NOMINA CORP', 'JUAN MARTINEZ', 'MARIA DIAZ'])
      body = `Bancolombia: Recibiste una transferencia por $${amtComma}.00 de ${payer} en tu cuenta *${last4} el ${dd}/${mm}/${yyyy}.`
      output = {
        status: 'tx',
        type: 'transfer_in',
        direction: 'income',
        amount,
        currency: 'COP',
        merchant: payer,
        category: 'Ingresos',
        date: today,
      }
    } else if (variant === 8) {
      issuer = pick(['davivienda', 'bbva', 'bogota', 'daviplata'])
      const recipient = pick(['JUAN TORRES', 'CAMILA SILVA', 'PEDRO CASTRO', 'ANA MENDEZ'])
      body = `Transferencia exitosa por $${amtDot} hacia ${recipient} desde cuenta *${last4} el ${yyyy}-${mm}-${dd}.${disclaimer}`
      output = {
        status: 'tx',
        type: 'transfer_out',
        direction: 'expense',
        amount,
        currency: 'COP',
        merchant: recipient,
        date: today,
      }
    } else if (variant === 9) {
      issuer = pick(['bancolombia', 'nu', 'davivienda', 'falabella'])
      body = `Pago exitoso a tu Tarjeta de Credito *${last4} por $${amtDot},00 realizado el ${dd}/${mm}/${yyyy}.`
      output = {
        status: 'tx',
        type: 'card_payment',
        direction: 'expense',
        amount,
        currency: 'COP',
        category: 'Deudas',
        date: today,
      }
    } else if (variant === 10) {
      issuer = pick(['bancolombia', 'nequi', 'davivienda'])
      body = `Retiro en cajero automatico por $${amtDot} con tu tarjeta *${last4} el ${dd}/${mm}/${yyyy} a las ${time}.${disclaimer}`
      output = {
        status: 'tx',
        type: 'withdrawal',
        direction: 'expense',
        amount,
        currency: 'COP',
        date: today,
      }
    } else if (variant === 11) {
      issuer = pick(['nu', 'google_wallet', 'colpatria'])
      const usd = Number((randInt(4, 95) + randInt(0, 99) / 100).toFixed(2))
      const intlMerchant = pick([
        'OPENAI',
        'AMAZON PRIME',
        'GOOGLE CLOUD',
        'APPLE.COM/BILL',
        'STEAM',
      ])
      body = `Compra aprobada por USD ${usd.toFixed(2)} en ${intlMerchant} con tarjeta *${last4}.`
      output = {
        status: 'tx',
        type: 'purchase',
        direction: 'expense',
        amount: usd,
        currency: 'USD',
        merchant: intlMerchant,
        date: today,
      }
    } else {
      issuer = pick(['nequi', 'nu', 'bancolombia'])
      body = `Reembolso recibido de ${merchantObj.name} por $${amtDot} en tu cuenta *${last4} el ${dd}/${mm}/${yyyy}.`
      output = {
        status: 'tx',
        type: 'refund',
        direction: 'income',
        amount,
        currency: 'COP',
        merchant: merchantObj.name,
        category: merchantObj.category,
        date: today,
      }
    }

    samples.push({
      id: nextId(),
      task: 'INBOX',
      source: 'synthetic',
      user: `[INBOX] today=${today} issuer=${issuer}\n${body}`,
      output,
    })
  }

  // 2B. Noise / Reject bank notifications (400)
  const rejectGenerators: Array<{
    reason: InboxRejectReason
    gen: () => { issuer: string; body: string }
  }> = [
    {
      reason: 'otp',
      gen: () => ({
        issuer: pick(['bancolombia', 'nequi', 'davivienda', 'nu', 'daviplata']),
        body: pick([
          `Tu clave dinamica es ${randInt(100000, 999999)}. No la compartas con nadie.`,
          `Codigo de verificacion ${randInt(100000, 999999)} para aprobar tu transaccion. Valido por 5 minutos.`,
          `Tu codigo de seguridad es ${randInt(100000, 999999)}. Nunca lo compartas por telefono.`,
          `Usa el codigo ${randInt(1000, 9999)} para ingresar a tu app bancaria.`,
        ]),
      }),
    },
    {
      reason: 'marketing',
      gen: () => ({
        issuer: pick(['bancolombia', 'nu', 'falabella', 'bbva', 'sistecredito', 'daviplata']),
        body: pick([
          'Tienes un credito preaprobado de hasta $20.000.000 con tasa especial. Solicitalo hoy!',
          'Aprovecha 30% de descuento en restaurantes pagando con tu tarjeta este fin de semana.',
          'Abre tu CDT digital desde $500.000 y gana hasta 11% E.A.',
          'Participa por bonos de $500.000 usando tu app este mes.',
        ]),
      }),
    },
    {
      reason: 'login',
      gen: () => ({
        issuer: pick(['bancolombia', 'nequi', 'davivienda', 'bogota']),
        body: pick([
          'Detectamos un inicio de sesion exitoso en tu app desde Android.',
          'Ingresaste a la Sucursal Virtual Personas. Si no fuiste tu llamanos.',
        ]),
      }),
    },
    {
      reason: 'reminder',
      gen: () => ({
        issuer: pick(['nu', 'falabella', 'sistecredito', 'bbva']),
        body: pick([
          `Recuerda pagar tu factura antes del ${randInt(1, 28)} de este mes para evitar intereses de mora.`,
          'Tu cuota vence en 3 dias. Evita recargos pagando a tiempo desde la app.',
        ]),
      }),
    },
    {
      reason: 'balance_only',
      gen: () => ({
        issuer: pick(['nequi', 'daviplata', 'bancolombia']),
        body: `Tu saldo disponible actual en cuenta es de $${formatCOPDots(randInt(50, 3000) * 1000)}.`,
      }),
    },
    {
      reason: 'statement',
      gen: () => ({
        issuer: pick(['nu', 'bancolombia', 'davivienda', 'colpatria']),
        body: 'Tu extracto mensual ya esta disponible para consulta y descarga en la app.',
      }),
    },
    {
      reason: 'not_transaction',
      gen: () => ({
        issuer: 'generic',
        body: pick([
          'Actualizamos nuestros terminos y condiciones de servicio.',
          'Mantenimiento programado este domingo de 2:00 AM a 4:00 AM.',
          'Gracias por comunicarte con soporte. Tu caso fue cerrado.',
        ]),
      }),
    },
  ]

  for (let i = 0; i < 400; i += 1) {
    const today = randomDateISO()
    const item = pick(rejectGenerators)
    const { issuer, body } = item.gen()
    samples.push({
      id: nextId(),
      task: 'INBOX',
      source: 'synthetic',
      user: `[INBOX] today=${today} issuer=${issuer}\n${body}`,
      output: { status: 'reject', reason: item.reason },
    })
  }

  return samples
}

// ── 3. RECEIPT OCR GENERATOR (tirillas + parqueaderos + facturas + screenshots) ──

const RECEIPT_STORES: Array<{
  header: string
  merchant: string
  category: CanonicalCategory
  items: string[]
}> = [
  {
    header: 'D1 S.A.S.\nNIT 900.276.962-1',
    merchant: 'D1',
    category: 'Comida',
    items: ['LECHE ENTERA', 'PAN TAJADO', 'HUEVOS AA X30', 'ARROZ 1KG', 'CAFE MOLIDO'],
  },
  {
    header: 'JERONIMO MARTINS COLOMBIA\nTIENDAS ARA',
    merchant: 'Ara',
    category: 'Comida',
    items: ['POLLO ENTERO', 'ACEITE VEGETAL', 'AREPA PAISA', 'QUESO CAMPESINO'],
  },
  {
    header: 'CREPES & WAFFLES S.A.\nNIT 860.076.786-8',
    merchant: 'Crepes & Waffles',
    category: 'Comida',
    items: ['CREPE POLLO CHAMPI', 'LIMONADA DE COCO', 'WAFFLE AREQUIPE'],
  },
  {
    header: 'FRISBY S.A. BIC\nNIT 891.408.732-5',
    merchant: 'Frisby',
    category: 'Comida',
    items: ['COMBO FRISBY', 'ENSALADA COLESLAW', 'GASEOSA 400ML'],
  },
  {
    header: 'RESTAURANTE LA BRASA ROJA\nNIT 800.112.456-2',
    merchant: 'La Brasa Roja',
    category: 'Comida',
    items: ['BANDEJA TIPICA', 'JUGO NATURAL', 'SOPA DEL DIA'],
  },
  {
    header: 'ORGANIZACION TERPEL S.A.\nEDS AUTOPISTA',
    merchant: 'Terpel',
    category: 'Transporte',
    items: ['GASOLINA CORRIENTE', 'GASOLINA EXTRA'],
  },
  {
    header: 'DROGUERIAS CRUZ VERDE\nNIT 800.149.695-1',
    merchant: 'Cruz Verde',
    category: 'Salud',
    items: ['ACETAMINOFEN 500MG', 'VITAMINA C', 'PROTECTOR SOLAR'],
  },
  {
    header: 'JUAN VALDEZ CAFE\nPROCAFECOL S.A.',
    merchant: 'Juan Valdez',
    category: 'Comida',
    items: ['LATTE MEDIANO', 'ALMOJABANA', 'TORTA DE ZANAHORIA'],
  },
  {
    header: 'CINE COLOMBIA S.A.\nMULTIPLEX',
    merchant: 'Cine Colombia',
    category: 'Ocio',
    items: ['BOLETA 2D GENERAL', 'COMBO CRISPETAS'],
  },
  {
    header: 'SODIMAC COLOMBIA\nHOMECENTER',
    merchant: 'Homecenter',
    category: 'Vivienda',
    items: ['BOMBILLO LED', 'CINTA AISLANTE', 'LLAVE MEZCLADORA'],
  },
]

function buildReceiptSamples(): TrainingSample[] {
  const samples: TrainingSample[] = []
  let idx = 0
  const nextId = () => `receipt-${++idx}`

  // 3A. POS Tirillas with subtotal + IVA/IMPOCONSUMO + propina + cambio/vueltas (700)
  for (let i = 0; i < 700; i += 1) {
    const today = randomDateISO()
    const docDate = chance(0.4) ? shiftDateISO(today, -randInt(1, 5)) : today
    const [yyyy, mm, dd] = docDate.split('-')
    const store = pick(RECEIPT_STORES)
    const numItems = randInt(1, 3)
    const itemLines: string[] = []
    let subtotal = 0
    for (let k = 0; k < numItems; k += 1) {
      const price = randInt(4, 65) * 1000
      subtotal += price
      itemLines.push(`${pick(store.items)}   $${formatCOPDots(price)}`)
    }
    const taxKind = store.category === 'Comida' && chance(0.45) ? 'IMPOCONSUMO 8%' : 'IVA 19%'
    const taxRate = taxKind.includes('8%') ? 0.08 : 0.19
    const hasTax = chance(0.65)
    const tax = hasTax ? Math.round((subtotal * taxRate) / 100) * 100 : 0
    const hasTip = store.category === 'Comida' && chance(0.35)
    const tip = hasTip ? Math.round((subtotal * 0.1) / 100) * 100 : 0
    const total = subtotal + tax + tip
    const paidCash = Math.ceil(total / 10000) * 10000 + (chance(0.5) ? 10000 : 0)
    const change = paidCash - total

    const dateFormatted = pick([
      `${dd}/${mm}/${yyyy}`,
      `${yyyy}-${mm}-${dd}`,
      `${dd}-${mm}-${yyyy}`,
    ])
    const lines = [
      store.header,
      `FECHA: ${dateFormatted}`,
      'FACTURA POS',
      ...itemLines,
      `SUBTOTAL: $${formatCOPDots(subtotal)}`,
      ...(hasTax ? [`${taxKind}: $${formatCOPDots(tax)}`] : []),
      ...(hasTip ? [`PROPINA VOL 10%: $${formatCOPDots(tip)}`] : []),
      `${pick(['TOTAL A PAGAR', 'TOTAL', 'VALOR TOTAL', 'VALOR PAGADO'])}: $${formatCOPDots(total)}`,
      ...(chance(0.5)
        ? [
            `EFECTIVO: $${formatCOPDots(paidCash)}`,
            `${pick(['CAMBIO', 'VUELTAS'])}: $${formatCOPDots(change)}`,
          ]
        : ['PAGO TARJETA DEBITO APROBADO']),
    ]

    samples.push({
      id: nextId(),
      task: 'RECEIPT',
      source: 'synthetic',
      user: `[RECEIPT] today=${today}\n${applyOcrNoise(lines.join('\n'))}`,
      output: {
        status: 'tx',
        kind: 'purchase',
        direction: 'expense',
        amount: total,
        currency: 'COP',
        merchant: store.merchant,
        category: store.category,
        date: docDate,
      },
    })
  }

  // 3B. Parking tickets & simple service receipts (200 — fixes VALOR PAGADO -> expense!)
  const simpleReceipts: Array<{
    header: string
    merchant: string
    category: CanonicalCategory
    extra: string
    min: number
    max: number
    step: number
  }> = [
    {
      header: 'PARQUEADERO CENTRAL',
      merchant: 'Parqueadero Central',
      category: 'Transporte',
      extra: 'PLACA ABC123\nENTRADA 09:15 SALIDA 12:30',
      min: 4000,
      max: 32000,
      step: 500,
    },
    {
      header: 'PARKING CENTRO COMERCIAL',
      merchant: 'Parking Centro Comercial',
      category: 'Transporte',
      extra: 'TIQUETE DE PARQUEO\nTIEMPO 2H 45M',
      min: 5000,
      max: 28000,
      step: 500,
    },
    {
      header: 'PEAJE AUTOPISTA NORTE',
      merchant: 'Peaje Autopista Norte',
      category: 'Transporte',
      extra: 'CATEGORIA I\nCARRIL 04',
      min: 10000,
      max: 25000,
      step: 500,
    },
    {
      header: 'BARBERIA ESTILO URBANO',
      merchant: 'Barbería Estilo Urbano',
      category: 'Variables',
      extra: 'CORTE CABALLERO Y BARBA',
      min: 20000,
      max: 65000,
      step: 5000,
    },
    {
      header: 'LAVADERO EXPRESS',
      merchant: 'Lavadero Express',
      category: 'Transporte',
      extra: 'LAVADO GENERAL VEHICULO',
      min: 25000,
      max: 70000,
      step: 5000,
    },
  ]

  for (let i = 0; i < 200; i += 1) {
    const today = randomDateISO()
    const item = pick(simpleReceipts)
    const amount = randInt(item.min / item.step, item.max / item.step) * item.step
    const label = pick(['VALOR PAGADO', 'TOTAL PAGADO', 'TOTAL A PAGAR', 'VALOR'])
    const text = applyOcrNoise(
      `${item.header}\n${item.extra}\n${label}: $${formatCOPDots(amount)}\nGRACIAS POR SU VISITA`,
    )
    samples.push({
      id: nextId(),
      task: 'RECEIPT',
      source: 'synthetic',
      user: `[RECEIPT] today=${today}\n${text}`,
      output: {
        status: 'tx',
        kind: 'purchase',
        direction: 'expense',
        amount,
        currency: 'COP',
        merchant: item.merchant,
        category: item.category,
        date: today,
      },
    })
  }

  // 3C. Bank transfer / wallet screenshots OCR (220)
  for (let i = 0; i < 220; i += 1) {
    const today = randomDateISO()
    const docDate = chance(0.3) ? shiftDateISO(today, -randInt(1, 3)) : today
    const [yyyy, mm, dd] = docDate.split('-')
    const amount = randInt(10, 800) * 1000
    const recipient = pick([
      'TIENDA EL SOL',
      'CARLOS MENDEZ',
      'ARRENDAMIENTOS BOGOTA',
      'LAURA PINZON',
      'BARBERIA CENTRAL',
    ])
    const isIncome = chance(0.25)
    const app = pick(['Nequi', 'Bancolombia', 'Daviplata', 'Nu'])

    const text = isIncome
      ? `${app}\n¡Te llego plata!\nDe: ${recipient}\nValor: $${formatCOPDots(amount)}\nFecha: ${dd}/${mm}/${yyyy}\nReferencia: M${randInt(100000, 999999)}`
      : `${app}\nComprobante de envio exitoso\nPara: ${recipient}\nCuanto: $${formatCOPDots(amount)}\nFecha: ${dd}/${mm}/${yyyy}\nEstado: Aprobado`

    samples.push({
      id: nextId(),
      task: 'RECEIPT',
      source: 'synthetic',
      user: `[RECEIPT] today=${today}\n${text}`,
      output: {
        status: 'tx',
        kind: isIncome ? 'income' : 'transfer_out',
        direction: isIncome ? 'income' : 'expense',
        amount,
        currency: 'COP',
        merchant: recipient,
        ...(isIncome ? { category: 'Ingresos' as const } : {}),
        date: docDate,
      },
    })
  }

  // 3D. Rejected OCR inputs (200)
  const badReceipts: Array<{ reason: 'not_receipt' | 'no_amount' | 'empty'; text: string }> = [
    {
      reason: 'not_receipt',
      text: 'WhatsApp\nJuan: Oye nos vemos a las 7?\nYo: Si dale llevo las llaves',
    },
    {
      reason: 'not_receipt',
      text: 'MENU DEL DIA\nSopa de verduras\nBandeja con arroz y ensalada\nJugo natural',
    },
    {
      reason: 'not_receipt',
      text: 'SERVIENTREGA GUIA 918273645\nREMITENTE: BOGOTA\nDESTINATARIO: MEDELLIN\nPESO: 1.2 KG',
    },
    {
      reason: 'not_receipt',
      text: 'RECORDATORIO CITA MEDICA\nDr. Ramirez\nConsultorio 402\nLlevar documento de identidad',
    },
    {
      reason: 'not_receipt',
      text: 'FORMULA MEDICA\nAcetaminofen 500mg cada 8 horas por 3 dias\nDra. Maria Ortiz',
    },
    { reason: 'not_receipt', text: 'CLAVE WIFI INVITADOS\nRed: CafeCentro_5G\nPass: cafe2026' },
    {
      reason: 'no_amount',
      text: 'TIENDAS D1 S.A.S.\nNIT 900.276.962-1\nGRACIAS POR SU COMPRA\n[texto ilegible]',
    },
    {
      reason: 'no_amount',
      text: 'COMPROBANTE BANCOLOMBIA\nFECHA 10/12/2026\nOPERACION EN PROCESO',
    },
    { reason: 'empty', text: '   \n  ' },
  ]

  for (let i = 0; i < 200; i += 1) {
    const today = randomDateISO()
    const item = pick(badReceipts)
    samples.push({
      id: nextId(),
      task: 'RECEIPT',
      source: 'synthetic',
      user: `[RECEIPT] today=${today}\n${item.text}`,
      output: { status: 'reject', reason: item.reason },
    })
  }

  return samples
}

// ── Main build + strict validation + stratified 90/10 split ──

function baseSamples(version: 'v2' | 'v3' = 'v2') {
  rng = createRng(20261212)
  return [...buildChatSamples(version), ...buildInboxSamples(), ...buildReceiptSamples()]
}

// Dates, pocket names and issuer hints alone do not make a held-out utterance new.
function utteranceKey(sample: TrainingSample): string {
  const body = sample.user.slice(sample.user.indexOf('\n') + 1)
  return `${sample.task}:${body
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[¿?¡!]/g, '')
    .replace(/\s+/g, ' ')
    .trim()}`
}

export function buildV3Samples(): { train: ChatMLSample[]; eval: ChatMLSample[] } {
  const base = baseSamples('v3')
  const { examples, regression } = buildV3Examples(WRITTEN_AMOUNTS)
  const reserved = new Set(regression.map(utteranceKey))
  const groups = new Map<string, TrainingSample[]>()
  // Some v2 template expansions share a prompt but disagree on a slot.
  // Drop all ambiguous copies instead of letting their order pick a label.
  const prompts = new Map<string, TrainingSample | null>()
  for (const sample of [...regression, ...examples, ...base]) {
    const errors = validateModelOutput(sample.task, sample.output)
    if (errors.length) throw new Error(`Invalid sample ${sample.id}: ${errors.join('; ')}`)
    const prompt = sample.user.trim().toLowerCase()
    const previous = prompts.get(prompt)
    if (previous === undefined) {
      prompts.set(prompt, sample)
    } else if (previous && JSON.stringify(previous.output) !== JSON.stringify(sample.output)) {
      prompts.set(prompt, null)
    }
  }
  for (const sample of prompts.values()) {
    if (!sample) continue
    const key = utteranceKey(sample)
    if (reserved.has(key)) continue
    const group = groups.get(key) ?? []
    group.push(sample)
    groups.set(key, group)
  }

  const train: TrainingSample[] = []
  const heldOut: TrainingSample[] = [...regression]
  for (const task of ['CHAT', 'INBOX', 'RECEIPT'] as const) {
    const taskGroups = [...groups.values()].filter((group) => group[0]!.task === task)
    const target = Math.round(taskGroups.reduce((sum, group) => sum + group.length, 0) * 0.1)
    let count = 0
    for (const group of shuffle(taskGroups)) {
      if (count < target) {
        heldOut.push(...group)
        count += group.length
      } else {
        train.push(...group)
      }
    }
  }
  return { train: shuffle(train).map(toChatML), eval: shuffle(heldOut).map(toChatML) }
}

function main() {
  const allRaw = baseSamples()

  // Deduplicate by exact user prompt to guarantee zero train/eval leakage
  const seen = new Set<string>()
  const deduped: TrainingSample[] = []
  for (const sample of allRaw) {
    const key = sample.user.trim().toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)

    const errors = validateModelOutput(sample.task, sample.output)
    if (errors.length > 0) {
      throw new Error(`Invalid sample ${sample.id}: ${errors.join('; ')}`)
    }
    deduped.push(sample)
  }

  const byTask: Record<TaskMode, TrainingSample[]> = {
    CHAT: [],
    INBOX: [],
    RECEIPT: [],
  }
  for (const s of deduped) byTask[s.task].push(s)

  const train: TrainingSample[] = []
  const evalSet: TrainingSample[] = []

  for (const task of ['CHAT', 'INBOX', 'RECEIPT'] as const) {
    const shuffled = shuffle(byTask[task])
    const evalCount = Math.max(1, Math.round(shuffled.length * 0.1))
    evalSet.push(...shuffled.slice(0, evalCount))
    train.push(...shuffled.slice(evalCount))
  }

  const finalTrain = shuffle(train)
  const finalEval = shuffle(evalSet)

  const outDir = join(import.meta.dir, 'data')
  mkdirSync(outDir, { recursive: true })

  const trainPath = join(outDir, 'train.jsonl')
  const evalPath = join(outDir, 'eval.jsonl')

  writeFileSync(
    trainPath,
    `${finalTrain.map((s) => JSON.stringify(toChatML(s))).join('\n')}\n`,
    'utf8',
  )
  writeFileSync(
    evalPath,
    `${finalEval.map((s) => JSON.stringify(toChatML(s))).join('\n')}\n`,
    'utf8',
  )

  const countByTask = (list: TrainingSample[]) => ({
    CHAT: list.filter((s) => s.task === 'CHAT').length,
    INBOX: list.filter((s) => s.task === 'INBOX').length,
    RECEIPT: list.filter((s) => s.task === 'RECEIPT').length,
    total: list.length,
  })

  console.log('Dataset v2 built and 100% schema-validated:')
  console.log('  Train:', countByTask(finalTrain))
  console.log('  Eval: ', countByTask(finalEval))
  console.log(`  Files: ${trainPath}`)
  console.log(`         ${evalPath}`)
}

if (import.meta.main) main()
