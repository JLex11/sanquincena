import { describe, expect, test } from 'bun:test'
import { CATEGORY_PROTOTYPES, QUERY_PROTOTYPES } from '../prototypes'

/**
 * Frozen model contract: E5 builds its passages by iterating these arrays in
 * order. Reordering or rewriting them changes embeddings/ties and requires a
 * router evaluation, not a cosmetic edit.
 */
describe('E5 prototype order', () => {
  test('query prototypes preserve exact order, kind and text', () => {
    expect(QUERY_PROTOTYPES.map((p) => [p.kind, p.text])).toEqual([
      ['breakdown', 'dónde estoy botando plata o gastando más'],
      ['breakdown', 'en qué se me está yendo el dinero por categoría'],
      ['breakdown', 'desglose y distribución de gastos por categoría'],
      ['events', 'lista detallada de compras y movimientos realizados'],
      ['events', 'historial completo de pagos y transacciones'],
      ['trend', 'evolución y tendencia de gastos mes a mes en gráfica'],
      ['trend', 'cómo suben o bajan mis gastos a lo largo de los meses'],
      ['projection', 'cómo voy a terminar el mes con mi saldo futuro'],
      ['projection', 'si me alcanza el dinero hasta el cierre del mes'],
      ['safe_to_spend', 'cuánto puedo gastar tranquilo sin descuadrarme'],
      ['safe_to_spend', 'dinero libre disponible para gastar sin tocar compromisos'],
      ['balance', 'saldo total actual en mis cuentas y bolsillos'],
      ['balance', 'cuánto dinero tengo guardado en total'],
      ['debts', 'cuotas tarjetas de crédito y préstamos que debo'],
      ['debts', 'total de deudas activas y saldos pendientes'],
      ['receivables', 'personas que me deben dinero y cuentas por cobrar'],
      ['receivables', 'préstamos que hice a otros y no me han pagado'],
      ['upcoming', 'facturas recibos y obligaciones próximas por vencer'],
      ['upcoming', 'compromisos pendientes que debo pagar pronto'],
      ['briefing', 'resumen ejecutivo de cómo voy esta quincena o ciclo'],
      ['briefing', 'diagnóstico rápido de mi situación financiera actual'],
    ])
  })

  test('category prototypes preserve exact order, label and text', () => {
    expect(CATEGORY_PROTOTYPES.map((p) => [p.category, p.text])).toEqual([
      [
        'Comida',
        'almuerzo desayuno cena restaurante domicilio rappi mercado supermercado café mecato panadería',
      ],
      [
        'Transporte',
        'gasolina tanqueada mecánico taller moto carro pasaje bus transmilenio metro uber taxi peaje parqueadero',
      ],
      [
        'Vivienda',
        'arriendo alquiler administración hipoteca apartamento casa mudanza arreglos del hogar',
      ],
      [
        'Servicios',
        'recibo de luz energía agua gas natural internet wifi plan de celular recarga móvil teléfono',
      ],
      [
        'Salud',
        'droguería farmacia medicamentos cita médica odontólogo exámenes laboratorio eps prepagada',
      ],
      [
        'Ocio',
        'cine rumba fiesta bar concierto videojuegos netflix spotify suscripción entretenimiento paseo',
      ],
      ['Educacion', 'universidad matrícula curso libro diplomado clase academia útiles escolares'],
      [
        'Ropa',
        'ropa zapatos tenis camisa pantalón chaqueta tienda moda vestuario peluquería barbería',
      ],
      [
        'Mascotas',
        'veterinario concentrado comida perro gato arena mascota vacuna peluquería canina',
      ],
      ['Familia', 'mamá papá hijos familia regalo ayuda familiar mesada colegio'],
      ['Deudas', 'cuota tarjeta de crédito abono préstamo banco interés pago deuda'],
      [
        'Ingresos',
        'salario sueldo nómina quincena prima bonificación pago cliente honorarios venta',
      ],
      ['Ahorro', 'ahorro alcancía fondo de emergencia reserva meta inversión bolsillo remunerado'],
      [
        'Variables',
        'imprevisto compra varia diligencia papelería ferretería miscelánea otro gasto',
      ],
    ])
  })
})
