import { describe, expect, it } from 'vitest'
import {
  feesNotAdded,
  guessColumns,
  guessDayOrder,
  guessDecimalMark,
  guessSigns,
  guessTradeColumns,
  guessTradeMark,
  importRowFrom,
  readImportTable,
  readTradeTable,
  tradeRowFrom,
} from '../src'

const trades = (...lines: readonly string[]) => {
  const table = readTradeTable(lines.join('\n'))
  const columns = guessTradeColumns(table)
  const decimalMark = guessTradeMark(table, columns)
  const reading = {
    columns,
    decimalMark,
    signs: guessSigns(table, columns, decimalMark),
    dayOrder: guessDayOrder(table, columns),
    currency: 'EUR' as const,
  }
  return table.rows.map((row) => tradeRowFrom(row, table.headers, reading))
}

const positions = (...lines: readonly string[]) => {
  const table = readImportTable(lines.join('\n'))
  const columns = guessColumns(table.headers)
  const reading = {
    columns,
    decimalMark: guessDecimalMark(table, columns),
    currency: 'EUR' as const,
  }
  return table.rows.map((row) => importRowFrom(row, table.headers, reading))
}

const BOUGHT = { type: 'buy', day: '2025-02-14', quantity: 5, amount: 643.5, currency: 'EUR' }

const SOLD = { type: 'sell', day: '2025-03-03', quantity: 2, amount: 259, currency: 'EUR' }

const ROWS = [
  '14-02-2025,09:04,VWCE,IE00BK5BQT80,XET,XETA,5,"128,50",EUR,"-642,50",EUR,"-642,50",EUR,,"-1,00",EUR,"-643,50",EUR',
  '03-03-2025,09:04,VWCE,IE00BK5BQT80,XET,XETA,-2,"130,00",EUR,"260,00",EUR,"260,00",EUR,,"-1,00",EUR,"259,00",EUR',
]

describe('a history of trades in another language', () => {
  it.each([
    [
      'German',
      'Datum,Uhrzeit,Produkt,ISIN,Referenzbörse,Ausführungsort,Anzahl,Kurs,,Wert in Lokalwährung,,Wert,,Wechselkurs,Transaktionsgebühren,,Gesamt,',
    ],
    [
      'French',
      "Date,Heure,Produit,Code ISIN,Bourse,Lieu d'exécution,Quantité,Cours,,Montant devise locale,,Montant,,Taux de change,Frais de courtage,,Montant total,",
    ],
    [
      'Dutch',
      'Datum,Tijd,Product,ISIN,Beurs,Uitvoeringsplaats,Aantal,Koers,,Lokale waarde,,Waarde,,Wisselkoers,Transactiekosten en/of,,Totaal,',
    ],
    [
      'Italian',
      'Data,Ora,Prodotto,ISIN,Borsa di,Borsa,Quantità,Quotazione,,Valore locale,,Valore,,Tasso di cambio,Costi di transazione,,Totale,',
    ],
    [
      'Spanish',
      'Fecha,Hora,Producto,ISIN,Bolsa de,Centro de,Número,Precio,,Valor local,,Valor,,Tipo de,Costes de transacción,,Total,',
    ],
  ])('reads one without a column of types in %s', (_language, head) => {
    expect(trades(head, ...ROWS)).toEqual([
      { name: 'VWCE', symbol: '', isin: 'IE00BK5BQT80', time: '09:04:00', read: BOUGHT },
      { name: 'VWCE', symbol: '', isin: 'IE00BK5BQT80', time: '09:04:00', read: SOLD },
    ])
  })

  it.each([
    [
      'Buchungstag;Valuta;Typ;Bezeichnung;ISIN;Stück;Kurs;Betrag;Gebühr;Währung',
      ['Kauf', 'Verkauf', 'Dividende', 'Zinsen', 'Quellensteuer', 'Storno Kauf'],
    ],
    [
      'Date opération;Date valeur;Opération;Libellé;ISIN;Quantité;Cours;Montant net;Frais;Devise',
      ['Achat', 'Vente', 'Dividende', 'Intérêts', 'Frais de tenue', 'Achat annulé'],
    ],
    [
      'Transactiedatum;Valutadatum;Soort;Naam;ISIN;Aantal;Koers;Bedrag;Kosten;Munt',
      ['Koop', 'Verkoop', 'Dividend', 'Rente', 'Dividendbelasting', 'Koop geannuleerd'],
    ],
    [
      'Data operazione;Data valuta;Operazione;Titolo;ISIN;Quantità;Prezzo;Importo;Commissioni;Divisa',
      ['Acquisto', 'Vendita', 'Dividendo', 'Interessi', 'Ritenuta fiscale', 'Acquisto annullato'],
    ],
    [
      'Fecha operación;Fecha valor;Operación;Valor;ISIN;Títulos;Precio;Importe neto;Comisión;Divisa',
      ['Compra', 'Venta', 'Dividendo', 'Intereses', 'Retención', 'Compra anulada'],
    ],
  ])('tells what each row is under %s', (head, types) => {
    const read = trades(
      head,
      ...types.map(
        (type) => `14.02.2025;16.02.2025;${type};Apple;US0378331005;5;128,50;643,50;0,00;USD`,
      ),
    )
    const of = { day: '2025-02-14', amount: 643.5, currency: 'USD' }
    expect(read.map((row) => row.read)).toEqual([
      { ...of, type: 'buy', quantity: 5 },
      { ...of, type: 'sell', quantity: 5 },
      { ...of, type: 'dividend', quantity: null },
      { ...of, type: 'interest', quantity: null },
      { ...of, type: 'fee', quantity: null },
      'type',
    ])
    expect(read[0]).toMatchObject({ name: 'Apple', isin: 'US0378331005' })
  })

  it.each([
    ['3. März 2025', '2025-03-03'],
    ['3 juin 2025', '2025-06-03'],
    ['3 juil. 2025', '2025-07-03'],
    ['3 mrt 2025', '2025-03-03'],
    ['3 ott 2025', '2025-10-03'],
    ['3 ene 2025', '2025-01-03'],
  ])('reads the date %s', (date, day) => {
    expect(trades('Datum;Typ;Stück;Betrag', `${date};Kauf;1;10`)[0]?.read).toMatchObject({ day })
  })
})

