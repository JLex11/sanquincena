import type { InboxOutput, InboxRejectReason, ReceiptOutput, TrainingSample } from './schema'

const given = [
  'PEDRO LUIS',
  'MARÍA DEL PILAR',
  'LUIS FERNANDO',
  'ANA SOFÍA',
  'JUAN DE DIOS',
  'JULIÁN ANDRÉS',
  'ÁNGELA MARÍA',
  'José Luis',
  'LUZ DARY',
  'ROSA ELENA',
  'JORGE LUIS',
  'CARMEN ROSA',
  'MIGUEL ÁNGEL',
  'María José',
  'DIEGO ALEJANDRO',
  'ANDREA PAOLA',
  'ÓSCAR IVÁN',
  'LUIS CARLOS',
  'ANA MARÍA',
  'JUAN PABLO',
]
const surnames = [
  'GÓMEZ RUIZ',
  'DE LA CRUZ',
  'HENRÍQUEZ',
  'DEL RÍO',
  'CASTAÑO',
  'MUÑOZ PEÑA',
  'QUINTERO',
  'GÓMEZ LÓPEZ',
  'GARCÍA',
  'NIÑO DÍAZ',
  'OCHOA MARTÍNEZ',
  'ZÚÑIGA',
  'GOMEZ',
  'RINCÓN',
  'GUTIÉRREZ',
  'BOLAÑOS',
]
// Reserve complete names across every date, amount and recipient template.
const newNames = [
  'PEDRO LUIS GOMEZ',
  'MARÍA DEL CARMEN ORTIZ',
  'LUIS EDUARDO PEÑA',
  'YULIETH ARIAS',
  'DANIELA DEL VALLE',
  'Andrés de la Torre',
  'ÁLVARO JOSÉ CANO',
  'JAIRO ANDRÉS CEDEÑO',
  'CARLOS DAVID SALAZAR',
  'Luz Marina Córdoba',
  'JUAN SEBASTIÁN ROJAS',
  'MARTHA LUCÍA DELGADO',
]
const storeTypes = [
  'Café',
  'Panadería',
  'Asadero',
  'Restaurante',
  'Parrilla',
  'Frutería',
  'Pizzería',
  'Heladería',
  'Pastelería',
]
const storeNames = [
  'El Guadual',
  'La 72',
  'Sazón & Sabor',
  'Don José',
  'El Poblado',
  'Doña Luz',
  'La Estación',
  'Caña y Miel',
  'Los Sauces',
  'La Esquina',
]
const newStores = [
  'Café El Triángulo',
  'Asadero Doña Inés',
  'Panadería San Nicolás',
  'Pizzería La 93',
  'Frutería El Jardín',
  'Parrilla Los Álamos',
]

function pesos(n: number) {
  return `$${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`
}

