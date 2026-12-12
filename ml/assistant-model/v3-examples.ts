import type { ChatOutput, InboxOutput, ReceiptOutput, TrainingSample } from './schema'

type WrittenAmount = readonly [number, string]
const pocketSets = ['', 'Principal', 'Principal,Ahorro,Nequi', 'Efectivo,Nequi', 'Bancolombia,Nu']
const platforms = ['Uber', 'DiDi', 'Rappi', 'Cabify', 'inDrive']

function projection(period: 'weekend' | 'this_month'): ChatOutput {
  return { intent: 'query_projection', queryKind: 'projection', period }
}

function activity(movementKind: 'income' | 'expense', period: ChatOutput['period']): ChatOutput {
  return { intent: 'query_movements', queryKind: 'movements', movementKind, period, scope: 'paid' }
}

function pesos(amount: number) {
  return `$${amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`
}

export function buildV3Examples(writtenAmounts: readonly WrittenAmount[]) {
  const examples: TrainingSample[] = []
  const regression: TrainingSample[] = []
  const date = () =>
    new Date(Date.UTC(2026, 0, 1 + (examples.length % 365))).toISOString().slice(0, 10)
  const chat = (
    text: string,
    output: ChatOutput,
    pockets = pocketSets[examples.length % pocketSets.length]!,
  ) => {
    const header = `[CHAT] today=${date()}${pockets ? ` pockets=${pockets}` : ''}`
    examples.push({
      id: `v3-chat-${examples.length}`,
      task: 'CHAT',
      source: 'synthetic',
      user: `${header}\n${text}`,
      output,
    })
  }
  function inbox(text: string, output: InboxOutput, issuer = 'generic') {
    examples.push({
      id: `v3-inbox-${examples.length}`,
      task: 'INBOX',
      source: 'synthetic',
      user: `[INBOX] today=${date()} issuer=${issuer}\n${text}`,
      output,
    })
  }
  function receipt(text: string, output: ReceiptOutput) {
    examples.push({
      id: `v3-ocr-${examples.length}`,
      task: 'RECEIPT',
      source: 'synthetic',
      user: `[RECEIPT] today=${date()}\n${text}`,
      output,
    })
  }

  // The regression prompts are excluded from training even across date/pocket changes.
  for (const pockets of pocketSets) {
    for (const text of ['llegó a finde?', 'llegó a finde mes?']) {
      const context = pockets ? ` pockets=${pockets}` : ''
      regression.push({
        id: `v3-regression-chat-${regression.length}`,
        task: 'CHAT',
        source: 'seed',
        user: `[CHAT] today=2026-12-11${context}\n${text}`,
        output: projection(text.includes('mes') ? 'this_month' : 'weekend'),
      })
    }
  }
  regression.push(
    {
      id: 'v3-regression-uber',
      source: 'seed',
      task: 'INBOX',
      user: '[INBOX] today=2026-12-11 issuer=generic\nUber: Genera hasta $90,000 adicionales este fin de semana con Uber Moto. Conoce mas en tu app. Aplican T&CS: https://example.org/oferta',
      output: { status: 'reject', reason: 'marketing' },
    },
    {
      id: 'v3-regression-horizon',
      source: 'seed',
      task: 'CHAT',
      user: '[CHAT] today=2026-12-11 pockets=Principal,Ahorro\ncómo estoy dentro de dos meses?',
      output: { intent: 'query_projection', queryKind: 'projection', horizonDays: 60 },
    },
    {
      id: 'v3-regression-income',
      source: 'seed',
      task: 'CHAT',
      user: '[CHAT] today=2026-12-11 pockets=Principal,Ahorro,Nequi\nhoy me pagaron un bono navideño de dos millones y medio',
      output: {
        intent: 'create_movement',
        kind: 'income',
        title: 'Bono navideño',
        category: 'Ingresos',
        amount: 2500000,
        paid: true,
        date: '2026-12-11',
      },
    },
    {
      id: 'v3-regression-merchant',
      source: 'seed',
      task: 'RECEIPT',
      user: '[RECEIPT] today=2026-12-11\nRESTAURANTE EL FOGON PAISA\nNIT 901223344-5\n10/12/2026 13:45\nBANDEJA PAISA 38.000\nJUGO MORA 9.000\nSUBT0TAL 47.000\nIMPOCONSUMO 8% 3.760\nPROPINA 4.700\nT0TAL A PAGAR 55.460\nEFECTIVO 100.000\nVUELTAS 44.540',
      output: {
        status: 'tx',
        kind: 'purchase',
        direction: 'expense',
        merchant: 'El Fogón Paisa',
        amount: 55460,
        currency: 'COP',
        category: 'Comida',
        date: '2026-12-10',
      },
    },
  )

  // Contrast colloquial weekend and month-end projections, including autocorrect.
  const openings = [
    'llego',
    'llegó',
    'sí llego',
    'alcanzo',
    'aguanto',
    'me da',
    'me alcanza',
    'sobrevivo',
    'me rinde la plata',
    'llegaré',
  ]
  const periods = {
    weekend: [
      'al finde',
      'al fin de semana',
      'hasta el domingo',
      'hasta este finde',
      'hasta fin de semana',
    ],
    this_month: [
      'a fin de mes',
      'a finde mes',
      'a fin d mes',
      'al cierre del mes',
      'hasta el último día del mes',
    ],
  } as const
  for (const period of ['weekend', 'this_month'] as const) {
    for (const opening of openings) {
      for (const end of periods[period]) {
        for (const lead of ['', 'será que ', 'con lo que tengo ', 'decime si ']) {
          chat(`${lead}${opening} ${end}?`, projection(period))
        }
      }
    }
  }

  const horizons = [
    ['una semana', 7],
    ['dos semanas', 14],
    ['tres semanas', 21],
    ['cuatro semanas', 28],
    ['un mes', 30],
    ['dos meses', 60],
    ['tres meses', 90],
    ['seis meses', 180],
    ['2 meses', 60],
    ['3 meses', 90],
    ['1 mes', 30],
    ['2 semanas', 14],
    ['3 semanas', 21],
    ['4 semanas', 28],
    ['5 días', 5],
    ['7 días', 7],
    ['diez días', 10],
    ['quince días', 15],
    ['20 dias', 20],
    ['25 días', 25],
    ['30 días', 30],
    ['45 dias', 45],
    ['60 días', 60],
    ['90 días', 90],
    ['una quincena', 15],
  ] as const
  for (const [span, horizonDays] of horizons) {
    for (const prefix of [
      'cómo estaré en',
      'cuánto tendré en',
      'me aguanta la plata',
      'me alcanza para',
      'cómo pinta esto en',
      'cuánta plata me queda en',
      'me quedo corto en',
      'cómo estaré dentro de',
      'muéstrame mi proyección a',
      'cuánto me queda de aquí a',
      'llego bien en',
      'tengo pa sobrevivir',
    ]) {
      chat(`${prefix} ${span}?`, {
        intent: 'query_projection',
        queryKind: 'projection',
        horizonDays,
      })
    }
  }

  for (const [index, platform] of platforms.entries()) {
    for (let i = 1; i <= 10; i++) {
      const amount = (30 + index * 5 + i * 10) * 1000
      const cash = pesos(amount)
      const words = `${amount / 1000} mil`
      const job = platform === 'Rappi' ? 'entregas' : 'viajes'
      const income = {
        intent: 'create_movement',
        kind: 'income',
        title: platform,
        amount,
        category: 'Ingresos',
        paid: true,
      } as const
      chat(`me llegó ${words} de ${platform}`, { ...income, date: date() })
      chat(`me pagaron ${cash} por ${job} de ${platform}`, { ...income, date: date() })
      chat(`pagué ${words} en ${platform}`, {
        intent: 'create_movement',
        kind: 'expense',
        title: platform,
        amount,
        category: platform === 'Rappi' ? 'Comida' : 'Transporte',
        date: date(),
        paid: true,
      })
      chat(`gana hasta ${cash} con ${platform}`, { intent: 'unknown' })
      chat(`si trabajo con ${platform} podría ganar ${words}`, { intent: 'unknown' })
      chat(`puedo pagar ${cash} en ${platform} sin quedarme corto?`, { intent: 'unknown' })
      chat(`¿me alcanzan ${words} hasta el finde?`, projection('weekend'))

      const marketing = { status: 'reject', reason: 'marketing' } as const
      inbox(
        `${platform}: Genera hasta ${cash} adicionales este finde. Conoce más en tu app.`,
        marketing,
      )
      inbox(
        `${platform}: Completa ${i + 4} ${job} y recibe ${cash} de bono. Aplican T&C.`,
        marketing,
      )
      inbox(`${platform}: Tu pago por ${cash} se procesará mañana.`, {
        status: 'reject',
        reason: 'reminder',
      })
      const deposit = {
        status: 'tx',
        direction: 'income',
        amount,
        merchant: platform,
        currency: 'COP',
        category: 'Ingresos',
      } as const
      inbox(`${platform}: Te consignamos ${cash} por tus ${job}.`, {
        ...deposit,
        type: 'income',
        date: date(),
      })
      inbox(
        `Nequi: Recibiste ${cash} de ${platform} en tu cuenta.`,
        { ...deposit, type: 'transfer_in', date: date() },
        'nequi',
      )
      inbox(
        `Compra aprobada por ${cash} en ${platform}. Conoce más en tu app.`,
        {
          status: 'tx',
          type: 'purchase',
          direction: 'expense',
          amount,
          merchant: platform,
          currency: 'COP',
          category: platform === 'Rappi' ? 'Comida' : 'Transporte',
          date: date(),
        },
        'nu',
      )
    }
  }

  for (const [amount, words] of writtenAmounts) {
    for (const title of ['Prima', 'Bono', 'Comisión', 'Sueldo', 'Honorarios']) {
      const income = {
        intent: 'create_movement',
        kind: 'income',
        title,
        amount,
        category: 'Ingresos',
      } as const
      chat(`me llegó el pago de ${title.toLowerCase()} por ${words}`, {
        ...income,
        date: date(),
        paid: true,
      })
      chat(`pendiente de pago: ${title.toLowerCase()} por ${words}`, {
        ...income,
        date: date(),
        paid: false,
      })
    }
  }

  const merchants = [
    'El Fogón del Valle',
    'La Casa Paisa',
    'Café Mirador',
    'El Hornito',
    'Comedor Central',
    'Restaurante Los Pinos',
    'Panadería La 80',
    'Mercado La Estrella',
    'Parrilla El Sol',
    'Arepas La Abuela',
  ]
  for (let i = 0; i < 300; i++) {
    const merchant = merchants[i % merchants.length]!
    const subtotal = 10000 + ((i * 1700) % 69000)
    const tax = Math.round(subtotal * 0.08)
    const tip = i % 3 === 0 ? Math.round(subtotal * 0.1) : 0
    const amount = subtotal + tax + tip
    const payment = Math.ceil(amount / 50000) * 50000
    const [year, month, day] = date().split('-')
    const total = ['T0TAL A PAGAR', 'TOTAL', 'VALOR PAGADO', 'TOTAI A PAGAR'][i % 4]
    const lines = [
      merchant.toUpperCase(),
      `FACTURA POS ${i + 101}`,
      `${day}/${month}/${year}`,
      `SUBT0TAL ${pesos(subtotal)}`,
      `IMPOCONSUMO 8% ${pesos(tax)}`,
      `PROPINA ${pesos(tip)}`,
      `${total} ${pesos(amount)}`,
      `EFECTIVO ${pesos(payment)}`,
      `VUELTAS ${pesos(payment - amount)}`,
    ]
    receipt(lines.join('\n'), {
      status: 'tx',
      kind: 'purchase',
      direction: 'expense',
      amount,
      date: date(),
      merchant,
      category: 'Comida',
      currency: 'COP',
    })
  }

  for (const prefix of [
    '¿cuánto gasté',
    'cuánto pagué',
    'qué compré',
    'cuánta plata me gasté',
    'muéstrame mis gastos',
  ]) {
    for (const suffix of [
      'el finde pasado',
      'el fin de semana pasado',
      'el último finde',
      'el finde anterior',
      'el fin de semana anterior',
    ]) {
      chat(`${prefix} ${suffix}?`, activity('expense', 'last_weekend'))
    }
  }
  for (const prefix of [
    'cuánto me llegó',
    'cuánto recibí',
    'qué ingresos tuve',
    'cuánto me entró',
    'cuánto gané',
  ]) {
    for (const suffix of [
      'este mes',
      'en lo que va de mes',
      'durante este mes',
      'en el mes actual',
      'en este mes',
    ]) {
      chat(`${prefix} ${suffix}?`, activity('income', 'this_month'))
    }
  }
  for (let i = 0; i < 50; i++) {
    const cash = pesos(15000 + i * 3000)
    chat(`¿y si gasto ${cash} en comida?`, { intent: 'unknown' })
    chat(`no registrés nada, solo estaba mirando un precio de ${cash}`, { intent: 'unknown' })
    chat(`el precio era ${cash} pero no lo compré`, { intent: 'unknown' })
    chat(`¿cuánto son ${cash} en dólares?`, { intent: 'unknown' })
    receipt(`COTIZACIÓN ${i + 1}\nPRECIO ${cash}\nNO VÁLIDO COMO FACTURA`, {
      status: 'reject',
      reason: 'not_receipt',
    })
  }
  return { examples, regression }
}