describe('a list of holdings in another language', () => {
  it.each([
    ['Bezeichnung;ISIN;Gattung;Stück;Einstandskurs;Kurswert;Währung', 'Aktie'],
    ["Valeur;Code ISIN;Classe d'actifs;Quantité;PRU;Valorisation;Devise", 'Actions'],
    ['Naam;ISIN;Soort;Aantal;Gemiddelde koers;Waarde;Munt', 'Aandelen'],
    [
      'Titolo;Codice ISIN;Tipo strumento;Quantità;Prezzo medio di carico;Controvalore;Valuta',
      'Azioni',
    ],
    ['Valor;ISIN;Tipo de activo;Títulos;Precio medio;Valor de mercado;Divisa', 'Acciones'],
  ])('reads %s', (head, kind) => {
    expect(positions(head, `Apple;US0378331005;${kind};1.200,5;128,50;154264,25;USD`)).toEqual([
      {
        name: 'Apple',
        symbol: '',
        kind: 'stock',
        quantity: 1200.5,
        costBasis: { amount: 154_264.25, currency: 'USD' },
        manualValue: { amount: 154_264.25, currency: 'USD' },
      },
    ])
  })

  it('does not take the number of an order for a quantity', () => {
    expect(guessColumns(['Numero ordine', 'Titolo', 'Valore in EUR'])).toEqual({
      name: 1,
      value: 2,
    })
  })
})