export function buildV31Examples(): { train: TrainingSample[]; eval: TrainingSample[] } {
  const train: TrainingSample[] = []
  const heldOut: TrainingSample[] = []
  for (const testing of [false, true]) {
    const rows = testing ? heldOut : train
    const today = () =>
      new Date(Date.UTC(2026, 0, 1 + ((rows.length * 37 + 344) % 365))).toISOString().slice(0, 10)
    function add(
      task: 'INBOX' | 'RECEIPT',
      text: string,
      output: InboxOutput | ReceiptOutput,
      issuer = 'generic',
    ) {
      rows.push({
        id: `v31-${testing ? 'eval' : 'train'}-${rows.length}`,
        source: 'synthetic',
        task,
        user: `[${task}] today=${today()}${task === 'INBOX' ? ` issuer=${issuer}` : ''}\n${text}`,
        output,
      })
    }
    const reject = (text: string, reason: InboxRejectReason) =>
      add('INBOX', text, { status: 'reject', reason })
    for (let i = 0; i < (testing ? newNames.length : 240); i++) {
      const first = given[i % given.length]!
      const last = surnames[(Math.floor(i / given.length) + (i % given.length)) % surnames.length]!
      const name = testing ? newNames[i]! : `${first} ${last}`
      const merchant =
        testing || i % 6 !== 3
          ? name
          : name.toLowerCase().replace(/(?:^| )\p{L}/gu, (s) => s.toUpperCase())
      const amount = 64500 + ((i * 137) % 1700) * 100
      const cash = pesos(amount)
      const variant = (i + Math.floor(i / given.length)) % 5
      const incoming = variant === 4
      const text = [
        `Nequi: Enviaste ${cash} a ${merchant}. Si no reconoces el movimiento avisanos.`,
        `Nequi: Enviaste ${cash} a ${merchant}. Revisa tu saldo en la app.`,
        `Nequi: Enviaste ${cash} a ${merchant}.`,
        `Transferencia exitosa por ${cash} hacia ${merchant} desde cuenta *${3200 + i}.`,
        `Recibiste ${cash} en tu DaviPlata de ${merchant}. Consulta tus movimientos.`,
      ][variant]!
      add(
        'INBOX',
        text,
        {
          status: 'tx',
          type: incoming ? 'transfer_in' : 'transfer_out',
          direction: incoming ? 'income' : 'expense',
          ...(incoming ? { category: 'Ingresos' as const } : {}),
          amount,
          merchant,
          currency: 'COP',
          date: today(),
        },
        incoming ? 'daviplata' : variant === 3 ? 'bbva' : 'nequi',
      )
    }

    const stores = testing
      ? newStores
      : storeTypes.flatMap((type) => storeNames.map((name) => `${type} ${name}`))
    for (const [i, store] of stores.entries()) {
      const merchant = i % 3 === 1 ? store.toUpperCase() : store
      const amount = 8900 + ((i * 223 + rows.length) % 1200) * 100
      const sale = {
        status: 'tx',
        direction: 'expense',
        currency: 'COP',
        merchant,
        amount,
        category: 'Comida',
      } as const
      const body =
        i % 2 === 0
          ? `Compraste ${pesos(amount)} en ${merchant}. Tarjeta *${4300 + i}.`
          : `Compra aprobada por ${pesos(amount)} en ${merchant}. Más información en la app.`
      add('INBOX', body, { ...sale, type: 'purchase', date: today() }, i % 2 ? 'nu' : 'bancolombia')
      const total = i % 2 ? 'T0TAL A PAGAR' : 'TOTAL PAGADO'
      const date = today()
      add(
        'RECEIPT',
        [
          merchant,
          `FACTURA DE VENTA Nº ${7032 + i}`,
          date,
          `SUBTOTAL ${pesos(amount - 1500)}`,
          'PROPINA $1.500',
          `${total} ${pesos(amount)}`,
          'PAGO CON TARJETA',
        ].join('\n'),
        { ...sale, kind: 'purchase', date },
      )
    }

    // Pair offers and completed deposits of identical value so the amount cannot decide.
    for (let i = 0; i < (testing ? 8 : 96); i++) {
      const amount = (testing ? 17 + i * 7 : 2 + i) * 250000
      const cash = pesos(amount)
      const offers = [
        `Tienes un crédito preaprobado hasta por ${cash}. Pídelo en la app.`,
        `Solicita hoy tu cupo de crédito preaprobado de hasta ${cash} con tasa preferencial.`,
        `Tu préstamo por ${cash} está preaprobado. Actívalo en línea.`,
        `Oferta especial: te prestamos hasta ${cash}. Simula las cuotas en la app.`,
        `Cupo pre-aprobado de hasta ${cash}. Sujeto a estudio y aprobación.`,
        `Aprovecha tu crédito de libre inversión por ${cash}. Solicítalo aquí.`,
        `Tienes un credito preaprobado de hasta ${cash}. Aprovecha nuestra tasa especial.`,
        `Puedes recibir ${cash} en tu cuenta si solicitas tu préstamo hoy.`,
      ]
      reject(
        testing
          ? `Banco: ${offers[(i + 1) % offers.length]} Aplican condiciones.`
          : offers[i % offers.length]!,
        'marketing',
      )
      const deposits = [
        `Te consignamos ${cash} por desembolso de tu crédito. Revisa tu cuenta.`,
        `Recibiste ${cash} en tu cuenta por desembolso de préstamo.`,
        `Desembolso exitoso: te abonamos ${cash} a tu cuenta de ahorros.`,
        `Tu crédito fue desembolsado. Abono realizado por ${cash}.`,
      ]
      add('INBOX', testing ? `Banco: ${deposits[i % 4]}` : deposits[i % 4]!, {
        status: 'tx',
        type: 'income',
        direction: 'income',
        currency: 'COP',
        amount,
        date: today(),
        category: 'Ingresos',
      })
    }
    for (let i = 0; i < (testing ? 2 : 24); i++) {
      const id = (testing ? 842137 : 312450) + i * 129
      const cash = pesos(((id % 1400) + 100) * 100)
      const service = ['soporte', 'servicio al cliente', 'nuestro equipo de atención'][i % 3]
      reject(
        `Gracias por comunicarte con ${service}. Tu caso ${id} fue cerrado.`,
        'not_transaction',
      )
      reject(
        `La solicitud #${id} ha sido resuelta. Califica la atención recibida.`,
        'not_transaction',
      )
      reject(`Tu código para confirmar la compra de ${cash} es ${id}. No lo compartas.`, 'otp')
      reject(
        `Detectamos un inicio de sesión desde un nuevo dispositivo a las ${i}:35. Referencia ${id}.`,
        'login',
      )
      reject(`Recuerda que mañana vence el pago de tu cuota por ${cash}.`, 'reminder')
      reject(
        `Saldo disponible de tu cuenta de ahorro: ${cash}. Consulta finalizada.`,
        'balance_only',
      )
      reject(
        `Ya puedes descargar el extracto de tu tarjeta terminada en ${id % 10000}.`,
        'statement',
      )
      reject(`Compra por $*** en la tienda ${id}. Valor no disponible.`, 'invalid_amount')
      add('RECEIPT', `FACTURA DE VENTA ${id}\nCAJA PRINCIPAL\nTOTAL A PAGAR [ilegible]`, {
        status: 'reject',
        reason: 'no_amount',
      })
      add('RECEIPT', `TURNO DE ATENCIÓN\nTicket ${id}\nEspere su llamado en la sala`, {
        status: 'reject',
        reason: 'not_receipt',
      })
    }
  }
  return { train, eval: heldOut }
}