describe('headings that could be taken for another field', () => {
  it.each([
    'Número;Fecha operación;Operación;Valor;Número de títulos;Precio;Importe neto;Divisa',
    'Numero;Data operazione;Operazione;Titolo;N. titoli;Prezzo;Importo netto;Divisa',
  ])('keeps the number of the order out of %s', (head) => {
    expect(trades(head, '10234;14/02/2025;Compra;Apple;5;128,50;643,50;EUR')[0]).toMatchObject({
      name: 'Apple',
      read: BOUGHT,
    })
  })

  it('reads the quantity that DEGIRO heads with Número, right before the price', () => {
    expect(
      trades(
        'Fecha;Producto;Número;Precio;Total',
        '14-02-2025;Apple;5;128,50;-643,50',
        '15-02-2025;Apple;-5;128,50;643,50',
      )[0]?.read,
    ).toEqual(BOUGHT)
  })

  it.each(['Valuta', 'Valuta instrumentului', 'Valuta pozitiei', 'Valuta cost'])(
    'reads the currency under %s in a Romanian list',
    (head) => {
      expect(
        positions(
          `Simbol;Denumire;Cantitate;Pret mediu;Valoare;${head}`,
          'AAPL;Apple;5;100;600;USD',
        ),
      ).toMatchObject([{ costBasis: { amount: 500, currency: 'USD' } }])
    },
  )

  it('does not take the German day of value for the currency', () => {
    expect(
      trades('Buchungstag;Valuta;Typ;Stück;Betrag', '14.02.2025;16.02.2025;Kauf;5;643,50')[0]?.read,
    ).toEqual(BOUGHT)
  })

  it.each([
    ['Titel', 'Stück', 'Kaufwert/Stück'],
    ['Producto', 'Títulos', 'Coste/acción'],
    ['Producto', 'Títulos', 'Coste (por título)'],
    ['Titel', 'Stück', 'Wert (%)'],
    ['Titel', 'Stück', 'Bestand in EUR'],
    ['Titel', 'Stück', 'Bestand in TRY'],
    ['Titel', 'Stück', 'Bestand ₺'],
    ['Titel', 'Stück', 'Anteile (%)'],
  ])('leaves out %s;%s;%s', (...head) => {
    expect(guessColumns(head)).toEqual({ name: 0, quantity: 1 })
  })

  it('tells a security from an amount under Valeur by its place', () => {
    expect(guessColumns(['Valeur', 'Quantité', 'Cours'])).toEqual({ name: 0, quantity: 1 })
    expect(guessColumns(['Symbole', 'Quantité', 'PRU', 'Valeur'])).toEqual({
      symbol: 0,
      quantity: 1,
      unitCost: 2,
      value: 3,
    })
  })

  it.each([
    ['Liquid alternatives', undefined],
    ['Corporate Actions', undefined],
    ['Liquidités', 'cash'],
    ['Liquidität', 'cash'],
  ])('reads the kind %s as %s', (word, kind) => {
    expect(positions('Nom;Type;Quantité', `X;${word};1`)[0]).toMatchObject(
      kind === undefined ? { name: 'X' } : { kind },
    )
    expect(positions("Nom;Type d'actif;Quantité", `X;${word};1`)[0]?.['kind']).toBe(kind)
  })
})

describe('words that change what happened', () => {
  const typeOf = (word: string, state = 'Ausgeführt') => {
    const read = trades('Datum;Typ;Stück;Betrag;Status', `14.02.2025;${word};5;643,50;${state}`)[0]
      ?.read
    return typeof read === 'object' ? read.type : read
  }

  it.each([
    [
      'dividend',
      [
        'Dividende nach Steuern',
        'Dividend na belasting',
        'Dividendo al netto delle imposte',
        "Dividende net d'impôts",
      ],
    ],
    [
      'fee',
      [
        'Impôt sur dividende',
        'Retenue à la source dividende',
        'Prélèvement dividende',
        'Prélèvements sociaux',
        'Roerende voorheffing dividend',
        'Solidaritätszuschlag Dividende',
        'Impôts sur intérêts',
        'Intérêts débiteurs',
      ],
    ],
    [
      'buy',
      [
        'Reinversión de dividendos',
        'Dividendo reinvertido',
        'Wiederanlage Dividende',
        'Herbelegging dividend',
        'Wertpapierkauf',
      ],
    ],
    ['sell', ['Kaufoption verkauft']],
    [
      'type',
      [
        'Steuererstattung',
        'Steuerrückerstattung',
        'Gebührenerstattung',
        'Rimborso imposte',
        'Remboursement de frais',
        'Devolución de retención',
        'Teruggave dividendbelasting',
        'Corrección compra',
        'Extourne achat',
        'Rettifica acquisto',
        'Rückbuchung Dividende',
        'Terugboeking dividend',
        'Correzione dividendo',
        'Riacquisto',
        'A',
        'K',
        'Prélèvement SEPA',
      ],
    ],
  ])('reads as %s: %s', (type, words) => {
    expect(words.map((word) => [word, typeOf(word)])).toEqual(words.map((word) => [word, type]))
  })

  it('leaves out an order that was not carried out', () => {
    const states = [
      'Pendiente',
      'En attente',
      'Ausstehend',
      'Offen',
      'Nicht ausgeführt',
      'No ejecutada',
      'Non exécuté',
      'Ineseguito',
      'Verfallen',
      'Vervallen',
      'Scaduto',
      'Caducada',
      'Gestrichen',
      'Gelöscht',
    ]
    expect(states.filter((state) => typeOf('Kauf', state) !== 'type')).toEqual([])
    expect(typeOf('Kauf')).toBe('buy')
  })
})

describe('the currency of a list', () => {
  it.each([
    ['Abrechnungswährung', 'Betrag'],
    ['Devise de règlement', 'Montant'],
    ['Divisa de la operación', 'Importe'],
  ])('is read under %s', (head, amount) => {
    expect(
      trades(`Datum;Typ;Name;Stück;${amount};${head}`, '14.02.2025;Kauf;X;5;643,50;USD')[0]?.read,
    ).toEqual({ ...BOUGHT, currency: 'USD' })
  })

  it('is read beside a German day of value, and beside each amount', () => {
    const [read] = trades(
      'Buchungstag;Valuta;Typ;Stück;Betrag;Kontowährung',
      '14.02.2025;16.02.2025;Kauf;5;643,50;USD',
    )
    expect(read?.read).toEqual({ ...BOUGHT, currency: 'USD' })
    const [own] = trades(
      'Datum;Typ;Stück;Nettobetrag;Währung Nettobetrag;Saldo;Währung',
      '14.02.2025;Kauf;5;643,50;USD;9000;CHF',
    )
    expect(own?.read).toEqual({ ...BOUGHT, currency: 'USD' })
  })
})

describe('what the second review found', () => {
  it('never takes the Swiss number of a security for money', () => {
    expect(
      trades('Datum;Vorgang;Valor;Anzahl;Preis', '14.02.2025;Kauf;908440;5;128,70')[0]?.read,
    ).toEqual(BOUGHT)
    expect(guessColumns(['Bezeichnung', 'Anzahl', 'Einstandskurs', 'Valor'])).toEqual({
      name: 0,
      quantity: 1,
      unitCost: 2,
    })
  })

  it.each(['Non-covered', 'Non-taxable', 'No issues', 'No'])(
    'reads an English trade with the state %s',
    (state) => {
      expect(
        trades('Trade date,Action,Quantity,Amount,Status', `2025-02-14,Buy,5,643.5,${state}`)[0]
          ?.read,
      ).toEqual(BOUGHT)
    },
  )

  it.each(['Total per trade', 'Valoare per tranzactie'])('keeps the total under %s', (head) => {
    expect(
      trades(`Date,Type,Quantity,Price,${head}`, '2025-02-14,Buy,5,128,643.5')[0]?.read,
    ).toEqual(BOUGHT)
  })

  it.each(['Kaufwert (je Stück)', 'Coût total (unitaire)'])('leaves out %s', (head) => {
    expect(guessColumns(['Name', 'Anzahl', head])).toEqual({ name: 0, quantity: 1 })
  })

  it('prefers a named quantity to Número', () => {
    const head = 'Número;Precio;Fecha;Operación;Valor;Cantidad;Importe'
    expect(trades(head, '77;128,5;14-02-2025;Compra;Apple;5;643,50')[0]?.read).toEqual(BOUGHT)
  })
})

describe('what the third review found', () => {
  it.each([
    ['Datum;Typ;Name;Stück;Betrag (Kontowährung)', '14.02.2025;Kauf;X;5;643,50'],
    ['Datum;Typ;Stück;Kurs;Wert in Fremdwährung;Betrag', '14.02.2025;Kauf;5;128;700,5;643,50'],
    ['Date;Opération;Quantité;Montant en devise;Montant net', '14/02/2025;Achat;5;700,5;643,50'],
    [
      'Date;Opération;Quantité;Cours;Devise de cotation;Montant net',
      '14/02/2025;Achat;5;22;USD;643,50',
    ],
    [
      'Número de orden;Fecha;Operación;Producto;Número;Precio;Importe',
      '77;14/02/2025;Compra;X;5;128;643,50',
    ],
  ])('reads %s', (head, row) => {
    expect(trades(head, row)[0]?.read).toEqual(BOUGHT)
  })

  it('still names a fee in another currency, and a Spanish security beside its nominal', () => {
    const list = readTradeTable(
      'Datum;Typ;Stück;Betrag;Gebühr in Fremdwährung\n14.02.2025;Kauf;5;643,50;2,5',
    )
    expect(feesNotAdded(list, guessTradeColumns(list))).toEqual(['Gebühr in Fremdwährung'])
    expect(guessColumns(['Valor', 'ISIN', 'Nominal', 'Títulos'])).toMatchObject({ name: 0 })
  })
})
